import { describe, expect, it } from "vitest";
import { childrenOf, fieldAt, searchFields, sectionNodes, suggestType, typesFor, type Schema, type SchemaField } from "./schema";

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

describe("suggestions", () => {
  it("suggests a lamp for booleans and offers bars and gauges for numbers only", () => {
    expect(suggestType("boolean")).toBe("indicator");
    expect(suggestType("enum")).toBe("readout");
    expect(typesFor("number")).toContain("gauge");
    expect(typesFor("enum")).not.toContain("bar");
  });
});
