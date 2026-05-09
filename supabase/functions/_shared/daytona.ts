// Daytona sandbox adapter — thin wrapper over Daytona REST API.
// Designed so the Sandbox interface stays decoupled from Daytona specifics.

const DAYTONA_API_URL = Deno.env.get("DAYTONA_API_URL") || "https://app.daytona.io/api";
// The Daytona toolbox (in-sandbox file/process API) lives on a different host
// than the sandbox management API. Sandbox CRUD = app.daytona.io/api/sandbox/*,
// while files/process/etc. live on proxy.app.daytona.io/toolbox/{id}/*.
const DAYTONA_TOOLBOX_URL =
  Deno.env.get("DAYTONA_TOOLBOX_URL") || "https://proxy.app.daytona.io";
const DAYTONA_API_KEY = Deno.env.get("DAYTONA_API_KEY")!;

export interface ExecResult {
  stdout: string;
  stderr: string;
  exitCode: number;
}

export interface PreviewLink {
  url: string;
  token: string;
}

export interface DaytonaSandbox {
  id: string;
  exec(command: string, cwd?: string, timeoutSec?: number): Promise<ExecResult>;
  writeFile(path: string, content: string): Promise<void>;
  readFile(path: string): Promise<string>;
  deleteFile(path: string): Promise<void>;
  listDir(path: string): Promise<Array<{ name: string; isDir: boolean }>>;
  getPreviewLink(port: number): Promise<PreviewLink>;
  destroy(): Promise<void>;
}

async function api<T = any>(path: string, init: RequestInit = {}): Promise<T> {
  return apiRaw<T>(`${DAYTONA_API_URL}${path}`, init);
}

async function toolboxApi<T = any>(path: string, init: RequestInit = {}): Promise<T> {
  return apiRaw<T>(`${DAYTONA_TOOLBOX_URL}${path}`, init);
}

async function apiRaw<T>(url: string, init: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${DAYTONA_API_KEY}`,
    ...((init.headers as Record<string, string>) || {}),
  };
  if (!headers["Content-Type"] && init.body && typeof init.body === "string") {
    headers["Content-Type"] = "application/json";
  }
  const res = await fetch(url, { ...init, headers });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Daytona API ${res.status} ${res.statusText}: ${body.slice(0, 500)}`);
  }
  const ct = res.headers.get("content-type") || "";
  if (ct.includes("application/json")) return (await res.json()) as T;
  return (await res.text()) as unknown as T;
}

export async function createSandbox(opts: {
  snapshot?: string;
  language?: "typescript" | "javascript" | "python";
  envVars?: Record<string, string>;
  isPublic?: boolean;
  label?: string;
  autoStopInterval?: number; // minutes of idle before auto-stop (0 = never)
  autoArchiveInterval?: number; // minutes after stop before archive (0 = default)
}): Promise<DaytonaSandbox> {
  const created = await api<{ id: string }>("/sandbox", {
    method: "POST",
    body: JSON.stringify({
      ...(opts.snapshot ? { snapshot: opts.snapshot } : {}),
      ...(opts.snapshot ? {} : { language: opts.language || "typescript" }),
      envVars: opts.envVars || {},
      public: opts.isPublic ?? true,
      labels: opts.label ? { project: opts.label } : undefined,
      autoStopInterval: opts.autoStopInterval ?? 60,
      autoArchiveInterval: opts.autoArchiveInterval ?? 10080, // 7 days
    }),
  });
  // Daytona returns the id immediately; wait for both sandbox state and the
  // toolbox API because /toolbox/{id}/... can still 404 briefly after started.
  await waitUntilStarted(created.id);
  await waitUntilToolboxReady(created.id);
  return wrapSandbox(created.id);
}

function isNotFoundError(err: unknown): boolean {
  const message = String((err as Error)?.message || err || "");
  return message.includes("Daytona API 404") || message.includes('"statusCode":404');
}

