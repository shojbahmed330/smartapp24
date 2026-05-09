// Single source of truth for "has the user backed up their keystore?"
// We track per-keystore (keyed by sha1 fingerprint, since regenerating keystore
// = new backup needed) in localStorage. A signed-url download click marks ack.

const KEY = "lov.keystore.backup_ack.v1";

type AckMap = Record<string, string>; // sha1 -> ISO timestamp

function read(): AckMap {
  try { return JSON.parse(localStorage.getItem(KEY) || "{}"); } catch { return {}; }
}
function write(m: AckMap) {
  try { localStorage.setItem(KEY, JSON.stringify(m)); } catch { /* private mode */ }
}

export function isBackupAcked(sha1: string | null | undefined): boolean {
  if (!sha1) return false;
  return Boolean(read()[sha1]);
}

export function markBackupAcked(sha1: string | null | undefined) {
  if (!sha1) return;
  const m = read(); m[sha1] = new Date().toISOString(); write(m);
}
