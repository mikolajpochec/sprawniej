import { describe, expect, test } from "bun:test";
import {
  canNudge,
  DAY,
  declined,
  loadNudge,
  nudgeDue,
  nudgeKey,
  readNudge,
  remindLater,
  saveNudge,
  WEEK,
} from "@/features/onboarding/keyNudge";

function memory() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    m,
  };
}

const NOW = Date.UTC(2026, 11, 17, 12);

describe("who is asked to switch to the GitHub CLI", () => {
  test("someone signed in with a key", () =>
    expect(canNudge("ghp_abc", null)).toBe(true));
  test("not someone signed in through the GitHub CLI", () =>
    expect(canNudge("connector:47615:secret", null)).toBe(false));
  test("not someone signed out", () => expect(canNudge("", null)).toBe(false));
  test("not on a phone or in Safari, where there is nothing to switch to", () => {
    expect(canNudge("ghp_abc", "phone")).toBe(false);
    expect(canNudge("ghp_abc", "safari")).toBe(false);
  });
});

describe("when the dialog shows", () => {
  test("never asked: the first, strong dialog", () =>
    expect(nudgeDue(null, NOW)).toBe("ask"));

  test("“Remind me later”: the strong dialog again the next day, not before", () => {
    const s = remindLater(NOW);
    expect(nudgeDue(s, NOW + DAY - 1)).toBeNull();
    expect(nudgeDue(s, NOW + DAY)).toBe("ask");
  });

  test("“Keep using the key”: a gentler reminder a week later, not before", () => {
    const s = declined(NOW);
    expect(nudgeDue(s, NOW + DAY)).toBeNull();
    expect(nudgeDue(s, NOW + WEEK - 1)).toBeNull();
    expect(nudgeDue(s, NOW + WEEK)).toBe("remind");
  });

  test("closing a reminder puts the next one a week after that", () => {
    const later = NOW + WEEK + 3 * DAY;
    const s = declined(later);
    expect(nudgeDue(s, later + WEEK - 1)).toBeNull();
    expect(nudgeDue(s, later + WEEK)).toBe("remind");
  });

  test("a computer clock set far back doesn’t hide it for longer than a week", () => {
    const s = declined(NOW);
    // the clock now says a month earlier: the reminder may come at once, never a month and a week late
    expect(nudgeDue(s, NOW - 30 * DAY)).toBe("remind");
    expect(nudgeDue(remindLater(NOW), NOW - 30 * DAY)).toBe("ask");
  });
});

describe("what is kept in this browser", () => {
  test("a saved choice reads back as it was", () => {
    const s = memory();
    saveNudge("ana", declined(NOW), s);
    expect(loadNudge("ana", s)).toEqual(declined(NOW));
  });

  test("per GitHub account, whatever the case of the name", () => {
    const s = memory();
    saveNudge("Ana", declined(NOW), s);
    expect(loadNudge("ana", s)).toEqual(declined(NOW));
    expect(loadNudge("ben", s)).toBeNull();
    expect(nudgeKey("Ana")).toBe(nudgeKey("ana"));
  });

  test("only in this browser’s storage, under Sprawniej’s own name", () => {
    expect(nudgeKey("ana")).toMatch(/^sprawniej:/);
  });

  test("nothing kept, or something broken, means never asked", () => {
    expect(readNudge(null)).toBeNull();
    expect(readNudge("not json")).toBeNull();
    expect(readNudge('{"declined":"yes","next":1}')).toBeNull();
    expect(readNudge('{"declined":true}')).toBeNull();
    expect(readNudge("null")).toBeNull();
  });

  test("a storage that refuses (private mode, full) doesn’t break anything", () => {
    const broken = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("full");
      },
    };
    expect(loadNudge("ana", broken)).toBeNull();
    expect(() => saveNudge("ana", declined(NOW), broken)).not.toThrow();
  });
});
