import type { CheckerEvent, EngineEvent } from "@tilawa/core";

/**
 * "missed": the reader carried on without putting it right.
 * "corrected": they went back or tried again and got it right.
 * "unclear": Tilawa suspected something but couldn't hear well enough to decide.
 */
export interface Mistake {
  outcome: "missed" | "corrected" | "unclear";
  errorClass: string;
  location: { surah: number; ayah: number; word: number };
}

const CERTAINTY = { missed: 2, corrected: 1, unclear: 0 };

/** A new suspicion this soon after another one ends means Tilawa changed its mind about the same slip. */
const SAME_SLIP_MS = 500;

/**
 * Tilawa's own mistakes() leaves out anything the reader puts right, so a slip followed by a second try looks clean.
 * This keeps those, as "corrected". Tilawa also ends a suspicion as "resolved" when it swaps it for a better
 * explanation; those are dropped, because the replacement is reported in their place.
 */
export function findMistakes(events: EngineEvent[]): Mistake[] {
  const checks = events.filter((e): e is CheckerEvent => e.type === "checker");
  const final = new Map<string, { event: CheckerEvent; at: number }>();
  const firstSeen = new Map<string, number>();
  checks.forEach((event, at) => {
    if (!firstSeen.has(event.id)) firstSeen.set(event.id, at);
    final.set(event.id, { event, at });
  });

  const replaced = (id: string, end: CheckerEvent, at: number) =>
    [...firstSeen].some(
      ([other, seen]) => other !== id && seen > at && checks[seen].timeMs - end.timeMs < SAME_SLIP_MS,
    );

  const mistakes: Mistake[] = [];
  for (const [id, { event, at }] of final) {
    const { errorClass, location } = event;
    if (event.state === "confirmed") mistakes.push({ outcome: "missed", errorClass, location });
    else if (event.state === "uncertain") mistakes.push({ outcome: "unclear", errorClass, location });
    else if (event.state === "resolved" && !replaced(id, event, at))
      mistakes.push({ outcome: "corrected", errorClass, location });
  }
  // One slip can be reported at two neighbouring words. Keep the most certain one.
  return mistakes.filter(
    (m) =>
      !mistakes.some(
        ({ outcome, location: l }) =>
          CERTAINTY[outcome] > CERTAINTY[m.outcome] &&
          l.surah === m.location.surah &&
          l.ayah === m.location.ayah &&
          Math.abs(l.word - m.location.word) <= 1,
      ),
  );
}

/** Word indexes the reader went back to, whether or not Tilawa heard a mistake there. */
export function findRepeats(events: EngineEvent[], indexOf: (word: Mistake["location"]) => number | undefined): number[] {
  const repeats: number[] = [];
  let last = -1;
  for (const e of events) {
    if (e.type !== "position" || e.state !== "locked" || !e.observed[0]) continue;
    const index = indexOf(e.observed[0].word);
    if (index === undefined) continue;
    if (index < last) repeats.push(index);
    last = index;
  }
  return repeats;
}
