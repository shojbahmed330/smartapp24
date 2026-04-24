// AST-based null-safety smoke check for AI-generated TSX/TS files.
//
// Replaces the old regex `runtimeSmokeCheck` in validator.ts. The regex version
// missed common cases (member access chains, computed properties, ternary
// expressions, function returns, etc.) and false-positived on unrelated
// identifiers that happened to share a name.
//
// This walks the Babel AST and only flags an identifier when it can PROVE the
// identifier is unguarded AND not provably array/number/string. "Provably safe"
// providers we recognise:
//   - Array literal init:           `const xs = [...]`
//   - useState array default:       `const [xs] = useState([])` / `useState<T[]>([])`
//   - Param/destr default:          `function f(xs = [])` / `const { xs = [] } = props`
//   - Array-returning method chain: `const xs = something.filter(...)`
//   - Number literal init:          `const n = 0`
//   - Number useState default:      `const [n] = useState(0)`
//   - Param default:                `function f(n = 0)`
//
// Anything not in that set, when used as `id.map(...)` / `id.toFixed(...)` /
// `id.length` WITHOUT optional chaining, a `?? []` default, an `Array.isArray`
// guard, or being a known global (`Array`, `Object`, `Math`, `JSON`, `React`),
// is flagged.

import * as parser from "https://esm.sh/@babel/parser@7.24.7";

export type SmokeIssue = {
  message: string;
  line?: number;
  snippet?: string;
};

const PARSER_PLUGINS: any[] = ["jsx", "typescript"];

const ARRAY_METHODS = new Set([
  "map", "filter", "forEach", "reduce", "reduceRight",
  "some", "every", "find", "findIndex", "flatMap", "flat",
  "includes", "indexOf", "join", "slice", "concat", "sort", "reverse",
]);
const NUMBER_METHODS = new Set(["toFixed", "toLocaleString", "toExponential", "toPrecision"]);
const ARRAY_RETURNING_METHODS = new Set([
  "map", "filter", "slice", "concat", "sort", "reverse", "flat", "flatMap", "split",
]);
const SAFE_GLOBALS = new Set([
  "Array", "Object", "JSON", "Math", "React", "Number", "String", "Boolean",
  "Date", "RegExp", "Error", "Promise", "console", "window", "document",
  "localStorage", "sessionStorage", "navigator", "performance", "URL",
  "Symbol", "Map", "Set", "WeakMap", "WeakSet",
]);

type ProvableShape = "array" | "number" | "string" | "object" | "unknown";

interface ScopeBindings {
  // Map of identifier name -> what we can prove about it
  shapes: Map<string, ProvableShape>;
  parent: ScopeBindings | null;
}

function makeScope(parent: ScopeBindings | null = null): ScopeBindings {
  return { shapes: new Map(), parent };
}

function lookupShape(scope: ScopeBindings, name: string): ProvableShape {
  let s: ScopeBindings | null = scope;
  while (s) {
    if (s.shapes.has(name)) return s.shapes.get(name)!;
    s = s.parent;
  }
  return "unknown";
}

