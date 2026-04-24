// (k) Lightweight prop contract check for React components.
//
// Catches the silent-crash bug where:
//   - Component A renders <UserCard user={u} /> passing { name, email }
//   - Component B (UserCard) destructures `user.fullName` → crash at render
//
// Strategy (AST-based, single project pass):
//   1. For every file, find each exported component and extract its declared
//      prop shape from the TS Props type/interface OR from destructured params.
//      → Build registry: componentName -> { requiredProps, knownProps, propTypes }
//   2. For every JSX usage <Comp ... /> in any file, collect the props passed
//      (literal names + spread sources we can resolve).
//   3. Compare:
//        - REQUIRED prop missing & no spread → error
//        - Prop passed that isn't in knownProps → warn (typo / wrong name)
//   4. Return issues in the same shape as apiContract for symmetric handling.
//
// Limits (intentional, to stay fast & low-FP):
//   - Only checks components defined inside the project (not lucide/framer).
//   - Treats `{...obj}` spread as "all props might be present" → suppresses
//     missing/unknown for that usage.
//   - Skips components whose prop type is `any`, imported from outside, or
//     not statically resolvable.

import * as parser from "https://esm.sh/@babel/parser@7.24.7";

const PARSER_PLUGINS: any[] = ["jsx", "typescript"];

export type PropContractIssue = {
  severity: "error" | "warn";
  file: string;          // file containing the JSX usage
  message: string;
  line?: number;
};

type PropDecl = {
  name: string;
  optional: boolean;
};

type ComponentContract = {
  name: string;
  definedIn: string;
  props: PropDecl[];
  hasIndexSignature: boolean;   // [key: string]: any → suppress unknown-prop warnings
  resolvable: boolean;          // false = props came from external/any → skip checks
};

type FileExportsLite = {
  path: string;
  components: ComponentContract[];
  imports: ImportBinding[];
};

type ImportBinding = {
  local: string;          // local name in this file
  imported: string;       // original export name (or "default")
  source: string;         // raw module specifier
};

function tryParse(content: string): any | null {
  try {
    return parser.parse(content, {
      sourceType: "module",
      allowImportExportEverywhere: true,
      allowReturnOutsideFunction: true,
      errorRecovery: false,
      plugins: PARSER_PLUGINS,
    });
  } catch {
    return null;
  }
}

function walk(node: any, visit: (n: any, parent: any) => void, parent: any = null): void {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const child of node) walk(child, visit, parent);
    return;
  }
  if (typeof node.type === "string") visit(node, parent);
  for (const key of Object.keys(node)) {
    if (key === "loc" || key === "range" || key === "start" || key === "end") continue;
    walk(node[key], visit, node);
  }
}

// ────────────────────────────────────────────────────────────────────────────
// 1) Extract props from a TS type literal / interface body.
// ────────────────────────────────────────────────────────────────────────────
function propsFromTypeMembers(members: any[]): { props: PropDecl[]; hasIndex: boolean } {
  const props: PropDecl[] = [];
  let hasIndex = false;
  for (const m of members ?? []) {
    if (m.type === "TSIndexSignature") { hasIndex = true; continue; }
    if (m.type === "TSPropertySignature" && m.key) {
      let name: string | null = null;
      if (m.key.type === "Identifier") name = m.key.name;
      else if (m.key.type === "StringLiteral") name = m.key.value;
      if (name) props.push({ name, optional: !!m.optional });
    }
  }
  return { props, hasIndex };
}

// Resolve a TS type reference name to a known interface/type alias in same file.
function buildLocalTypeMap(ast: any): Map<string, { members: any[]; isAny: boolean }> {
  const map = new Map<string, { members: any[]; isAny: boolean }>();
  walk(ast, (n: any) => {
    if (n.type === "TSInterfaceDeclaration" && n.id?.name) {
      const members = n.body?.body ?? [];
      map.set(n.id.name, { members, isAny: false });
    } else if (n.type === "TSTypeAliasDeclaration" && n.id?.name) {
      const t = n.typeAnnotation;
      if (t?.type === "TSTypeLiteral") {
        map.set(n.id.name, { members: t.members ?? [], isAny: false });
      } else if (t?.type === "TSAnyKeyword" || t?.type === "TSUnknownKeyword") {
        map.set(n.id.name, { members: [], isAny: true });
      } else {
        // Union / intersection / generic — treat as unresolvable
        map.set(n.id.name, { members: [], isAny: true });
      }
    }
  });
  return map;
}

