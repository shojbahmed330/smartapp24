// Contract-based generation helpers.
//
// The AI tends to write `mock.ts` with one shape and screens that expect a
// different shape — causing runtime errors like "_mock.default is undefined".
//
// To prevent this, we derive a DataContract once (per generate run) describing:
//   - which file holds the mock data
//   - what its export shape looks like (default vs named, top-level keys)
//   - what each key contains (array/object/scalar) and the inner field shape
//
// Then we INJECT this contract into:
//   1. the mock data file's prompt (force the exact shape)
//   2. every screen file's prompt (so screens know what fields exist)
//
// Finally we VALIDATE the generated mock file against the contract before
// shipping it.

export type ContractField = {
  name: string;
  // "string" | "number" | "boolean" | "string[]" | "object" | etc. — free-form hint
  type: string;
};

export type ContractKey = {
  // The top-level key on the exported object, e.g. "projects", "about", "contact"
  name: string;
  // "array" → key holds an array of items
  // "object" → key holds a single object
  // "scalar" → key holds a primitive
  shape: "array" | "object" | "scalar";
  // For array/object: the fields each item/object has
  fields: ContractField[];
  // Suggested minimum count for arrays (helps the AI generate enough mock items)
  minItems?: number;
};

export type DataContract = {
  // Absolute path to the mock data file (e.g. "/src/data/mock.ts")
  filePath: string;
  // "default" → `export default { ... }`
  // "named"   → `export const data = { ... }` (we still recommend default)
  exportType: "default" | "named";
  // Used only when exportType === "named"
  exportName?: string;
  // The top-level keys of the exported object
  keys: ContractKey[];
};

// ---------- Tool schema for the AI to return a contract ----------

export const CONTRACT_TOOL = {
  type: "function",
  function: {
    name: "define_data_contract",
    description:
      "Define the EXACT shape of the mock data file for this app. Include only the keys this specific app actually needs — do NOT pad with unrelated keys. Each key's fields must match what the screens will read.",
    parameters: {
      type: "object",
      properties: {
        filePath: {
          type: "string",
          description:
            "Absolute path to the mock data file, starting with /src/. Usually /src/data/mock.ts.",
        },
        exportType: {
          type: "string",
          enum: ["default", "named"],
          description: "Prefer 'default' unless there is a strong reason for 'named'.",
        },
        exportName: {
          type: "string",
          description: "Required only when exportType is 'named'.",
        },
        keys: {
          type: "array",
          minItems: 1,
          description:
            "Top-level keys on the exported object. Add as many as the app needs — no more, no less.",
          items: {
            type: "object",
            properties: {
              name: { type: "string", description: "Key name, e.g. 'projects', 'about'." },
              shape: {
                type: "string",
                enum: ["array", "object", "scalar"],
                description:
                  "'array' for lists like products/posts; 'object' for single records like profile; 'scalar' for primitives.",
              },
              fields: {
                type: "array",
                description:
                  "Field names + types each item/object has. For 'scalar' shape, leave empty.",
                items: {
                  type: "object",
                  properties: {
                    name: { type: "string" },
                    type: {
                      type: "string",
                      description:
                        "Free-form type hint, e.g. 'string', 'number', 'string[]', 'object {url, label}'.",
                    },
                  },
                  required: ["name", "type"],
                },
              },
              minItems: {
                type: "number",
                description: "Suggested minimum array length (only for shape='array').",
              },
            },
            required: ["name", "shape", "fields"],
          },
        },
      },
      required: ["filePath", "exportType", "keys"],
    },
  },
};

// ---------- Render helpers ----------

// A short human-readable summary the AI sees in every prompt.
export function renderContractSummary(contract: DataContract): string {
  const header =
    contract.exportType === "default"
      ? `export default { ... }   // file: ${contract.filePath}`
      : `export const ${contract.exportName ?? "data"} = { ... }   // file: ${contract.filePath}`;
  const keyLines = contract.keys
    .map((k) => {
      const fieldStr =
        k.fields.length === 0
          ? "(scalar)"
          : k.fields.map((f) => `${f.name}: ${f.type}`).join(", ");
      const arr = k.shape === "array" ? `[]   (min ${k.minItems ?? 3} items)` : k.shape === "object" ? "{}" : "";
      return `  ${k.name}${arr}  →  ${fieldStr}`;
    })
    .join("\n");
  return `${header}\n${keyLines}`;
}

