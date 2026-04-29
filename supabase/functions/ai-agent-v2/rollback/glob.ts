// Convert a glob-ish pattern ("/src/components/*.tsx", "/supabase/**") into
// a RegExp. Supports "*" (one path segment), "**" (any), "?" (single char),
// and literal text. Conservative — patterns we don't understand match nothing.
export function globToRegex(glob: string): RegExp {
  let re = "^";
  for (let i = 0; i < glob.length; i++) {
    const ch = glob[i];
    if (ch === "*" && glob[i + 1] === "*") {
      re += ".*";
      i++; // skip second '*'
    } else if (ch === "*") {
      re += "[^/]*";
    } else if (ch === "?") {
      re += "[^/]";
    } else if (/[.+^${}()|[\]\\]/.test(ch)) {
      re += "\\" + ch;
    } else {
      re += ch;
    }
  }
  re += "$";
  return new RegExp(re);
}

export function pathMatchesAny(path: string, globs: string[]): boolean {
  if (globs.length === 0) return false;
  for (const g of globs) {
    try {
      if (globToRegex(g).test(path)) return true;
    } catch { /* skip bad pattern */ }
  }
  return false;
}