// Try to derive a provable shape from an initializer/default-value expression.
function inferShape(node: any): ProvableShape {
  if (!node) return "unknown";
  switch (node.type) {
    case "ArrayExpression":
      return "array";
    case "ObjectExpression":
      return "object";
    case "NumericLiteral":
      return "number";
    case "StringLiteral":
    case "TemplateLiteral":
      return "string";
    case "BooleanLiteral":
      return "unknown"; // not relevant
    case "CallExpression": {
      // useState(<initial>) — pull from arg
      const callee = node.callee;
      if (
        callee?.type === "Identifier" &&
        (callee.name === "useState" || callee.name === "useRef" || callee.name === "useMemo")
      ) {
        if (node.arguments.length > 0) {
          const inner = inferShape(node.arguments[0]);
          if (inner !== "unknown") return inner;
        }
        // useState<T[]>() — read TS type arguments
        const typeArg = node.typeArguments?.params?.[0] || node.typeParameters?.params?.[0];
        if (typeArg) {
          if (typeArg.type === "TSArrayType" || typeArg.type === "TSTupleType") return "array";
          if (typeArg.type === "TSNumberKeyword") return "number";
          if (typeArg.type === "TSStringKeyword") return "string";
        }
        return "unknown";
      }
      // x.filter(...) / x.map(...) → array
      if (callee?.type === "MemberExpression" && callee.property?.type === "Identifier") {
        if (ARRAY_RETURNING_METHODS.has(callee.property.name)) return "array";
      }
      // Array.from / Array.of / Object.keys / Object.values / Object.entries → array
      if (
        callee?.type === "MemberExpression" &&
        callee.object?.type === "Identifier" &&
        callee.property?.type === "Identifier"
      ) {
        const obj = callee.object.name;
        const prop = callee.property.name;
        if (obj === "Array" && (prop === "from" || prop === "of")) return "array";
        if (obj === "Object" && (prop === "keys" || prop === "values" || prop === "entries")) return "array";
      }
      return "unknown";
    }
    case "LogicalExpression":
      // a ?? [] / a || [] / a ?? 0
      if (node.operator === "??" || node.operator === "||") {
        const right = inferShape(node.right);
        if (right !== "unknown") return right;
      }
      return "unknown";
    case "ConditionalExpression": {
      const a = inferShape(node.consequent);
      const b = inferShape(node.alternate);
      if (a === b && a !== "unknown") return a;
      return "unknown";
    }
    case "TSAsExpression":
    case "TSTypeAssertion":
      return inferShape(node.expression);
    default:
      return "unknown";
  }
}

// Bind a pattern (LHS of `const X = ...` or function param) into a scope.
function bindPattern(scope: ScopeBindings, pattern: any, valueShape: ProvableShape, init: any) {
  if (!pattern) return;
  switch (pattern.type) {
    case "Identifier":
      scope.shapes.set(pattern.name, valueShape);
      break;
    case "AssignmentPattern":
      // `x = []` — default value
      bindPattern(scope, pattern.left, inferShape(pattern.right), pattern.right);
      break;
    case "ArrayPattern": {
      // `const [a, b] = useState(...)` — useState returns [value, setter]
      // First element gets the inferred shape of the init.
      if (pattern.elements?.[0]) {
        bindPattern(scope, pattern.elements[0], valueShape, init);
      }
      // Second element (setter) is a function — mark unknown.
      for (let i = 1; i < (pattern.elements?.length || 0); i++) {
        if (pattern.elements[i]) bindPattern(scope, pattern.elements[i], "unknown", null);
      }
      break;
    }
    case "ObjectPattern":
      for (const prop of pattern.properties || []) {
        if (prop.type === "ObjectProperty") {
          // `const { foo = [] } = obj` — use default shape if present
          if (prop.value?.type === "AssignmentPattern") {
            bindPattern(scope, prop.value.left, inferShape(prop.value.right), prop.value.right);
          } else if (prop.value?.type === "Identifier") {
            scope.shapes.set(prop.value.name, "unknown");
          } else {
            bindPattern(scope, prop.value, "unknown", null);
          }
        } else if (prop.type === "RestElement") {
          bindPattern(scope, prop.argument, "object", null);
        }
      }
      break;
    case "RestElement":
      bindPattern(scope, pattern.argument, "array", null);
      break;
  }
}

