// Drives the visual element picker in the preview iframe. The runtime
// (`public/lovable-picker.js`, injected during sandbox bootstrap) toggles a
// crosshair overlay when it receives `lovable:picker:enable`, and posts a
// `lovable:picker:selected` message back when the user clicks an element.
//
// On selection we dispatch a global `agent-composer-append` CustomEvent so
// the chat composer can prefill itself without prop-drilling state through
// every layer of the Builder shell.

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

type SelectedPayload = {
  selector: string;
  tag: string;
  text?: string;
  role?: string;
  ariaLabel?: string;
  url?: string;
};

export function useElementPicker(iframeRef: React.RefObject<HTMLIFrameElement>) {
  const [active, setActive] = useState(false);
  const activeRef = useRef(false);
  activeRef.current = active;

  const send = useCallback(
    (msg: { type: string }) => {
      const w = iframeRef.current?.contentWindow;
      if (!w) return;
      try {
        w.postMessage(msg, "*");
      } catch {
        /* cross-origin — postMessage still works without targetOrigin check */
      }
    },
    [iframeRef],
  );

  const enable = useCallback(() => {
    setActive(true);
    send({ type: "lovable:picker:enable" });
  }, [send]);

  const disable = useCallback(() => {
    setActive(false);
    send({ type: "lovable:picker:disable" });
  }, [send]);

  const toggle = useCallback(() => {
    activeRef.current ? disable() : enable();
  }, [enable, disable]);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      const data = e.data as { type?: string } & Partial<SelectedPayload>;
      if (!data || typeof data !== "object") return;

      if (data.type === "lovable:picker:selected" && data.selector) {
        const label = data.ariaLabel || data.text || data.tag;
        const reference =
          `📍 Selected element: \`${data.selector}\`` +
          (label ? ` — "${label.slice(0, 80)}"` : "") +
          "\n\nWhat should I change about it?\n";
        window.dispatchEvent(
          new CustomEvent("agent-composer-append", { detail: { text: reference } }),
        );
        toast.success("Element selected", {
          description: data.selector.slice(0, 64),
          duration: 2500,
        });
        setActive(false);
      }

      if (data.type === "lovable:picker:ready" && activeRef.current) {
        // Iframe just (re-)loaded but picker mode was on — re-arm it.
        send({ type: "lovable:picker:enable" });
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [send]);

  return { active, enable, disable, toggle };
}