// Extract prop names from a destructured param: ({ a, b, c = 1, ...rest })
function propsFromDestructure(param: any): { props: PropDecl[]; hasRest: boolean } {
  if (!param || param.type !== "ObjectPattern") return { props: [], hasRest: false };
  const props: PropDecl[] = [];
  let hasRest = false;
  for (const p of param.properties ?? []) {
    if (p.type === "RestElement") { hasRest = true; continue; }
    if (p.type === "ObjectProperty" && p.key) {
      let name: string | null = null;
      if (p.key.type === "Identifier" && !p.computed) name = p.key.name;
      else if (p.key.type === "StringLiteral") name = p.key.value;
      if (name) {
        // optional if value is AssignmentPattern (default value present)
        const optional = p.value?.type === "AssignmentPattern";
        props.push({ name, optional });
      }
    }
  }
  return { props, hasRest };
}

// Try to extract a component's prop contract from a function/arrow node.
function contractFromFunctionNode(
  name: string,
  fnNode: any,
  filePath: string,
  typeMap: Map<string, { members: any[]; isAny: boolean }>
): ComponentContract | null {
  const param = fnNode?.params?.[0];
  if (!param) {
    // No props — treat as zero-prop component
    return { name, definedIn: filePath, props: [], hasIndexSignature: false, resolvable: true };
  }

  // Case A: typed param `(props: Props)` or `({...}: Props)`
  const ann = param.typeAnnotation?.typeAnnotation;
  if (ann) {
    if (ann.type === "TSTypeLiteral") {
      const { props, hasIndex } = propsFromTypeMembers(ann.members ?? []);
      return { name, definedIn: filePath, props, hasIndexSignature: hasIndex, resolvable: true };
    }
    if (ann.type === "TSTypeReference" && ann.typeName?.type === "Identifier") {
      const ref = typeMap.get(ann.typeName.name);
      if (ref) {
        if (ref.isAny) return { name, definedIn: filePath, props: [], hasIndexSignature: true, resolvable: false };
        const { props, hasIndex } = propsFromTypeMembers(ref.members);
        return { name, definedIn: filePath, props, hasIndexSignature: hasIndex, resolvable: true };
      }
      // Unknown external type → unresolvable
      return { name, definedIn: filePath, props: [], hasIndexSignature: true, resolvable: false };
    }
    if (ann.type === "TSAnyKeyword") {
      return { name, definedIn: filePath, props: [], hasIndexSignature: true, resolvable: false };
    }
  }

  // Case B: destructured untyped param `({ a, b })`
  if (param.type === "ObjectPattern") {
    const { props, hasRest } = propsFromDestructure(param);
    return { name, definedIn: filePath, props, hasIndexSignature: hasRest, resolvable: true };
  }

  // Case C: plain identifier `(props)` with no type → can't infer
  return { name, definedIn: filePath, props: [], hasIndexSignature: true, resolvable: false };
}

// Find every exported component (function returning JSX) in the file.
function extractComponents(
  filePath: string,
  ast: any
): ComponentContract[] {
  const out: ComponentContract[] = [];
  const typeMap = buildLocalTypeMap(ast);

  // Helper: does this function body look like it returns JSX?
  function returnsJsx(fnNode: any): boolean {
    let found = false;
    walk(fnNode.body, (n: any) => {
      if (found) return;
      if (n.type === "JSXElement" || n.type === "JSXFragment") found = true;
    });
    return found;
  }

  walk(ast, (n: any, parent: any) => {
    // export function Foo(...) { ... }  /  function Foo(...) { ... }
    if (n.type === "FunctionDeclaration" && n.id?.name && /^[A-Z]/.test(n.id.name)) {
      if (returnsJsx(n)) {
        const c = contractFromFunctionNode(n.id.name, n, filePath, typeMap);
        if (c) out.push(c);
      }
    }
    // const Foo = (...) => { ... }  /  const Foo: FC<P> = (...) => { ... }
    if (n.type === "VariableDeclarator" && n.id?.type === "Identifier" && /^[A-Z]/.test(n.id.name)) {
      const init = n.init;
      if (!init) return;
      if (init.type === "ArrowFunctionExpression" || init.type === "FunctionExpression") {
        if (!returnsJsx(init)) return;
        // If declarator has a type annotation like `: FC<Props>` or `: React.FC<Props>`,
        // try to pull the type argument.
        const annTop = n.id.typeAnnotation?.typeAnnotation;
        if (annTop?.type === "TSTypeReference") {
          const tparams = annTop.typeParameters?.params;
          if (tparams && tparams.length > 0) {
            const t = tparams[0];
            if (t.type === "TSTypeLiteral") {
              const { props, hasIndex } = propsFromTypeMembers(t.members ?? []);
              out.push({ name: n.id.name, definedIn: filePath, props, hasIndexSignature: hasIndex, resolvable: true });
              return;
            }
            if (t.type === "TSTypeReference" && t.typeName?.type === "Identifier") {
              const ref = typeMap.get(t.typeName.name);
              if (ref) {
                if (ref.isAny) {
                  out.push({ name: n.id.name, definedIn: filePath, props: [], hasIndexSignature: true, resolvable: false });
                  return;
                }
                const { props, hasIndex } = propsFromTypeMembers(ref.members);
                out.push({ name: n.id.name, definedIn: filePath, props, hasIndexSignature: hasIndex, resolvable: true });
                return;
              }
            }
          }
        }
        const c = contractFromFunctionNode(n.id.name, init, filePath, typeMap);
        if (c) out.push(c);
      }
    }
  });

  // Dedupe by name (keep first)
  const seen = new Set<string>();
  return out.filter((c) => (seen.has(c.name) ? false : (seen.add(c.name), true)));
}