export function isToolboxNotReadyError(err: unknown): boolean {
  const message = String((err as Error)?.message || err || "");
  return isNotFoundError(err) && message.includes("/toolbox/");
}

async function waitUntilStarted(id: string, maxSeconds = 90): Promise<void> {
  const deadline = Date.now() + maxSeconds * 1000;
  while (Date.now() < deadline) {
    const info = await getSandboxInfo(id);
    const state = (info?.state || "").toLowerCase();
    if (state === "started" || state === "running") return;
    if (state === "error" || state === "failed") {
      throw new Error(`Daytona sandbox ${id} failed to start (state=${state})`);
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error(`Daytona sandbox ${id} did not become ready within ${maxSeconds}s`);
}

export async function waitUntilToolboxReady(id: string, maxSeconds = 90): Promise<void> {
  const deadline = Date.now() + maxSeconds * 1000;
  let lastError = "toolbox not ready";
  while (Date.now() < deadline) {
    try {
      await toolboxApi(`/toolbox/${id}/files?path=${encodeURIComponent("/root")}`);
      return;
    } catch (err) {
      lastError = String((err as Error)?.message || err);
      if (!isNotFoundError(err)) throw err;
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  throw new Error(`Daytona sandbox ${id} toolbox did not become ready within ${maxSeconds}s: ${lastError}`);
}

export async function getSandboxInfo(id: string): Promise<{ id: string; state: string } | null> {
  try {
    return await api<{ id: string; state: string }>(`/sandbox/${id}`);
  } catch {
    return null;
  }
}

export async function startSandbox(id: string): Promise<void> {
  await api(`/sandbox/${id}/start`, { method: "POST" });
}

export async function stopSandbox(id: string): Promise<void> {
  await api(`/sandbox/${id}/stop`, { method: "POST" });
}


export function wrapSandbox(id: string): DaytonaSandbox {
  const toolbox = `/toolbox/${id}`;
  return {
    id,
    async exec(command, cwd, timeoutSec = 120) {
      const res = await toolboxApi<{ result: string; exitCode: number }>(
        `${toolbox}/process/execute`,
        {
          method: "POST",
          body: JSON.stringify({ command, cwd, timeout: timeoutSec }),
        },
      );
      return { stdout: res.result || "", stderr: "", exitCode: res.exitCode ?? 0 };
    },
    async writeFile(path, content) {
      // Daytona file upload is multipart/form-data with raw `file` field.
      const form = new FormData();
      form.append("file", new Blob([content]), path.split("/").pop() || "file");
      await toolboxApi(`${toolbox}/files/upload?path=${encodeURIComponent(path)}`, {
        method: "POST",
        body: form,
      });
    },
    async readFile(path) {
      // Returns raw file bytes/text, not JSON.
      const res = await fetch(
        `${DAYTONA_TOOLBOX_URL}${toolbox}/files/download?path=${encodeURIComponent(path)}`,
        { headers: { Authorization: `Bearer ${DAYTONA_API_KEY}` } },
      );
      if (!res.ok) {
        const body = await res.text().catch(() => "");
        throw new Error(`Daytona API ${res.status} ${res.statusText}: ${body.slice(0, 500)}`);
      }
      return await res.text();
    },
    async deleteFile(path) {
      await toolboxApi(`${toolbox}/files?path=${encodeURIComponent(path)}`, {
        method: "DELETE",
      });
    },
    async listDir(path) {
      const res = await toolboxApi<Array<{ name: string; isDir: boolean }>>(
        `${toolbox}/files?path=${encodeURIComponent(path)}`,
      );
      return res || [];
    },
    async getPreviewLink(port) {
      const res = await api<{ url: string; token: string }>(`/sandbox/${id}/preview-link/${port}`);
      return { url: res.url, token: res.token };
    },
    async destroy() {
      await api(`/sandbox/${id}`, { method: "DELETE" });
    },
  };
}