// A strict block injected into the MOCK FILE generation prompt.
export function renderContractForMockFile(contract: DataContract): string {
  const exportLine =
    contract.exportType === "default"
      ? "export default {"
      : `export const ${contract.exportName ?? "data"} = {`;
  const keyExamples = contract.keys
    .map((k) => {
      if (k.shape === "array") {
        const fieldExample =
          k.fields.length === 0
            ? "{ /* item */ }"
            : `{ ${k.fields.map((f) => `${f.name}: /* ${f.type} */`).join(", ")} }`;
        return `  ${k.name}: [   // at least ${k.minItems ?? 3} items\n    ${fieldExample},\n    ...\n  ],`;
      }
      if (k.shape === "object") {
        const fieldExample =
          k.fields.length === 0
            ? "{ /* fields */ }"
            : `{ ${k.fields.map((f) => `${f.name}: /* ${f.type} */`).join(", ")} }`;
        return `  ${k.name}: ${fieldExample},`;
      }
      return `  ${k.name}: /* scalar value */,`;
    })
    .join("\n");

  return `═══ DATA CONTRACT — STRICT ═══
This mock file MUST export the following shape EXACTLY. Keys, casing, and shape are non-negotiable. Content/values are yours to invent realistically for this app.

${exportLine}
${keyExamples}
};

RULES:
- Use the EXACT key names listed above. No renaming, no extras, no omissions.
- Arrays MUST have at least the minimum number of items shown.
- Each item in an array must include EVERY field listed for that key.
- Each field type must match (string → "...", number → 0, string[] → ["..."], object → { ... }).
- Realistic, varied content — no Lorem Ipsum, no "Item 1 / Item 2" placeholders.
- TypeScript-friendly literals only (no JSX, no functions, no imports).
═══ END DATA CONTRACT ═══`;
}

// A short block injected into every SCREEN/COMPONENT prompt so the AI knows what
// fields are guaranteed to exist on the mock data.
export function renderContractForConsumer(contract: DataContract): string {
  const importLine =
    contract.exportType === "default"
      ? `import mockData from '../data/${contract.filePath.split("/").pop()?.replace(/\.[^.]+$/, "") ?? "mock"}';`
      : `import { ${contract.exportName ?? "data"} as mockData } from '../data/${contract.filePath.split("/").pop()?.replace(/\.[^.]+$/, "") ?? "mock"}';`;
  const keyDocs = contract.keys
    .map((k) => {
      const fieldStr =
        k.fields.length === 0 ? "(scalar)" : k.fields.map((f) => `${f.name}: ${f.type}`).join(", ");
      const access =
        k.shape === "array"
          ? `mockData.${k.name}  → array of { ${k.fields.map((f) => f.name).join(", ")} }`
          : k.shape === "object"
            ? `mockData.${k.name}  → object { ${k.fields.map((f) => f.name).join(", ")} }`
            : `mockData.${k.name}  → scalar`;
      return `  ${access}\n     fields: ${fieldStr}`;
    })
    .join("\n");

  return `═══ DATA CONTRACT (READ-ONLY) ═══
The mock data file (${contract.filePath}) is guaranteed to export this shape:

  ${importLine}

${keyDocs}

RULES WHEN CONSUMING MOCK DATA:
- Use ONLY the keys + fields listed above. Do NOT invent new keys.
- For arrays, ALWAYS guard with: \`Array.isArray(mockData?.${contract.keys.find((k) => k.shape === "array")?.name ?? "items"}) ? mockData.${contract.keys.find((k) => k.shape === "array")?.name ?? "items"} : []\`
- For objects, ALWAYS use optional chaining: \`mockData?.${contract.keys.find((k) => k.shape === "object")?.name ?? "info"}?.fieldName\`
- Field shapes are exactly as listed — match types when rendering.
═══ END DATA CONTRACT ═══`;
}

// ---------- Validation: does the generated mock file actually match the contract? ----------

export type ContractIssue = { severity: "error" | "warn"; message: string };

// Lightweight regex-based check (no Babel needed). We look for:
//   1. An export of the right kind (default vs named)
//   2. Each contract key appears as a property on that export
// Misses some edge cases (computed keys, spread) but catches the 95% problem.
export function validateMockAgainstContract(
  content: string,
  contract: DataContract
): ContractIssue[] {
  const issues: ContractIssue[] = [];
  if (!content || content.trim().length === 0) {
    issues.push({ severity: "error", message: "Mock file is empty." });
    return issues;
  }

  if (contract.exportType === "default") {
    if (!/export\s+default\s+/m.test(content)) {
      issues.push({
        severity: "error",
        message: "Mock file is missing `export default ...` — contract requires a default export.",
      });
    }
  } else {
    const name = contract.exportName ?? "data";
    const re = new RegExp(`export\\s+(const|let|var)\\s+${name}\\b`, "m");
    if (!re.test(content)) {
      issues.push({
        severity: "error",
        message: `Mock file is missing \`export const ${name} = ...\` — contract requires this named export.`,
      });
    }
  }

  // Check each contract key appears as a property name in the file.
  // We accept either `keyName:` or `'keyName':` or `"keyName":`.
  for (const k of contract.keys) {
    const re = new RegExp(`(?:^|[\\s,{])(?:"${k.name}"|'${k.name}'|${k.name})\\s*:`, "m");
    if (!re.test(content)) {
      issues.push({
        severity: "error",
        message: `Mock file is missing required key \`${k.name}\` from the data contract.`,
      });
    }
  }

  return issues;
}