// ────────────────────────────────────────────────────────────────────────────
// 2) Imports (so we can map JSX <Foo /> → which file defined Foo).
// ────────────────────────────────────────────────────────────────────────────
function extractImports(ast: any): ImportBinding[] {
  const out: ImportBinding[] = [];
  walk(ast, (n: any) => {
    if (n.type !== "ImportDeclaration") return;
    const source = n.source?.value;
    if (!source) return;
    for (const spec of n.specifiers ?? []) {
      if (spec.type === "ImportDefaultSpecifier") {
        out.push({ local: spec.local.name, imported: "default", source });
      } else if (spec.type === "ImportSpecifier") {
        const imported =
          spec.imported.type === "Identifier" ? spec.imported.name : spec.imported.value;
        out.push({ local: spec.local.name, imported, source });
      } else if (spec.type === "ImportNamespaceSpecifier") {
        out.push({ local: spec.local.name, imported: "*", source });
      }
    }
  });
  return out;
}

// Resolve `./foo` / `../bar/baz` against the caller's path against the project paths.
function normalizePath(p: string): string {
  const parts: string[] = [];
  for (const seg of p.split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") parts.pop();
    else parts.push(seg);
  }
  return "/" + parts.join("/");
}
function dirname(p: string): string {
  const i = p.lastIndexOf("/");
  return i <= 0 ? "/" : p.slice(0, i);
}
const CODE_EXTS = [".tsx", ".ts", ".jsx", ".js"];
function resolveImportPath(callerPath: string, source: string, allPaths: string[]): string | null {
  if (!source.startsWith(".") && !source.startsWith("/")) return null;
  const map = new Set(allPaths.map(normalizePath));
  const base = source.startsWith("/")
    ? normalizePath(source)
    : normalizePath(dirname(callerPath) + "/" + source);
  if (map.has(base)) return base;
  for (const ext of CODE_EXTS) if (map.has(base + ext)) return base + ext;
  for (const ext of CODE_EXTS) if (map.has(base + "/index" + ext)) return base + "/index" + ext;
  return null;
}

// ────────────────────────────────────────────────────────────────────────────
// 3) Collect JSX usages: <LocalName prop1 prop2={...} {...spread} />
// ────────────────────────────────────────────────────────────────────────────
type JsxUsage = {
  tagName: string;            // local name as used in JSX
  passedProps: Set<string>;
  hasSpread: boolean;
  line?: number;
};

function extractJsxUsages(ast: any): JsxUsage[] {
  const out: JsxUsage[] = [];
  walk(ast, (n: any) => {
    if (n.type !== "JSXOpeningElement") return;
    let nameNode = n.name;
    while (nameNode && nameNode.type === "JSXMemberExpression") nameNode = nameNode.object;
    if (nameNode?.type !== "JSXIdentifier") return;
    const tagName: string = nameNode.name;
    if (!/^[A-Z]/.test(tagName)) return;
    const passed = new Set<string>();
    let hasSpread = false;
    for (const a of n.attributes ?? []) {
      if (a.type === "JSXSpreadAttribute") { hasSpread = true; continue; }
      if (a.type === "JSXAttribute" && a.name?.type === "JSXIdentifier") {
        passed.add(a.name.name);
      }
    }
    out.push({ tagName, passedProps: passed, hasSpread, line: n.loc?.start?.line });
  });
  return out;
}