// Walk the AST and collect bindings + check unsafe usages.
function walk(
  node: any,
  scope: ScopeBindings,
  parent: any,
  onIssue: (issue: SmokeIssue) => void,
  ctx: { lines: string[]; stop: { hit: boolean } },
) {
  if (!node || typeof node !== "object" || ctx.stop.hit) return;

  // ── Collect new bindings as we descend ──
  switch (node.type) {
    case "VariableDeclaration":
      for (const decl of node.declarations || []) {
        const shape = inferShape(decl.init);
        bindPattern(scope, decl.id, shape, decl.init);
      }
      break;
    case "FunctionDeclaration":
    case "FunctionExpression":
    case "ArrowFunctionExpression": {
      // Params get their own scope
      const fnScope = makeScope(scope);
      for (const p of node.params || []) {
        if (p.type === "AssignmentPattern") {
          bindPattern(fnScope, p.left, inferShape(p.right), p.right);
        } else {
          bindPattern(fnScope, p, "unknown", null);
        }
      }
      // Function name (declarations only) is a binding in outer scope
      if (node.type === "FunctionDeclaration" && node.id?.name) {
        scope.shapes.set(node.id.name, "unknown");
      }
      // Walk body in fnScope
      if (node.body) walk(node.body, fnScope, node, onIssue, ctx);
      return; // we already walked
    }
    case "ClassDeclaration":
      if (node.id?.name) scope.shapes.set(node.id.name, "unknown");
      break;
    case "ImportDeclaration":
      for (const spec of node.specifiers || []) {
        if (spec.local?.name) scope.shapes.set(spec.local.name, "unknown");
      }
      break;
  }

  // ── Check for unsafe member access on identifiers ──
  if (node.type === "MemberExpression" && !node.optional) {
    // Skip safe contexts:
    //  - parent is OptionalMemberExpression / OptionalCallExpression with optional: true
    //  - inside a `Array.isArray(x) && x.method(...)` LogicalExpression — we only
    //    check the call site itself; if user wrote `Array.isArray(x) && x.map(...)`
    //    that's parsed as LogicalExpression > CallExpression > MemberExpression(x.map)
    //    and we cannot easily know without scope flow analysis. So we accept the
    //    `&&` check by inspecting the parent chain.
    const obj = node.object;
    const prop = node.property;
    if (obj?.type === "Identifier" && prop?.type === "Identifier" && !node.computed) {
      const name = obj.name;
      const method = prop.name;
      if (!SAFE_GLOBALS.has(name)) {
        const shape = lookupShape(scope, name);
        const isArrayMethodCall =
          ARRAY_METHODS.has(method) &&
          parent?.type === "CallExpression" &&
          parent.callee === node;
        const isNumberMethodCall =
          NUMBER_METHODS.has(method) &&
          parent?.type === "CallExpression" &&
          parent.callee === node;
        const isLengthAccess = method === "length";

        if (isArrayMethodCall && shape !== "array") {
          // Check `Array.isArray(name) &&` guard in ancestors
          if (!isGuardedByArrayIsArray(node, name) && !isGuardedByTruthyCheck(node, name)) {
            onIssue({
              message: `Unguarded "${name}.${method}(...)" — value not provably an array. Use "(${name} ?? []).${method}(...)" or "${name}?.${method}(...)" or "Array.isArray(${name}) && ${name}.${method}(...)".`,
              line: node.loc?.start.line,
              snippet: makeSnippet(ctx.lines, node.loc?.start.line),
            });
            ctx.stop.hit = true;
            return;
          }
        }
        if (isNumberMethodCall && shape !== "number") {
          if (!isGuardedByTruthyCheck(node, name)) {
            onIssue({
              message: `Unguarded "${name}.${method}(...)" — value not provably a number. Use "(${name} ?? 0).${method}(...)" or "${name}?.${method}(...)".`,
              line: node.loc?.start.line,
              snippet: makeSnippet(ctx.lines, node.loc?.start.line),
            });
            ctx.stop.hit = true;
            return;
          }
        }
        if (isLengthAccess && shape !== "array" && shape !== "string") {
          if (!isGuardedByTruthyCheck(node, name) && !isGuardedByArrayIsArray(node, name)) {
            onIssue({
              message: `Unguarded "${name}.length" — value not provably an array/string. Use "${name}?.length" or "(${name} ?? []).length".`,
              line: node.loc?.start.line,
              snippet: makeSnippet(ctx.lines, node.loc?.start.line),
            });
            ctx.stop.hit = true;
            return;
          }
        }
      }
    }
  }

  // ── Check for useState<T>() with no initial value ──
  if (
    node.type === "CallExpression" &&
    node.callee?.type === "Identifier" &&
    node.callee.name === "useState" &&
    (!node.arguments || node.arguments.length === 0)
  ) {
    // Allow if a TS type parameter explicitly includes `| undefined` or `| null`
    const typeParams = node.typeArguments?.params || node.typeParameters?.params || [];
    const allowsUndef = typeParams.some((t: any) => {
      if (t.type !== "TSUnionType") return false;
      return (t.types || []).some(
        (u: any) => u.type === "TSUndefinedKeyword" || u.type === "TSNullKeyword",
      );
    });
    if (!allowsUndef) {
      onIssue({
        message: `useState<...>() called WITHOUT an initial value. Use useState<T[]>([]), useState<string>(''), useState<number>(0), or useState<T | null>(null).`,
        line: node.loc?.start.line,
        snippet: makeSnippet(ctx.lines, node.loc?.start.line),
      });
      ctx.stop.hit = true;
      return;
    }
  }

  // ── Recurse into children ──
  for (const key of Object.keys(node)) {
    if (key === "loc" || key === "start" || key === "end" || key === "range" || key === "leadingComments" || key === "trailingComments") continue;
    const child = node[key];
    if (Array.isArray(child)) {
      for (const c of child) {
        if (c && typeof c === "object" && c.type) walk(c, scope, node, onIssue, ctx);
        if (ctx.stop.hit) return;
      }
    } else if (child && typeof child === "object" && child.type) {
      walk(child, scope, node, onIssue, ctx);
      if (ctx.stop.hit) return;
    }
  }
}

