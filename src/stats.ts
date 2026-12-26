/** What the progress screen shows, worked out from the dates lessons were finished on. */
import { today, type Progress } from "./progress";
import { lessonCount, lessonRange, linesTo, pageOf, words } from "./quran";

const DAY_MS = 86_400_000;
/** The pace is measured over this many days, and needs a week of them to mean anything. */
const PACE_DAYS = 30;
const FEWEST_PACE_DAYS = 7;

export const addDays = (date: string, days: number) => new Date(Date.parse(date) + days * DAY_MS).toISOString().slice(0, 10);
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);

/** Days in a row with a lesson finished. Today only counts once it's done, but doesn't break the streak before that. */
export function streak(completed: string[]): number {
  const days = new Set(completed);
  let day = days.has(today()) ? today() : addDays(today(), -1);
  let count = 0;
  for (; days.has(day); day = addDays(day, -1)) count++;
  return count;
}

export interface Totals {
  lines: number;
  pages: number;
  surahs: number;
  /** Of the way from the first lesson to the end of the Quran, 0 to 1. */
  share: number;
}

export function totals({ completed }: Progress): Totals {
  if (!completed.length) return { lines: 0, pages: 0, surahs: 0, share: 0 };
  const first = lessonRange(0).from;
  const last = lessonRange(completed.length - 1).to;
  const before = linesTo(first - 1);
  const next = words[last + 1];
  return {
    lines: Math.round(linesTo(last) - before),
    pages: (next ? pageOf(last + 1) : pageOf(last) + 1) - pageOf(first),
    surahs: (next ? next.surah : words[last].surah + 1) - words[first].surah,
    share: (linesTo(last) - before) / (linesTo(words.length - 1) - before),
  };
}

/** When the last lesson would be finished, at the recent pace or one a day while there's too little to go on. */
export function finish({ completed }: Progress): { date: string; pace: number; measured: boolean } | null {
  const left = lessonCount - completed.length;
  if (!left) return null;
  const until = completed.at(-1) === today() ? today() : addDays(today(), -1);
  const days = completed.length ? Math.min(PACE_DAYS, daysBetween(completed[0], until) + 1) : 0;
  const recent = completed.filter((date) => daysBetween(date, until) < days).length;
  const measured = days >= FEWEST_PACE_DAYS && recent > 0;
  const pace = measured ? recent / days : 1;
  return { date: addDays(until, Math.ceil(left / pace)), pace, measured };
}