// ────────────────────────────────────────────────────────────────────────────
// PUBLIC API
// ────────────────────────────────────────────────────────────────────────────
export function validatePropContracts(
  files: { path: string; content: string }[]
): PropContractIssue[] {
  const issues: PropContractIssue[] = [];
  const allPaths = files.map((f) => f.path);

  // Pass 1: parse + extract per-file exports + imports
  const fileMap = new Map<string, FileExportsLite>();
  for (const f of files) {
    if (!/\.(tsx?|jsx?)$/.test(f.path)) continue;
    const ast = tryParse(f.content);
    if (!ast) continue;
    fileMap.set(f.path, {
      path: f.path,
      components: extractComponents(f.path, ast),
      imports: extractImports(ast),
    });
  }

  // Build global registry: componentName + definedIn → contract (for cross-file lookup)
  const registry = new Map<string, ComponentContract>();
  for (const fe of fileMap.values()) {
    for (const c of fe.components) {
      registry.set(`${fe.path}::${c.name}`, c);
    }
  }

  // Pass 2: for each file, validate JSX usages against resolved contracts
  for (const f of files) {
    const fe = fileMap.get(f.path);
    if (!fe) continue;
    const ast = tryParse(f.content);
    if (!ast) continue;

    const usages = extractJsxUsages(ast);
    if (usages.length === 0) continue;

    // Build name → contract map for THIS file (locally defined + imported-and-resolved)
    const localContracts = new Map<string, ComponentContract>();
    for (const c of fe.components) localContracts.set(c.name, c);
    for (const imp of fe.imports) {
      const resolved = resolveImportPath(f.path, imp.source, allPaths);
      if (!resolved) continue;
      const targetFile = fileMap.get(resolved);
      if (!targetFile) continue;
      // Match by exported name. Default export not currently distinguished from named —
      // we look for any component with matching `imported` name; if "default", take first component.
      let match: ComponentContract | undefined;
      if (imp.imported === "default") {
        match = targetFile.components[0];
      } else {
        match = targetFile.components.find((c) => c.name === imp.imported);
      }
      if (match) localContracts.set(imp.local, match);
    }

    for (const u of usages) {
      const contract = localContracts.get(u.tagName);
      if (!contract || !contract.resolvable) continue;
      if (u.hasSpread) continue; // can't statically verify what spread provides

      // Missing required props → ERROR
      for (const p of contract.props) {
        if (p.optional) continue;
        if (!u.passedProps.has(p.name)) {
          issues.push({
            severity: "error",
            file: f.path,
            line: u.line,
            message: `<${u.tagName} /> is missing required prop "${p.name}". ${contract.name} is defined in ${contract.definedIn} and expects: ${contract.props.map((x) => x.name + (x.optional ? "?" : "")).join(", ") || "(none)"}.`,
          });
        }
      }

      // Unknown prop passed → WARN (suppressed if [key:string]:any)
      if (!contract.hasIndexSignature) {
        for (const passed of u.passedProps) {
          // Skip well-known DOM-ish / framework attrs that are forwarded
          if (passed === "key" || passed === "ref" || passed === "children" ||
              passed === "className" || passed === "style") continue;
          if (!contract.props.some((p) => p.name === passed)) {
            const known = contract.props.map((p) => p.name).join(", ") || "(none)";
            issues.push({
              severity: "error", // upgrade to error: typo'd prop usually crashes downstream
              file: f.path,
              line: u.line,
              message: `<${u.tagName} /> passes unknown prop "${passed}". ${contract.name} (in ${contract.definedIn}) only accepts: ${known}. Likely a typo or wrong field name.`,
            });
          }
        }
      }
    }
  }

  // Dedupe identical messages within the same file/line
  const seen = new Set<string>();
  return issues.filter((i) => {
    const k = `${i.file}::${i.line}::${i.message}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

// Format issues for an LLM repair prompt.
export function renderPropContractIssuesForPrompt(issues: PropContractIssue[]): string {
  if (issues.length === 0) return "";
  const errors = issues.filter((i) => i.severity === "error");
  const warns = issues.filter((i) => i.severity === "warn");
  const lines: string[] = [];
  if (errors.length) {
    lines.push("PROP CONTRACT ERRORS (fix these — they cause runtime crashes):");
    for (const e of errors) lines.push(`  • ${e.file}${e.line ? `:${e.line}` : ""} — ${e.message}`);
  }
  if (warns.length) {
    if (lines.length) lines.push("");
    lines.push("PROP CONTRACT WARNINGS:");
    for (const w of warns) lines.push(`  • ${w.file}${w.line ? `:${w.line}` : ""} — ${w.message}`);
  }
  return lines.join("\n");
}

// Pick the single file with the most errors → best target for one rewrite.
export function pickPropFixTarget(issues: PropContractIssue[]): string | null {
  const errs = issues.filter((i) => i.severity === "error");
  if (errs.length === 0) return null;
  const counts = new Map<string, number>();
  for (const e of errs) counts.set(e.file, (counts.get(e.file) ?? 0) + 1);
  let best: string | null = null;
  let bestN = 0;
  for (const [f, n] of counts) {
    if (n > bestN) { bestN = n; best = f; }
  }
  return best;
}
