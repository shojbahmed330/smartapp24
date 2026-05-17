// Native 1:1 voice + video calling scaffold.
//
// Why this exists: before this tool the agent had to discover_connector() and
// pull LiveKit/Twilio for any call feature. For straightforward 1-on-1 calls
// (most chat apps, telehealth, tutoring) WebRTC + Supabase Realtime signaling
// is enough — zero external API keys, zero per-minute cost.
//
// The tool writes into the USER's sandbox project:
//   - src/hooks/useRealtimeCall.ts   (peer connection + signaling)
//   - src/components/call/CallRoom.tsx (video tiles + controls)
//   - supabase/migrations/<ts>_realtime_calls.sql (call_sessions table)
//
// The agent should still wire a route (e.g. /call/:roomId) and a "Start call"
// button in the chat UI. Group calls (>2) or recording → use discover_connector.

import { tool } from "npm:ai@5.0.26";
import { z } from "npm:zod@3.23.8";
import type { DaytonaSandbox } from "../../_shared/daytona.ts";
import type { ToolCtx } from "../shared.ts";

export function makeRealtimeCallTools(sandbox: DaytonaSandbox, _ctx: ToolCtx, cwd: string) {
  return {
    scaffold_realtime_call: tool({
      description:
        "Scaffold native peer-to-peer voice/video calling using WebRTC + Supabase Realtime for signaling. " +
        "Use this for ANY 1:1 call feature (chat call button, video consultation, voice DM). " +
        "Writes a useRealtimeCall hook, a CallRoom UI component, and a call_sessions migration. " +
        "Zero external API keys required. Supports audio-only or audio+video, mute, camera toggle, end call. " +
        "Do NOT use this for: group calls (>2 participants), call recording, SIP/PSTN, livestreaming — " +
        "for those call discover_connector('group video calling') first.",
      inputSchema: z.object({
        mode: z.enum(["audio", "video"]).default("video"),
        base_dir: z.string().default("src"),
      }),
      execute: async ({ mode, base_dir }) => {
        const written: string[] = [];
        const w = async (rel: string, content: string) => {
          await sandbox.writeFile(`${cwd}/${rel}`, content);
          written.push(rel);
        };

        // 1. Migration ------------------------------------------------------
        const ts = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14);
        await w(
          `supabase/migrations/${ts}_realtime_calls.sql`,
          `-- 1:1 call session tracking for native WebRTC signaling.
CREATE TABLE IF NOT EXISTS public.call_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id TEXT NOT NULL UNIQUE,
  caller_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  callee_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  mode TEXT NOT NULL DEFAULT 'video' CHECK (mode IN ('audio','video')),
  status TEXT NOT NULL DEFAULT 'ringing' CHECK (status IN ('ringing','active','ended','missed','declined')),
  started_at TIMESTAMPTZ,
  ended_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_call_sessions_callee ON public.call_sessions(callee_id, status);
CREATE INDEX IF NOT EXISTS idx_call_sessions_caller ON public.call_sessions(caller_id, status);

ALTER TABLE public.call_sessions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "participants can view their calls" ON public.call_sessions
  FOR SELECT USING (auth.uid() = caller_id OR auth.uid() = callee_id);
CREATE POLICY "users can initiate calls" ON public.call_sessions
  FOR INSERT WITH CHECK (auth.uid() = caller_id);
CREATE POLICY "participants can update call status" ON public.call_sessions
  FOR UPDATE USING (auth.uid() = caller_id OR auth.uid() = callee_id);

ALTER PUBLICATION supabase_realtime ADD TABLE public.call_sessions;
`,
        );

        // 2. Hook -----------------------------------------------------------
        await w(
          `${base_dir}/hooks/useRealtimeCall.ts`,
          `import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { RealtimeChannel } from "@supabase/supabase-js";

// Public STUN servers — fine for ~90% of networks. For symmetric NAT add a TURN
// server (Twilio, Cloudflare, coturn) via the iceServers option.
const DEFAULT_ICE: RTCIceServer[] = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
];

export type CallStatus = "idle" | "connecting" | "connected" | "ended" | "failed";

export interface UseRealtimeCallOptions {
  roomId: string;
  userId: string;
  isCaller: boolean;
  mode?: "audio" | "video";
  iceServers?: RTCIceServer[];
}

export function useRealtimeCall({
  roomId,
  userId,
  isCaller,
  mode = "${mode}",
  iceServers = DEFAULT_ICE,
}: UseRealtimeCallOptions) {
  const [status, setStatus] = useState<CallStatus>("idle");
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [muted, setMuted] = useState(false);
  const [cameraOn, setCameraOn] = useState(mode === "video");

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const channelRef = useRef<RealtimeChannel | null>(null);
  const pendingCandidates = useRef<RTCIceCandidateInit[]>([]);

  const send = useCallback((type: string, payload: unknown) => {
    channelRef.current?.send({
      type: "broadcast",
      event: "signal",
      payload: { from: userId, type, payload },
    });
  }, [userId]);

  const cleanup = useCallback(() => {
    pcRef.current?.close();
    pcRef.current = null;
    localStream?.getTracks().forEach((t) => t.stop());
    setLocalStream(null);
    setRemoteStream(null);
    if (channelRef.current) supabase.removeChannel(channelRef.current);
    channelRef.current = null;
  }, [localStream]);

  const endCall = useCallback(() => {
    send("bye", {});
    cleanup();
    setStatus("ended");
  }, [send, cleanup]);

  const toggleMute = useCallback(() => {
    localStream?.getAudioTracks().forEach((t) => (t.enabled = muted));
    setMuted((m) => !m);
  }, [localStream, muted]);

  const toggleCamera = useCallback(() => {
    localStream?.getVideoTracks().forEach((t) => (t.enabled = !cameraOn));
    setCameraOn((c) => !c);
  }, [localStream, cameraOn]);

  useEffect(() => {
    let cancelled = false;
    setStatus("connecting");

    (async () => {
      // 1. Get local media
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: mode === "video" ? { width: 1280, height: 720 } : false,
      });
      if (cancelled) { stream.getTracks().forEach((t) => t.stop()); return; }
      setLocalStream(stream);

      // 2. Build peer connection
      const pc = new RTCPeerConnection({ iceServers });
      pcRef.current = pc;
      stream.getTracks().forEach((t) => pc.addTrack(t, stream));

      const remote = new MediaStream();
      setRemoteStream(remote);
      pc.ontrack = (e) => e.streams[0].getTracks().forEach((t) => remote.addTrack(t));
      pc.onicecandidate = (e) => { if (e.candidate) send("ice", e.candidate.toJSON()); };
      pc.onconnectionstatechange = () => {
        const s = pc.connectionState;
        if (s === "connected") setStatus("connected");
        else if (s === "failed" || s === "disconnected") setStatus("failed");
      };

      // 3. Open Realtime signaling channel
      const channel = supabase.channel(\`call:\${roomId}\`, { config: { broadcast: { self: false } } });
      channelRef.current = channel;

      channel.on("broadcast", { event: "signal" }, async ({ payload }) => {
        const msg = payload as { from: string; type: string; payload: any };
        if (msg.from === userId) return;
        try {
          if (msg.type === "offer") {
            await pc.setRemoteDescription(msg.payload);
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            send("answer", answer);
            pendingCandidates.current.forEach((c) => pc.addIceCandidate(c));
            pendingCandidates.current = [];
          } else if (msg.type === "answer") {
            await pc.setRemoteDescription(msg.payload);
            pendingCandidates.current.forEach((c) => pc.addIceCandidate(c));
            pendingCandidates.current = [];
          } else if (msg.type === "ice") {
            if (pc.remoteDescription) await pc.addIceCandidate(msg.payload);
            else pendingCandidates.current.push(msg.payload);
          } else if (msg.type === "bye") {
            cleanup();
            setStatus("ended");
          }
        } catch (err) {
          console.error("[useRealtimeCall] signal error", err);
        }
      });

      await channel.subscribe(async (st) => {
        if (st !== "SUBSCRIBED") return;
        if (isCaller) {
          // Small delay so callee subscribes before offer is broadcast.
          await new Promise((r) => setTimeout(r, 400));
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          send("offer", offer);
        } else {
          send("ready", {});
        }
      });
    })().catch((err) => {
      console.error("[useRealtimeCall] init failed", err);
      setStatus("failed");
    });

    return () => { cancelled = true; cleanup(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId, userId, isCaller, mode]);

  return { status, localStream, remoteStream, muted, cameraOn, toggleMute, toggleCamera, endCall };
}
`,
        );

        // 3. CallRoom UI ----------------------------------------------------
        await w(
          `${base_dir}/components/call/CallRoom.tsx`,
          `import { useEffect, useRef } from "react";
import { Mic, MicOff, Video, VideoOff, PhoneOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useRealtimeCall } from "@/hooks/useRealtimeCall";

interface CallRoomProps {
  roomId: string;
  userId: string;
  isCaller: boolean;
  mode?: "audio" | "video";
  onEnded?: () => void;
}

export function CallRoom({ roomId, userId, isCaller, mode = "${mode}", onEnded }: CallRoomProps) {
  const localVideo = useRef<HTMLVideoElement>(null);
  const remoteVideo = useRef<HTMLVideoElement>(null);

  const { status, localStream, remoteStream, muted, cameraOn, toggleMute, toggleCamera, endCall } =
    useRealtimeCall({ roomId, userId, isCaller, mode });

  useEffect(() => {
    if (localVideo.current && localStream) localVideo.current.srcObject = localStream;
  }, [localStream]);
  useEffect(() => {
    if (remoteVideo.current && remoteStream) remoteVideo.current.srcObject = remoteStream;
  }, [remoteStream]);
  useEffect(() => {
    if (status === "ended" || status === "failed") onEnded?.();
  }, [status, onEnded]);

  return (
    <div className="fixed inset-0 z-50 bg-background flex flex-col">
      <div className="flex-1 relative overflow-hidden">
        {mode === "video" ? (
          <video ref={remoteVideo} autoPlay playsInline className="absolute inset-0 w-full h-full object-cover bg-muted" />
        ) : (
          <div className="absolute inset-0 flex items-center justify-center bg-muted">
            <div className="text-muted-foreground text-lg">{status === "connected" ? "Connected" : status}</div>
          </div>
        )}
        {mode === "video" && (
          <video
            ref={localVideo} autoPlay playsInline muted
            className="absolute top-4 right-4 w-28 h-40 sm:w-40 sm:h-56 rounded-xl object-cover border-2 border-border shadow-lg bg-muted"
          />
        )}
        <div className="absolute top-4 left-4 px-3 py-1 rounded-full bg-background/70 backdrop-blur text-xs text-foreground">
          {status}
        </div>
      </div>
      <div className="flex items-center justify-center gap-4 py-6 px-4 bg-background border-t border-border">
        <Button size="icon" variant={muted ? "secondary" : "outline"} onClick={toggleMute} className="h-14 w-14 rounded-full active:scale-95">
          {muted ? <MicOff /> : <Mic />}
        </Button>
        {mode === "video" && (
          <Button size="icon" variant={cameraOn ? "outline" : "secondary"} onClick={toggleCamera} className="h-14 w-14 rounded-full active:scale-95">
            {cameraOn ? <Video /> : <VideoOff />}
          </Button>
        )}
        <Button size="icon" variant="destructive" onClick={endCall} className="h-14 w-14 rounded-full active:scale-95">
          <PhoneOff />
        </Button>
      </div>
    </div>
  );
}
`,
        );

        return {
          ok: true,
          written,
          next_steps: [
            "1. Apply the new migration (supabase_ddl 'apply pending').",
            "2. Add a route or modal that mounts <CallRoom roomId={...} userId={user.id} isCaller={...} mode='" + mode + "' />.",
            "3. On 'Start call' click: insert a row into call_sessions, navigate caller to /call/:room, push a realtime notification to callee.",
            "4. On callee side: subscribe to call_sessions where callee_id = me AND status = 'ringing' → show incoming call modal.",
            "5. STUN-only works on most networks. For corporate / symmetric-NAT users, add a TURN server via the iceServers prop (Cloudflare and Twilio both offer cheap TURN).",
          ],
          notes:
            "Native WebRTC + Supabase Realtime signaling — zero third-party API keys. " +
            "For >2 participants, recording, or PSTN dial-in, use discover_connector('group video calling') instead.",
        };
      },
    }),
  };
}
