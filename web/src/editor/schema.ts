import type { WidgetType } from "../layout/types";

// The GET /schema body (server/src/ScDataTunnel.Core/Protos/SchemaBuilder.cs) and the field tree the
// editor's field picker is built from. Paths are the ones bindings use (values.ts, getPath): proto
// field names joined with dots, list items by index.

export interface SchemaField {
  name: string;
  number: number;
  /** The proto type: "double", "bool", "enum", "message", … */
  type: string;
  /** How it appears in the JSON: 64-bit integers are strings. */
  jsonType: "boolean" | "string" | "number" | "object" | "array";
  /** Full name of the message or enum type. */
  typeName?: string | null;
  repeated: boolean;
  optional: boolean;
  map?: boolean | null;
}

export interface Schema {
  protoSource: string;
  root: string;
  /** Section name → its message type's full name (or a scalar type). */
  sections: Record<string, string>;
  messages: Record<string, { fields: SchemaField[] }>;
  enums: Record<string, string[]>;
}

/** What a value is, as far as a binding cares. */
export type ValueKind = "number" | "boolean" | "enum" | "string" | "message" | "list" | "map";

const INTEGER_64 = new Set(["int64", "uint64", "sint64", "fixed64", "sfixed64"]);

export function kindOf(field: SchemaField): ValueKind {
  if (field.map) return "map";
  if (field.repeated) return "list";
  return elementKind(field);
}

/** The kind of one value of the field (for a list: one item). */
function elementKind(field: SchemaField): ValueKind {
  if (field.type === "message" || field.type === "group") return "message";
  if (field.type === "enum") return "enum";
  if (field.jsonType === "boolean") return "boolean";
  if (field.jsonType === "number" || INTEGER_64.has(field.type)) return "number";
  return "string";
}

/** A node of the field tree: a section, a field, or the first item of a list. */
export interface FieldNode {
  /** Shown in the tree: the field name, or "[0]" for a list's first item. */
  label: string;
  section: string;
  /** Inside the section; "" for the section itself. */
  path: string;
  kind: ValueKind;
  /** Message nodes: the type whose fields are the children. */
  typeName?: string;
  /** Enum nodes: the values, as the JSON spells them. */
  enumValues?: string[];
  /** Whether the node has children (message or list). */
  branch: boolean;
}

function join(path: string, name: string): string {
  return path ? `${path}.${name}` : name;
}

/** The top of the tree: one node per section. */
export function sectionNodes(schema: Schema): FieldNode[] {
  return Object.entries(schema.sections).map(([section, typeName]) => {
    const message = schema.messages[typeName] !== undefined;
    return { label: section, section, path: "", kind: message ? "message" : "string", typeName: message ? typeName : undefined, branch: message };
  });
}

function nodeFor(schema: Schema, section: string, path: string, label: string, field: SchemaField, element = false): FieldNode {
  const kind = element ? elementKind(field) : kindOf(field);
  const typeName = field.typeName ?? undefined;
  return {
    label,
    section,
    path,
    kind,
    typeName: kind === "message" ? typeName : undefined,
    enumValues: kind === "enum" && typeName ? schema.enums[typeName] : undefined,
    branch: kind === "message" || kind === "list",
  };
}

/**
 * The children of a node: a message's fields, or a list's first item. Maps are leaves: their keys
 * aren't known ahead.
 */
export function childrenOf(schema: Schema, node: FieldNode): FieldNode[] {
  if (node.kind === "message" && node.typeName) {
    const message = schema.messages[node.typeName];
    return (message?.fields ?? []).map((f) => nodeFor(schema, node.section, join(node.path, f.name), f.name, f));
  }
  if (node.kind === "list") {
    const field = fieldAt(schema, node.section, node.path)?.field;
    if (!field) return [];
    return [nodeFor(schema, node.section, join(node.path, "0"), "[0]", field, true)];
  }
  return [];
}

export interface FieldInfo {
  field?: SchemaField;
  kind: ValueKind;
  enumValues?: string[];
}

/** What is at a binding's path, or undefined when the schema has no such field. */
export function fieldAt(schema: Schema, section: string, path: string): FieldInfo | undefined {
  const sectionType = schema.sections[section];
  if (sectionType === undefined) return undefined;
  if (path === "") return { kind: schema.messages[sectionType] ? "message" : "string" };
  let typeName: string | undefined = sectionType;
  let current: FieldInfo | undefined;
  const segments = path.split(".");
  for (let i = 0; i < segments.length; i++) {
    const segment = segments[i];
    if (current?.kind === "list" && /^\d+$/.test(segment)) {
      const item = elementKind(current.field!);
      const itemType = current.field!.typeName ?? undefined;
      current = { field: current.field, kind: item, enumValues: item === "enum" && itemType ? schema.enums[itemType] : undefined };
      typeName = item === "message" ? itemType : undefined;
      continue;
    }
    if (current && current.kind !== "message") return undefined;
    const field: SchemaField | undefined = typeName ? schema.messages[typeName]?.fields.find((f) => f.name === segment) : undefined;
    if (!field) return undefined;
    const kind = kindOf(field);
    const fieldType = field.typeName ?? undefined;
    current = { field, kind, enumValues: kind === "enum" && fieldType ? schema.enums[fieldType] : undefined };
    typeName = kind === "message" ? fieldType : undefined;
  }
  return current;
}

/** Whether a value of this kind can be shown or compared by a widget (not a whole message or list). */
export function isBindable(kind: ValueKind): boolean {
  return kind === "number" || kind === "boolean" || kind === "enum" || kind === "string";
}

/** The widget type to suggest for a value (docs/PLAN.md 2.5.6): a lamp for a boolean, else a readout. */
export function suggestType(kind: ValueKind): WidgetType {
  return kind === "boolean" ? "indicator" : "readout";
}

/** The widget types that can show a value of this kind: bars and gauges need a number. */
export function typesFor(kind: ValueKind): WidgetType[] {
  const common: WidgetType[] = ["readout", "indicator", "button", "toggle", "label"];
  return kind === "number" ? ["bar", "gauge", ...common] : common;
}

/**
 * Bindable fields whose path contains every word of `query` (case-insensitive), breadth first.
 * Recursive messages are cut off at `maxDepth`, and the walk at `maxNodes`; at most `limit` results.
 */
export function searchFields(schema: Schema, query: string, { maxDepth = 8, limit = 100, maxNodes = 20_000 } = {}): FieldNode[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const results: FieldNode[] = [];
  let level = sectionNodes(schema);
  let visited = 0;
  for (let depth = 0; depth <= maxDepth && level.length > 0 && results.length < limit; depth++) {
    const next: FieldNode[] = [];
    for (const node of level) {
      if (++visited > maxNodes) return results;
      const text = `${node.section}.${node.path}`.toLowerCase();
      if (isBindable(node.kind) && words.every((w) => text.includes(w))) {
        results.push(node);
        if (results.length >= limit) break;
      }
      if (node.branch) next.push(...childrenOf(schema, node));
    }
    level = next;
  }
  return results;
}
