/** Progress, kept in this browser's storage. */
import { lessonCount } from "./quran";

export const PASSES_NEEDED = 3;
const KEY = "progress";
const TRIES_KEPT = 30;

export interface Try {
  at: string;
  passage: string;
  mode: string;
  result: string;
  mistakes: string[];
  seconds: number;
  log: string[];
  /** The reciter said the app was wrong. */
  disputed?: true;
}

export interface Progress {
  version: 1;
  /** The local date each finished lesson was completed on, in order. */
  completed: string[];
  /** Steps done and clean passes in a row, for the lesson being learned. */
  step: number;
  passes: number;
  /** The local date the reciter chose to carry on past the day's lesson. It only matters that day. */
  extra?: string;
  /** When each finished lesson, by index, was last revised, and whether that went without a mistake. */
  revised: Record<number, { on: string; clean: boolean }>;
  /** Recent recitations, to check Tilawa's judgement with. */
  tries: Try[];
}

const empty = (): Progress => ({ version: 1, completed: [], step: 0, passes: 0, revised: {}, tries: [] });

export function today(): string {
  const d = new Date();
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
}

const whole = (n: unknown, max: number): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= max;

export function parse(text: string): Progress {
  const p = JSON.parse(text) as Partial<Progress> | null;
  const isDate = (d: unknown) => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d);
  const valid =
    p?.version === 1 &&
    Array.isArray(p.completed) &&
    p.completed.length <= lessonCount &&
    p.completed.every(isDate) &&
    Object.values(p.revised ?? {}).every((r) => isDate(r?.on) && typeof r.clean === "boolean") &&
    whole(p.step, 1000) &&
    whole(p.passes, PASSES_NEEDED);
  if (!valid) throw new Error("This isn't a backup from this app.");
  return { ...empty(), ...p, revised: p.revised ?? {}, tries: Array.isArray(p.tries) ? p.tries : [] };
}

export function load(): Progress {
  const saved = localStorage.getItem(KEY);
  if (!saved) return empty();
  try {
    return parse(saved);
  } catch {
    localStorage.setItem(`${KEY}-unreadable`, saved); // never throw away someone's progress
    return empty();
  }
}

export const save = (p: Progress) => localStorage.setItem(KEY, JSON.stringify(p));

export const withTry = (p: Progress, t: Try): Progress => ({ ...p, tries: [...p.tries, t].slice(-TRIES_KEPT) });

/** Today's lesson: the next one, or the one just finished if it was finished today and they aren't carrying on. */
export function todaysLesson(p: Progress): { lesson: number; done: boolean } {
  const done = p.completed.at(-1) === today() && p.extra !== today();
  return { lesson: done ? p.completed.length - 1 : p.completed.length, done };
}

/** After a test pass. Three clean ones in a row finish the lesson, including an extra one. */
export function afterPass(p: Progress, clean: boolean): Progress {
  const passes = clean ? p.passes + 1 : 0;
  if (passes < PASSES_NEEDED) return { ...p, passes };
  return { ...p, completed: [...p.completed, today()], step: 0, passes: 0, extra: undefined };
}

export const carryOn = (p: Progress): Progress => ({ ...p, extra: today() });