// Walk up the AST? We don't keep parent pointers — but Babel parse output
// doesn't include them. Instead, both guard-checks scan the *source line* as a
// cheap heuristic: if the same line contains `Array.isArray(name)` before the
// member access, or a truthy check `name &&`, we accept it. This is conservative
// but eliminates the most common false positives.
function isGuardedByArrayIsArray(node: any, name: string): boolean {
  // Without parent pointers we use a string heuristic on the surrounding line.
  // This is intentionally narrow: same-line `Array.isArray(name) && ...` only.
  const line: number | undefined = node.loc?.start.line;
  if (typeof line !== "number") return false;
  const src: string = node._sourceLine || "";
  if (!src) return false;
  return new RegExp(`Array\\.isArray\\s*\\(\\s*${escapeReg(name)}\\s*\\)\\s*&&`).test(src);
}
function isGuardedByTruthyCheck(node: any, name: string): boolean {
  const src: string = node._sourceLine || "";
  if (!src) return false;
  // `name && name.method(...)` or `name?.method(...)` (the `?.` parses to
  // OptionalMemberExpression so we wouldn't hit MemberExpression — but be safe)
  return (
    new RegExp(`\\b${escapeReg(name)}\\s*&&\\s*${escapeReg(name)}\\b`).test(src) ||
    new RegExp(`\\b${escapeReg(name)}\\?\\.`).test(src)
  );
}
function escapeReg(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function makeSnippet(lines: string[], line?: number): string {
  if (typeof line !== "number") return "";
  const start = Math.max(0, line - 3);
  const end = Math.min(lines.length, line + 2);
  return lines
    .slice(start, end)
    .map((ln, i) => {
      const n = start + i + 1;
      const marker = n === line ? ">>" : "  ";
      return `${marker} ${String(n).padStart(4)} | ${ln}`;
    })
    .join("\n");
}

// Pre-pass: tag each AST node with its source line text so the guard heuristics
// can read the surrounding code without re-splitting on every check.
function tagSourceLines(node: any, lines: string[]) {
  if (!node || typeof node !== "object") return;
  const ln = node.loc?.start.line;
  if (typeof ln === "number" && ln >= 1 && ln <= lines.length) {
    node._sourceLine = lines[ln - 1];
  }
  for (const key of Object.keys(node)) {
    if (key === "loc" || key === "_sourceLine") continue;
    const child = node[key];
    if (Array.isArray(child)) {
      for (const c of child) if (c && typeof c === "object") tagSourceLines(c, lines);
    } else if (child && typeof child === "object") {
      tagSourceLines(child, lines);
    }
  }
}

/**
 * AST-based runtime smoke check. Returns the FIRST risky pattern found, or
 * null if the file is clean. Replaces the older regex `runtimeSmokeCheck`.
 */
export function runtimeSmokeCheckAst(path: string, content: string): SmokeIssue | null {
  if (!/\.(tsx?|jsx?)$/.test(path)) return null;
  if (!content || content.trim().length === 0) return null;

  let ast: any;
  try {
    ast = parser.parse(content, {
      sourceType: "module",
      allowImportExportEverywhere: true,
      allowReturnOutsideFunction: true,
      errorRecovery: false,
      plugins: PARSER_PLUGINS,
    });
  } catch {
    // Syntax errors are caught by validateCode in validator.ts — don't double-report.
    return null;
  }

  const lines = content.split("\n");
  tagSourceLines(ast, lines);

  const rootScope = makeScope(null);
  let firstIssue: SmokeIssue | null = null;
  const ctx = { lines, stop: { hit: false } };
  walk(ast, rootScope, null, (issue) => {
    if (!firstIssue) firstIssue = issue;
  }, ctx);
  return firstIssue;
}
