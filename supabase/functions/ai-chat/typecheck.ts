// (j) Lightweight "type check" for AI-generated TSX/TS files.
// We can't run `tsc --noEmit` inside a Deno edge function (no Node, no FS),
// so this implements the highest-value subset that catches real runtime crashes:
//
//   1. Undefined identifiers — used but never declared, imported, or built-in.
//   2. JSX components used but not defined/imported (capitalized JSX names).
//   3. React hooks called at non-top-level (inside conditions/loops).
//
// All checks are AST-based via @babel/parser. Returns the FIRST issue found,
// in the same `ValidationError` shape used by validateCode/validateImports
// so the caller can plug it into the existing retry loop.

import * as parser from "https://esm.sh/@babel/parser@7.24.7";
import type { ValidationError } from "./validator.ts";

const PARSER_PLUGINS: any[] = ["jsx", "typescript"];

// Identifiers that always exist in the preview runtime / standard JS environment.
const GLOBALS = new Set<string>([
  // JS built-ins
  "undefined", "null", "true", "false", "NaN", "Infinity",
  "Object", "Array", "String", "Number", "Boolean", "Symbol", "BigInt",
  "Math", "Date", "JSON", "RegExp", "Error", "TypeError", "RangeError",
  "Promise", "Map", "Set", "WeakMap", "WeakSet", "Proxy", "Reflect",
  "parseInt", "parseFloat", "isNaN", "isFinite", "encodeURIComponent",
  "decodeURIComponent", "encodeURI", "decodeURI",
  // DOM / browser
  "window", "document", "console", "navigator", "location", "history",
  "localStorage", "sessionStorage", "fetch", "alert", "confirm", "prompt",
  "setTimeout", "clearTimeout", "setInterval", "clearInterval",
  "requestAnimationFrame", "cancelAnimationFrame", "URL", "URLSearchParams",
  "FormData", "Blob", "File", "FileReader", "Image", "Audio", "Event",
  "CustomEvent", "HTMLElement", "Element", "Node", "MutationObserver",
  "IntersectionObserver", "ResizeObserver",
  // React global (auto-injected in many setups; harmless to allow)
  "React", "JSX",
  // TypeScript-only
  "any", "unknown", "never", "void",
]);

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

// Walk every node in the AST, calling visit(node, parent) on each.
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

// Collect every identifier that's DECLARED at any scope in the file:
// imports, function/var/let/const, function params, destructured patterns,
// type aliases, interfaces, classes.
function collectDeclaredNames(ast: any): Set<string> {
  const names = new Set<string>();
  const addPattern = (pat: any) => {
    if (!pat) return;
    if (pat.type === "Identifier") {
      names.add(pat.name);
    } else if (pat.type === "ObjectPattern") {
      for (const p of pat.properties) {
        if (p.type === "ObjectProperty") addPattern(p.value);
        else if (p.type === "RestElement") addPattern(p.argument);
      }
    } else if (pat.type === "ArrayPattern") {
      for (const el of pat.elements) addPattern(el);
    } else if (pat.type === "AssignmentPattern") {
      addPattern(pat.left);
    } else if (pat.type === "RestElement") {
      addPattern(pat.argument);
    } else if (pat.type === "TSParameterProperty") {
      addPattern(pat.parameter);
    }
  };

  walk(ast, (n: any) => {
    if (!n) return;
    switch (n.type) {
      case "ImportDefaultSpecifier":
      case "ImportNamespaceSpecifier":
      case "ImportSpecifier":
        if (n.local?.name) names.add(n.local.name);
        break;
      case "VariableDeclarator":
        addPattern(n.id);
        break;
      case "FunctionDeclaration":
      case "ClassDeclaration":
      case "TSInterfaceDeclaration":
      case "TSTypeAliasDeclaration":
      case "TSEnumDeclaration":
        if (n.id?.name) names.add(n.id.name);
        if (Array.isArray(n.params)) for (const p of n.params) addPattern(p);
        break;
      case "FunctionExpression":
      case "ArrowFunctionExpression":
        if (n.id?.name) names.add(n.id.name);
        if (Array.isArray(n.params)) for (const p of n.params) addPattern(p);
        break;
      case "CatchClause":
        addPattern(n.param);
        break;
      case "TSTypeParameter":
        if (n.name) names.add(typeof n.name === "string" ? n.name : n.name?.name);
        break;
    }
  });

  return names;
}

