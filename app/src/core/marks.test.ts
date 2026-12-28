import { describe, expect, it } from "vitest";
import { NO_MARKS, NOTE_MAX, readMarks, withLock, withNotes } from "./marks";

describe("marks for an AI", () => {
  it("keeps notes and locks, and drops what can't be read", () => {
    const kept = { notes: { R: [{ x: 10, y: 20, text: "shorter leg" }] }, locked: ["a"] };
    expect(readMarks(JSON.parse(JSON.stringify(kept)))).toEqual(kept);
    expect(readMarks({ notes: { R: [{ x: "1", y: 2, text: "a" }, { x: 1, y: 2, text: "  " }], "not a letter": [{ x: 1, y: 2, text: "b" }] }, locked: ["a", "a", 5, ""] })).toEqual({ notes: {}, locked: ["a"] });
    for (const odd of [undefined, null, "x", [], { notes: [], locked: {} }]) expect(readMarks(odd)).toEqual(NO_MARKS);
  });

  it("makes a note one line of at most so many characters", () => {
    expect(withNotes(NO_MARKS, "R", [{ x: 1.4, y: 2, text: ` a\n b${"x".repeat(NOTE_MAX)}` }]).notes.R![0]).toEqual({ x: 1, y: 2, text: `a b${"x".repeat(NOTE_MAX - 3)}` });
  });

  it("takes a letter's last note and lock away", () => {
    const one = withLock(withNotes(NO_MARKS, "R", [{ x: 1, y: 2, text: "a" }]), "R", true);
    expect(one.locked).toEqual(["R"]);
    expect(withLock(withNotes(one, "R", []), "R", false)).toEqual(NO_MARKS);
  });
});
