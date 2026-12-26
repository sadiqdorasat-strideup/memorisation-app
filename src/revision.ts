/** The daily warm-up: which finished lessons to recite again today. */
import { today, type Progress } from "./progress";
import { lessonRange, words, type Range } from "./quran";

/** The newest lessons are recited every day. */
const RECENT = 7;
/** After that each comes back about once a month, or sooner if the last time had a mistake. */
const EVERY_DAYS = 30;
const WEAK_DAYS = 7;
/** On top of an even monthly share, so missed days are caught up gradually instead of piling up. */
const CATCH_UP = 2;

const daysSince = (date: string) => Math.round((Date.parse(today()) - Date.parse(date)) / 86_400_000);

/** Lessons still to revise today, by index: recent ones in order, then older ones, most overdue first. */
export function dueToday(p: Progress): number[] {
  const last = (lesson: number) => p.revised[lesson] ?? { on: p.completed[lesson], clean: true };
  const toDo = (lesson: number) => last(lesson).on !== today();
  const learned = p.completed.flatMap((date, lesson) => (date === today() ? [] : [lesson])); // today's were just tested
  const recent = learned.slice(-RECENT);
  const older = learned.slice(0, -RECENT);

  const overdue = (lesson: number) => daysSince(last(lesson).on) - (last(lesson).clean ? EVERY_DAYS : WEAK_DAYS);
  const share = Math.ceil(older.length / EVERY_DAYS) + CATCH_UP;
  const left = share - older.filter((lesson) => !toDo(lesson)).length;
  const due = older
    .filter((lesson) => toDo(lesson) && overdue(lesson) >= 0)
    .sort((a, b) => overdue(b) - overdue(a))
    .slice(0, Math.max(0, left));
  return [...recent.filter(toDo), ...due];
}

export const revisedToday = (p: Progress) => Object.values(p.revised).filter(({ on }) => on === today()).length;

/** The first try of the day decides if a lesson is weak. Later ones that day are practice. */
export function afterRevision(p: Progress, lesson: number, clean: boolean): Progress {
  if (p.revised[lesson]?.on === today()) return p;
  return { ...p, revised: { ...p.revised, [lesson]: { on: today(), clean } } };
}

/** A lesson that starts partway through a split ayah is revised from the start of that ayah, so the pieces join up. */
export function revisionRange(lesson: number): Range {
  const { from, to } = lessonRange(lesson);
  return { from: from - (words[from].word - 1), to };
}
