import { describe, expect, it } from "vitest";
import { childrenOf, fieldAt, indexesInPath, itemHint, listIndexes, MAX_LIST_ITEMS, searchFields, sectionNodes, type Schema, type SchemaField } from "./schema";

function f(name: string, type: string, extra: Partial<SchemaField> = {}): SchemaField {
  const jsonType: SchemaField["jsonType"] =
    type === "bool" ? "boolean" : type === "message" ? "object" : type === "double" || type === "float" || type === "int32" ? "number" : "string";
  return { name, number: 1, type, jsonType: extra.repeated ? "array" : jsonType, repeated: false, optional: false, ...extra };
}

const schema: Schema = {
  protoSource: "bundled",
  root: "t.Response",
  sections: { vehicle: "t.Vehicle", tick: "uint64" },
  messages: {
    "t.Vehicle": { fields: [f("speed", "double"), f("gear", "enum", { typeName: "t.Gear" }), f("doors", "message", { typeName: "t.Door", repeated: true }), f("tags", "string", { repeated: true }), f("crew", "message", { typeName: "t.Crew" })] },
    "t.Door": { fields: [f("open", "bool"), f("id", "uint64")] },
    "t.Crew": { fields: [f("seats", "int32"), f("captain", "message", { typeName: "t.Crew" })] },
  },
  enums: { "t.Gear": ["GEAR_UP", "GEAR_DOWN"] },
};

describe("the field tree", () => {
  it("starts with the sections", () => {
    expect(sectionNodes(schema).map((n) => [n.label, n.kind, n.branch])).toEqual([
      ["vehicle", "message", true],
      ["tick", "string", false],
    ]);
  });

  it("lists a message's fields, and a list's first item", () => {
    const vehicle = sectionNodes(schema)[0];
    const children = childrenOf(schema, vehicle);
    expect(children.map((n) => [n.path, n.kind])).toEqual([
      ["speed", "number"],
      ["gear", "enum"],
      ["doors", "list"],
      ["tags", "list"],
      ["crew", "message"],
    ]);
    expect(children[1].enumValues).toEqual(["GEAR_UP", "GEAR_DOWN"]);
    const [door] = childrenOf(schema, children[2]);
    expect([door.label, door.path, door.kind]).toEqual(["[0]", "doors.0", "message"]);
    expect(childrenOf(schema, door).map((n) => [n.path, n.kind])).toEqual([
      ["doors.0.open", "boolean"],
      ["doors.0.id", "number"],
    ]);
    expect(childrenOf(schema, children[3]).map((n) => [n.path, n.kind])).toEqual([["tags.0", "string"]]);
  });
});

describe("fieldAt", () => {
  it("follows paths through messages and list items", () => {
    expect(fieldAt(schema, "vehicle", "speed")?.kind).toBe("number");
    expect(fieldAt(schema, "vehicle", "gear")?.enumValues).toEqual(["GEAR_UP", "GEAR_DOWN"]);
    expect(fieldAt(schema, "vehicle", "doors")?.kind).toBe("list");
    expect(fieldAt(schema, "vehicle", "doors.2.open")?.kind).toBe("boolean");
    expect(fieldAt(schema, "vehicle", "crew.captain.captain.seats")?.kind).toBe("number");
    expect(fieldAt(schema, "vehicle", "")?.kind).toBe("message");
  });

  it("is undefined for paths the schema doesn't have", () => {
    expect(fieldAt(schema, "vehicle", "nope")).toBeUndefined();
    expect(fieldAt(schema, "vehicle", "speed.more")).toBeUndefined();
    expect(fieldAt(schema, "vehicle", "doors.x")).toBeUndefined();
    expect(fieldAt(schema, "nope", "speed")).toBeUndefined();
  });
});

describe("searchFields", () => {
  it("finds bindable fields by every word, shallow ones first", () => {
    expect(searchFields(schema, "open").map((n) => n.path)).toEqual(["doors.0.open"]);
    expect(searchFields(schema, "vehicle seats", { maxDepth: 3 }).map((n) => n.path)).toEqual(["crew.seats", "crew.captain.seats"]);
    expect(searchFields(schema, " ")).toEqual([]);
  });

  it("stops at the limits", () => {
    expect(searchFields(schema, "seats", { limit: 1 })).toHaveLength(1);
    expect(searchFields(schema, "seats", { maxNodes: 3 })).toEqual([]);
  });
});

describe("list items", () => {
  it("shows the items asked for, sorted and once each", () => {
    const vehicle = sectionNodes(schema)[0];
    const doors = childrenOf(schema, vehicle)[2];
    expect(childrenOf(schema, doors, [3, 0, 3]).map((n) => [n.label, n.path])).toEqual([
      ["[0]", "doors.0"],
      ["[3]", "doors.3"],
    ]);
    expect(fieldAt(schema, "vehicle", "doors.3.open")?.kind).toBe("boolean");
  });

  it("types the items of scalar lists by their proto type (their jsonType is 'array')", () => {
    const shields: Schema = {
      ...schema,
      sections: { s: "t.Shields" },
      messages: { "t.Shields": { fields: [f("faces", "float", { repeated: true }), f("flags", "bool", { repeated: true }), f("ids", "uint64", { repeated: true })] } },
    };
    expect(fieldAt(shields, "s", "faces.0")?.kind).toBe("number");
    expect(fieldAt(shields, "s", "flags.1")?.kind).toBe("boolean");
    expect(fieldAt(shields, "s", "ids.0")?.kind).toBe("number");
    const faces = childrenOf(shields, sectionNodes(shields)[0])[0];
    expect(childrenOf(shields, faces, [0, 1]).map((n) => n.kind)).toEqual(["number", "number"]);
  });

  it("lists a live list's items, at least the first, plus the extra ones", () => {
    expect(listIndexes(undefined)).toEqual([0]);
    expect(listIndexes([])).toEqual([0]);
    expect(listIndexes(["a", "b", "c"])).toEqual([0, 1, 2]);
    expect(listIndexes(["a"], [5, 0, -1, 1.5])).toEqual([0, 5]);
    expect(listIndexes(new Array(200).fill(0))).toHaveLength(MAX_LIST_ITEMS);
  });

  it("finds the indexes in a path", () => {
    expect([...indexesInPath("doors.2.seats.1.open")]).toEqual([
      ["doors", 2],
      ["doors.2.seats", 1],
    ]);
    expect(indexesInPath("speed").size).toBe(0);
  });

  it("names an item by its name, label or id", () => {
    expect(itemHint({ name: "Laser S3", id: 4 })).toBe("Laser S3");
    expect(itemHint({ id: 4 })).toBe("4");
    expect(itemHint({ open: true })).toBeUndefined();
    expect(itemHint(3)).toBeUndefined();
  });
});
