/**
 * Moving people who sign in with a GitHub key to the GitHub CLI, slowly. Keys keep working.
 * The first time, a dialog asks them to switch, with "Remind me later" (it asks again the next day) and "Keep using
 * the key". After that, a gentler reminder about once a week, each one dismissed until the next. Settings always shows
 * the suggestion. When someone was last asked is kept in this browser (per GitHub account), never in a workspace.
 */
import { isConnector } from "@/github/connector";

export const DAY = 24 * 60 * 60 * 1000;
export const LATER = DAY;
export const WEEK = 7 * DAY;

export interface NudgeState {
  /** chose to keep the key: only the weekly reminder from now on */
  declined: boolean;
  /** when to show it next (ms since 1970) */
  next: number;
}

/** which dialog is due: the first, strong one, the weekly reminder, or none */
export type Nudge = "ask" | "remind" | null;

interface Store {
  getItem: (k: string) => string | null;
  setItem: (k: string, v: string) => void;
}

export const nudgeKey = (login: string): string =>
  `sprawniej:key-nudge:${login.toLowerCase()}`;

/** what is kept, or null when nothing (or nothing readable) is */
export function readNudge(raw: string | null): NudgeState | null {
  try {
    const v = JSON.parse(raw ?? "null") as Partial<NudgeState> | null;
    return v &&
      typeof v.declined === "boolean" &&
      typeof v.next === "number" &&
      Number.isFinite(v.next)
      ? { declined: v.declined, next: v.next }
      : null;
  } catch {
    return null;
  }
}

export function nudgeDue(state: NudgeState | null, now: number): Nudge {
  if (!state) return "ask";
  // never set more than a week ahead: further means the clock went back, so it is due rather than hidden for long
  if (now < state.next && state.next - now <= WEEK) return null;
  return state.declined ? "remind" : "ask";
}

/** whether this browser should be asked at all: signed in with a key, where the GitHub CLI can be used */
export function canNudge(
  token: string,
  blocked: "safari" | "phone" | null,
): boolean {
  return !!token && !isConnector(token) && blocked === null;
}

/** "Remind me later" on the first dialog */
export const remindLater = (now: number): NudgeState => ({
  declined: false,
  next: now + LATER,
});

/** "Keep using the key" on the first dialog, or closing a weekly reminder */
export const declined = (now: number): NudgeState => ({
  declined: true,
  next: now + WEEK,
});

export function loadNudge(
  login: string,
  store: Store = localStorage,
): NudgeState | null {
  try {
    return readNudge(store.getItem(nudgeKey(login)));
  } catch {
    return null;
  }
}

export function saveNudge(
  login: string,
  state: NudgeState,
  store: Store = localStorage,
): void {
  try {
    store.setItem(nudgeKey(login), JSON.stringify(state));
  } catch {
    // not kept: it asks again next time, which is fine
  }
}
