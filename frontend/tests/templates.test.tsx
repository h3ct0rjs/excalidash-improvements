import { describe, expect, it } from "vitest";
import type { Collection } from "../src/types";
import {
  findTemplatesCollection,
  templateTargetCollectionId,
} from "../src/utils/templates";

const collection = (
  id: string,
  name: string,
  patch: Partial<Collection> = {},
): Collection => ({ id, name, createdAt: 0, ...patch });

describe("templates collection", () => {
  it("is the user's own top-level collection called Templates", () => {
    expect(
      findTemplatesCollection([
        collection("a", "Work"),
        collection("b", "  templates "),
      ])?.id,
    ).toBe("b");
    expect(findTemplatesCollection([collection("a", "Work")])).toBeUndefined();
    expect(
      findTemplatesCollection([collection("a", "My Templates")]),
    ).toBeUndefined();
  });

  it("ignores nested, shared and trash collections", () => {
    expect(
      findTemplatesCollection([
        collection("nested", "Templates", { parentId: "a" }),
        collection("shared", "Templates", { isOwner: false }),
        collection("trash", "Templates"),
      ]),
    ).toBeUndefined();
  });

  it("prefers the oldest collection when the name is used twice", () => {
    expect(
      findTemplatesCollection([
        collection("new", "Templates", { createdAt: 20 }),
        collection("old", "TEMPLATES", { createdAt: 10 }),
      ])?.id,
    ).toBe("old");
  });

  it("puts a drawing made from a template in the collection on screen", () => {
    expect(templateTargetCollectionId("work", "tpl")).toBe("work");
    expect(templateTargetCollectionId(null, "tpl")).toBeNull();
    expect(templateTargetCollectionId(undefined, "tpl")).toBeNull();
  });

  it("never adds the new drawing to the templates themselves", () => {
    expect(templateTargetCollectionId("tpl", "tpl")).toBeNull();
  });
});
