
import { LIST_WORDS } from "../layout/values";

// The GET /schema body (server/src/HorizonMFD.Core/Protos/SchemaBuilder.cs) and the field tree the
// editor's field picker is built from. Paths are the ones bindings use (values.ts, getPath): proto
// field names joined with dots, list items by index or as `first` and `last`, and a list's `length`.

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

/** Proto types that are numbers (64-bit ones arrive as strings in the JSON, but compare as numbers). */
const NUMERIC = new Set(["double", "float", "int32", "int64", "uint32", "uint64", "sint32", "sint64", "fixed32", "fixed64", "sfixed32", "sfixed64"]);

export function kindOf(field: SchemaField): ValueKind {
  if (field.map) return "map";
  if (field.repeated) return "list";
  return elementKind(field);
}

/**
 * The kind of one value of the field (for a list: one item). From the proto type, not `jsonType`:
 * a repeated field's `jsonType` is "array", which says nothing about its items.
 */
function elementKind(field: SchemaField): ValueKind {
  if (field.type === "message" || field.type === "group") return "message";
  if (field.type === "enum") return "enum";
  if (field.type === "bool") return "boolean";
  if (NUMERIC.has(field.type)) return "number";
  return "string";
}

/** A node of the field tree: a section, a field, or an item or the length of a list. */
export interface FieldNode {
  /** Shown in the tree: the field name, or "[2]" (or "first item") for a list's item. */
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
  /** An item of a list. */
  item?: boolean;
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
    ...(element ? { item: true } : {}),
  };
}

type ListWord = (typeof LIST_WORDS)[number];

const isListWord = (segment: string): segment is ListWord => (LIST_WORDS as readonly string[]).includes(segment);

const WORD_LABELS: Record<ListWord, string> = { first: "first item", last: "last item", length: "length" };

/**
 * The children of a node: a message's fields, or a list's `words` (its first and last item and its
 * length) and `items` (indexes, else just the first). Maps are leaves: their keys aren't known ahead.
 */
export function childrenOf(schema: Schema, node: FieldNode, items: readonly number[] = [0], words: readonly ListWord[] = LIST_WORDS): FieldNode[] {
  if (node.kind === "message" && node.typeName) {
    const message = schema.messages[node.typeName];
    return (message?.fields ?? []).map((f) => nodeFor(schema, node.section, join(node.path, f.name), f.name, f));
  }
  if (node.kind === "list") {
    const field = fieldAt(schema, node.section, node.path)?.field;
    if (!field) return [];
    const indexes = [...new Set(items)].filter((i) => Number.isInteger(i) && i >= 0).sort((a, b) => a - b);
    const named = words.map((word): FieldNode => {
      const path = join(node.path, word);
      if (word === "length") return { label: WORD_LABELS.length, section: node.section, path, kind: "number", branch: false };
      return nodeFor(schema, node.section, path, WORD_LABELS[word], field, true);
    });
    return [...named, ...indexes.map((i) => nodeFor(schema, node.section, join(node.path, String(i)), `[${i}]`, field, true))];
  }
  return [];
}

/** At most this many of a live list's items are shown in the tree (more can be added by hand). */
export const MAX_LIST_ITEMS = 64;

/**
 * The items a list shows in the field tree: those it has now (the first MAX_LIST_ITEMS), at least
 * the first, and `extra` (the chosen field's, or added by hand), sorted.
 */
export function listIndexes(live: unknown, extra: Iterable<number> = []): number[] {
  const count = Array.isArray(live) ? Math.min(live.length, MAX_LIST_ITEMS) : 0;
  const all = new Set<number>(Array.from({ length: Math.max(1, count) }, (_, i) => i));
  for (const i of extra) if (Number.isInteger(i) && i >= 0) all.add(i);
  return [...all].sort((a, b) => a - b);
}

/** The list indexes in a path, by list: `doors.2.seats.1.x` → doors: [2], doors.2.seats: [1]. */
export function indexesInPath(path: string): Map<string, number> {
  const found = new Map<string, number>();
  const segments = path.split(".");
  for (let i = 1; i < segments.length; i++) {
    if (/^\d+$/.test(segments[i])) found.set(segments.slice(0, i).join("."), Number(segments[i]));
  }
  return found;
}

/** A short name for a list item that is a message: its `name`, `label` or `id` (live), to tell items apart. */
export function itemHint(item: unknown): string | undefined {
  if (!item || typeof item !== "object") return undefined;
  const record = item as Record<string, unknown>;
  for (const key of ["name", "label", "displayName", "id"]) {
    const value = record[key];
    if ((typeof value === "string" && value.trim()) || typeof value === "number") return String(value).trim();
  }
  return undefined;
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
    if (current?.kind === "list" && segment === "length") {
      current = { kind: "number" };
      typeName = undefined;
      continue;
    }
    if (current?.kind === "list" && (isListWord(segment) || /^\d+$/.test(segment))) {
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

/**
 * Bindable fields whose path contains every word of `query` (case-insensitive), breadth first.
 * A list counts with its first item and its length, not every way to name an item.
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
      if (node.branch) next.push(...childrenOf(schema, node, [0], ["length"]));
    }
    level = next;
  }
  return results;
}