// ---------- Consumer (screen) validation: do screens use ONLY contract fields? ----------

// Checks a non-mock file (a screen/component) against the contract. We look for
// `mockData.<key>` or `<destructuredKey>.<field>` patterns and flag anything not
// in the contract. Heuristic — best-effort, no AST. Returns issues; an empty
// array means "looks fine".
export function validateConsumerAgainstContract(
  path: string,
  content: string,
  contract: DataContract
): ContractIssue[] {
  const issues: ContractIssue[] = [];
  if (!content || content.trim().length === 0) return issues;

  // Skip the mock file itself — it's validated separately.
  if (path === contract.filePath) return issues;

  // Only check files that actually import the mock data file. This keeps us
  // from yelling about unrelated UI components.
  const mockBaseName =
    contract.filePath.split("/").pop()?.replace(/\.[^.]+$/, "") ?? "mock";
  const importsMock = new RegExp(
    `import\\s+(?:[\\w*{}\\s,]+\\s+from\\s+)?['"][^'"]*${mockBaseName}['"]`,
    "m"
  ).test(content);
  if (!importsMock) return issues;

  const validKeys = new Set(contract.keys.map((k) => k.name));
  const fieldsByKey = new Map<string, Set<string>>();
  for (const k of contract.keys) {
    fieldsByKey.set(k.name, new Set(k.fields.map((f) => f.name)));
  }

  // 1. Find `mockData.<key>` accesses (the mock data may be imported under any
  // local name — capture the local identifier from the import line).
  const importMatch = content.match(
    new RegExp(
      `import\\s+(?:(\\w+)|\\{\\s*([^}]+?)\\s*\\})\\s+from\\s+['"][^'"]*${mockBaseName}['"]`,
      "m"
    )
  );
  let localName: string | null = null;
  if (importMatch) {
    if (importMatch[1]) {
      localName = importMatch[1]; // default import: `import mock from '...'`
    } else if (importMatch[2]) {
      // named import: `import { data as mock } from '...'` or `import { data } from '...'`
      const first = importMatch[2].split(",")[0].trim();
      const asMatch = first.match(/(\w+)\s+as\s+(\w+)/);
      localName = asMatch ? asMatch[2] : first;
    }
  }

  if (localName) {
    const accessRe = new RegExp(`\\b${localName}\\??\\.(\\w+)`, "g");
    const seen = new Set<string>();
    let m: RegExpExecArray | null;
    while ((m = accessRe.exec(content)) !== null) {
      const key = m[1];
      if (seen.has(key)) continue;
      seen.add(key);
      if (!validKeys.has(key)) {
        issues.push({
          severity: "error",
          message: `${path.split("/").pop()} accesses \`${localName}.${key}\` but \`${key}\` is not in the data contract. Valid keys: ${[...validKeys].join(", ")}.`,
        });
      }
    }
  }

  // 2. Defensive-access guard for arrays. If a screen iterates a contract array
  // key WITHOUT an Array.isArray guard or `?? []` fallback, warn (non-blocking).
  for (const k of contract.keys) {
    if (k.shape !== "array" || !localName) continue;
    const usesKey = new RegExp(`\\b${localName}\\??\\.${k.name}\\b`).test(content);
    if (!usesKey) continue;
    const hasMapOrFor = new RegExp(`\\.${k.name}[?.]?\\s*\\.(map|forEach|filter|reduce|find|some|every)\\(`).test(
      content
    );
    if (!hasMapOrFor) continue;
    const hasGuard =
      new RegExp(`Array\\.isArray\\(\\s*${localName}\\??\\.${k.name}\\s*\\)`).test(content) ||
      new RegExp(`${localName}\\??\\.${k.name}\\s*\\?\\?\\s*\\[\\s*\\]`).test(content) ||
      new RegExp(`${localName}\\??\\.${k.name}\\s*\\|\\|\\s*\\[\\s*\\]`).test(content);
    if (!hasGuard) {
      issues.push({
        severity: "warn",
        message: `${path.split("/").pop()} iterates \`${localName}.${k.name}\` without an Array.isArray / fallback guard — may crash if mock data is empty.`,
      });
    }
  }

  return issues;
}

// Identify the mock data file path among a planned file list.
// Heuristics: look for /data/ in the path, or filenames like mock/mockData/data.
export function findMockFilePath(files: { path: string }[]): string | null {
  if (!files || files.length === 0) return null;
  // Prefer files explicitly under /data/
  const inDataDir = files.find((f) => /\/data\/[^/]+\.(ts|tsx|js|jsx)$/i.test(f.path));
  if (inDataDir) return inDataDir.path;
  // Or any file named mock*.ts at the top of /src/
  const namedMock = files.find((f) => /\/mock([A-Z][a-zA-Z]*)?\.(ts|tsx|js|jsx)$/i.test(f.path));
  if (namedMock) return namedMock.path;
  return null;
}