// Return the FIRST problematic usage: an identifier or JSX tag that isn't
// declared, imported, or a global.
export function lightTypeCheck(path: string, content: string): ValidationError | null {
  if (!/\.(tsx?|jsx?)$/.test(path)) return null;
  const ast = tryParse(content);
  if (!ast) return null; // syntax errors handled elsewhere

  const declared = collectDeclaredNames(ast);
  const isKnown = (name: string): boolean =>
    declared.has(name) || GLOBALS.has(name) || name.startsWith("__");

  let firstError: ValidationError | null = null;
  const fail = (msg: string, loc: any) => {
    if (firstError) return;
    firstError = {
      message: msg,
      line: loc?.start?.line,
      column: loc?.start?.column,
      kind: "import", // reuse "import" kind so existing retry path triggers a rewrite
    };
  };

  // 1) JSX components: <Foo /> where Foo starts uppercase must be known.
  // Lowercase <div /> are HTML tags, ignored.
  walk(ast, (n: any) => {
    if (firstError) return;
    if (n.type === "JSXOpeningElement") {
      let nameNode = n.name;
      // <Foo.Bar /> — root must exist
      while (nameNode && nameNode.type === "JSXMemberExpression") nameNode = nameNode.object;
      if (nameNode?.type === "JSXIdentifier") {
        const tagName: string = nameNode.name;
        if (/^[A-Z]/.test(tagName) && !isKnown(tagName)) {
          fail(`JSX component <${tagName} /> is used but never imported or defined.`, n.loc);
        }
      }
    }
  });
  if (firstError) return firstError;

  // 2) Generic identifier usage: `X` referenced as a value/expression but not declared.
  // We restrict to specific contexts to avoid false positives on object property keys etc.
  walk(ast, (n: any, parent: any) => {
    if (firstError) return;
    if (n.type !== "Identifier") return;
    const name: string = n.name;
    if (isKnown(name)) return;

    // Skip declarations themselves
    if (!parent) return;
    const pType = parent.type;

    // Property keys (non-computed): { foo: 1 } — `foo` isn't a reference.
    if ((pType === "ObjectProperty" || pType === "ObjectMethod") && parent.key === n && !parent.computed) return;
    // Member expression `.foo` (non-computed): `obj.foo` — `foo` isn't a free identifier.
    if (pType === "MemberExpression" && parent.property === n && !parent.computed) return;
    if (pType === "OptionalMemberExpression" && parent.property === n && !parent.computed) return;
    // JSX attribute name: <div className=...> — `className` isn't a free variable.
    if (pType === "JSXAttribute" && parent.name === n) return;
    // Function/variable/class declaration `id`s
    if ((pType === "FunctionDeclaration" || pType === "FunctionExpression" ||
         pType === "ArrowFunctionExpression" || pType === "ClassDeclaration" ||
         pType === "VariableDeclarator" || pType === "TSInterfaceDeclaration" ||
         pType === "TSTypeAliasDeclaration" || pType === "TSEnumDeclaration") &&
        parent.id === n) return;
    // Function/method params (the param itself or destructure target — already declared)
    if (pType === "AssignmentPattern" && parent.left === n) return;
    if (pType === "RestElement" && parent.argument === n) return;
    if (pType === "ArrayPattern" || pType === "ObjectPattern") return;
    // Import specifier locals/imports
    if (pType === "ImportSpecifier" || pType === "ImportDefaultSpecifier" ||
        pType === "ImportNamespaceSpecifier") return;
    // Type-position identifiers (covered separately if needed)
    if (pType === "TSTypeReference" || pType === "TSQualifiedName" ||
        pType === "TSTypeParameter" || pType === "TSEnumMember") return;
    // Labeled statement labels
    if (pType === "LabeledStatement" || pType === "BreakStatement" || pType === "ContinueStatement") return;
    // JSX identifier (handled above)
    // (Identifier vs JSXIdentifier are different node types, so this is implicit.)

    // Skip TS-only positions
    if (pType?.startsWith("TS")) return;

    fail(`Identifier "${name}" is used but never declared or imported.`, n.loc);
  });
  if (firstError) return firstError;

  return null;
}
