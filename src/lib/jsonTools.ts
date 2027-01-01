import { parseTree, printParseErrorCode, type ParseError, type Node, createScanner } from "jsonc-parser";
import { parse, stringify } from "yaml";

export type JsonResult = { ok: true; value: unknown } |
  { ok: false; message: string; line: number; column: number; offset: number };

export function parseJsonWithLocation(raw: string): JsonResult {
  try {
    return { ok: true, value: JSON.parse(raw) };
  } catch {
    // WKWebView does not include a position in every SyntaxError.
    const errors: ParseError[] = [];
    parseTree(raw, errors, { disallowComments: true, allowTrailingComma: false });
    const first = errors[0];
    let offset = first?.offset ?? raw.length;
    const code = first ? printParseErrorCode(first.error) : "InvalidJSON";
    if (code === "InvalidSymbol") {
      const keyword = ["true", "false", "null", "-"].find(k => k[0] === raw[offset]);
      if (keyword) {
        const start = offset;
        while (offset - start < keyword.length && keyword[offset - start] === raw[offset]) offset++;
      }
    }
    if (code === "UnexpectedEndOfNumber") offset += first.length;
    if (raw[offset] === '"' && /Escape|Unicode|Character|EndOfString/.test(code)) {
      let i = offset + 1;
      while (i < raw.length && raw[i] !== '"' && raw.charCodeAt(i) >= 32) {
        if (raw[i++] !== "\\") continue;
        if (raw[i] === "u") {
          const digits = raw.slice(++i).match(/^[\da-f]{0,4}/i)![0];
          i += digits.length;
          if (digits.length < 4) break;
        } else if (/^["\\/bfnrt]$/.test(raw[i] ?? "")) i++;
        else break;
      }
      offset = i;
    }
    const lines = raw.slice(0, offset).split(/\r\n?|\n/);
    return { ok: false, message: code.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase(),
      line: lines.length, column: lines.at(-1)!.length + 1, offset };
  }
}

export function jsonPath(parent: string, key: number | string) {
  return parent + (typeof key === "number" ? "[" + key + "]" :
    /^[a-zA-Z_$][\w$]*$/.test(key) ? "." + key : "[" + JSON.stringify(key) + "]");
}

// Match JSON.parse semantics for repeated property names. Keep source spans so
// changing one token never rounds numbers or rewrites the rest of the document.
function sourceNode(root: Node | undefined, path: (string | number)[]) {
  let node = root;
  for (const key of path) {
    if (typeof key === "number") node = node?.children?.[key];
    else {
      const properties: Node[] = node?.children ?? [];
      node = undefined;
      for (let i = properties.length - 1; i >= 0; i--) {
        const children = properties[i].children;
        if (children?.[0].value === key) { node = children[1]; break; }
      }
    }
  }
  if (!node) throw Error("Value no longer exists");
  return node;
}

export function sourceReader(raw: string) {
  let root: Node | undefined;
  return (path: (string | number)[]) => {
    if (!path.length) return raw;
    root ??= parseTree(raw);
    const node = sourceNode(root, path);
    return raw.slice(node.offset, node.offset + node.length);
  };
}

export function replaceJsonLeaf(raw: string, path: (string | number)[], literal: string) {
  const node = sourceNode(parseTree(raw), path);
  JSON.parse(literal);
  return raw.slice(0, node.offset) + literal + raw.slice(node.offset + node.length);
}

export function layoutJson(raw: string, pretty: boolean) {
  const scanner = createScanner(raw, true);
  const parts: string[] = [];
  let depth = 0;
  let previous = "";
  while (scanner.getPosition() < raw.length) {
    scanner.scan();
    if (!scanner.getTokenLength()) break;
    const type = raw[scanner.getTokenOffset()];
    const closing = type === "}" || type === "]";
    const opened = previous === "{" || previous === "[";
    if (closing) depth--;
    if (pretty && !(closing && opened) && (closing || opened || previous === ",")) {
      parts.push("\n", "  ".repeat(depth));
    }
    parts.push(raw.slice(scanner.getTokenOffset(), scanner.getTokenOffset() + scanner.getTokenLength()));
    if (pretty && type === ":") parts.push(" ");
    if (type === "{" || type === "[") depth++;
    previous = type;
  }
  return parts.join("");
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function sortJsonKeys(value: unknown, order: "asc" | "desc"): unknown {
  if (Array.isArray(value)) return value.map(v => sortJsonKeys(v, order));
  if (!isRecord(value)) return value;
  const keys = Object.keys(value).sort();
  if (order === "desc") keys.reverse();
  return Object.fromEntries(keys.map(k => [k, sortJsonKeys(value[k], order)]));
}

export function filterJsonTree(value: unknown, query: string): unknown {
  const q = query.trim().toLowerCase();
  if (!q) return value;
  function visit(v: unknown): unknown {
    if (Array.isArray(v)) {
      const items = v.map(visit).filter(x => x !== undefined);
      return items.length ? items : undefined;
    }
    if (!isRecord(v)) return String(v).toLowerCase().includes(q) ? v : undefined;
    const entries = Object.entries(v).flatMap(([k, child]) => {
      const result = k.toLowerCase().includes(q) ? child : visit(child);
      return result === undefined ? [] : [[k, result]];
    });
    return entries.length ? Object.fromEntries(entries) : undefined;
  }
  const result = visit(value);
  return result !== undefined ? result : Array.isArray(value) ? [] : isRecord(value) ? {} : undefined;
}

const schemaKeys = new Set([
  "$schema", "$id", "$comment", "$defs", "definitions", "title", "description", "examples", "default",
  "deprecated", "readOnly", "writeOnly", "type", "required", "properties", "additionalProperties",
  "items", "enum", "const", "minimum", "maximum", "minLength", "maxLength", "pattern", "minItems", "maxItems",
]);

// Check the schema even for properties and items absent from this instance.
function checkSchema(rule: unknown): string | undefined {
  if (typeof rule === "boolean") return;
  if (!isRecord(rule)) return "Expected an object or boolean schema";
  for (const [key, value] of Object.entries(rule)) {
    if (!schemaKeys.has(key)) return "Unsupported schema keyword: " + key;
    const invalid = "Invalid schema keyword: " + key;
    if (key === "properties") {
      if (!isRecord(value)) return invalid;
      for (const child of Object.values(value)) {
        const issue = checkSchema(child);
        if (issue) return issue;
      }
    } else if (key === "items" || key === "additionalProperties") {
      const issue = checkSchema(value);
      if (issue) return issue;
    } else if (key === "type") {
      const types = Array.isArray(value) ? value : [value];
      if (!types.length || types.some(t => !["null", "array", "object", "integer", "number", "boolean", "string"].includes(t))) return invalid;
    } else if (key === "pattern") {
      if (typeof value !== "string") return invalid;
      try { new RegExp(value, "u"); } catch { return "Invalid schema pattern"; }
    } else if (key === "required" && (!Array.isArray(value) || value.some(k => typeof k !== "string"))) return invalid;
    else if (key === "enum" && (!Array.isArray(value) || !value.length)) return invalid;
    else if (/^(min|max)(Items|Length)$/.test(key) && (!Number.isInteger(value) || Number(value) < 0)) return invalid;
    else if ((key === "minimum" || key === "maximum") && typeof value !== "number") return invalid;
  }
}

export function validateJsonSchema(data: unknown, schema: unknown) {
  const errors: Array<{ path: string; message: string }> = [];
  function check(v: unknown, rule: unknown, path: string) {
    const issue = (message: string) => { errors.push({ path, message }); };
    if (rule === true) return;
    if (rule === false) return issue("Value is not allowed");
    if (!isRecord(rule)) return issue("Expected an object or boolean schema");
    const type = v === null ? "null" : Array.isArray(v) ? "array" : typeof v;
    if (rule.type !== undefined) {
      const types = Array.isArray(rule.type) ? rule.type : [rule.type];
      if (!types.includes(type) && !(types.includes("integer") && Number.isInteger(v))) {
        return issue("Expected " + types.join(" or ") + ", got " + type);
      }
    }
    const equal = (other: unknown) => JSON.stringify(sortJsonKeys(v, "asc")) === JSON.stringify(sortJsonKeys(other, "asc"));
    if (Array.isArray(rule.enum) && !rule.enum.some(equal)) issue("Value is outside the allowed set");
    if ("const" in rule && !equal(rule.const)) issue("Expected " + JSON.stringify(rule.const));
    function bounds(n: number, min: unknown, max: unknown, label: string) {
      if (typeof min === "number" && n < min) issue(label + " must be at least " + min);
      if (typeof max === "number" && n > max) issue(label + " must be at most " + max);
    }
    if (typeof v === "number") bounds(v, rule.minimum, rule.maximum, "Value");
    if (typeof v === "string") {
      bounds([...v].length, rule.minLength, rule.maxLength, "Length");
      if (typeof rule.pattern === "string") {
        try {
          if (!new RegExp(rule.pattern, "u").test(v)) issue("Does not match " + rule.pattern);
        } catch { issue("Invalid schema pattern"); }
      }
    }
    if (Array.isArray(v)) {
      bounds(v.length, rule.minItems, rule.maxItems, "Item count");
      if ("items" in rule) v.forEach((item, i) => check(item, rule.items, jsonPath(path, i)));
    }
    if (isRecord(v)) {
      if (Array.isArray(rule.required)) {
        for (const key of rule.required) {
          if (!Object.hasOwn(v, key)) errors.push({ path: jsonPath(path, key), message: "Required property missing" });
        }
      }
      const props = isRecord(rule.properties) ? rule.properties : {};
      for (const [key, child] of Object.entries(v)) {
        const next = jsonPath(path, key);
        if (Object.hasOwn(props, key)) check(child, props[key], next);
        else if (rule.additionalProperties === false) errors.push({ path: next, message: "Unexpected property" });
        else if ("additionalProperties" in rule) check(child, rule.additionalProperties, next);
      }
    }
  }
  const issue = checkSchema(schema);
  if (issue) return [{ path: "$", message: issue }];
  check(data, schema, "$");
  return errors;
}

export function jsonToYaml(value: unknown): string {
  return stringify(value, { lineWidth: 0 });
}

export function yamlToJson(yaml: string): unknown {
  const value: unknown = parse(yaml, { maxAliasCount: 0, stringKeys: true });
  JSON.stringify(value, (_, v) => {
    if (typeof v === "number" && !Number.isFinite(v)) throw Error("Non-finite numbers cannot be represented in JSON");
    return v;
  });
  return value;
}
