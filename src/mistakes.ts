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
  /** For a harakah, what was heard and what it should have been. */
  detail?: string;
}

type TextOf = (word: Mistake["location"]) => string;

const VOWELS: Record<string, string> = {
  a: "fatha", i: "kasra", u: "damma", ā: "long a", ī: "long i", ū: "long u",
};

/** Tilawa gives the word's sounds as expected and as heard. Names the one vowel that differs. */
function vowelDetail({ expected = "", observed = "" }: CheckerEvent): string | undefined {
  const want = [...expected];
  const got = [...observed];
  if (want.length !== got.length) return;
  const changed = want.flatMap((w, i) => (w === got[i] ? [] : [i]));
  if (changed.length !== 1) return;
  const [shouldBe, heard] = [VOWELS[want[changed[0]]], VOWELS[got[changed[0]]]];
  return shouldBe && heard ? `${heard} instead of ${shouldBe}` : undefined;
}

/** Tajweed is for practice: it's shown, but never counts as a mistake. */
export const TAJWEED = ["madd_natural", "vowel_length", "ghunna", "qalqalah", "tafkheem"] as const;

/** What Tilawa checks beyond the words themselves. All of it is off unless asked for. */
export const PRONUNCIATION = [
  "short_vowel", "long_vowel", "missing_shadda",
  "consonant_h_ha", "consonant_ain_hamza", "consonant_sad_sin", "consonant_dad_dal", "consonant_ta_ta",
  "consonant_qaf_kaf", "consonant_dhal_zay", "consonant_tha_sin", "consonant_zha_dhal", "consonant_kha_ha",
  "consonant_shin_sin", "consonant_other",
  ...TAJWEED,
] as const;

const isTajweed = ({ errorClass }: CheckerEvent) => (TAJWEED as readonly string[]).includes(errorClass);
const isPronunciation = (errorClass: string) => (PRONUNCIATION as readonly string[]).includes(errorClass);

/**
 * False alarms found by playing Al-Baqarah 1-16 from six reciters, all correct. None of the letters, vowels or
 * shaddas we planted on purpose looked like these.
 */
function isFalseAlarm({ errorClass, state, expected = "", observed = "" }: CheckerEvent): boolean {
  // Only the start of the word had been said (إِنَّ of إِنَّهُمْ), and the rest followed.
  if (state === "resolved") return !!observed && observed !== expected && expected.startsWith(observed);
  // For these, Tilawa gives the stretch it listened to. If the word isn't in there, it judged the wrong place.
  if (errorClass === "missing_shadda" || errorClass === "madd_natural")
    return state !== "confirmed" || !observed.includes(expected);
  // Otherwise it gives the word as heard. Longer than the word means the next one was mixed in.
  return isPronunciation(errorClass) && observed.length > expected.length;
}

/**
 * A shadda that only comes from joining this word to the one before (idgham). It's tajweed, and pausing between the
 * words rightly drops it, so it's a note. A word with a shadda of its own still counts.
 */
const isJoiningShadda = ({ errorClass, location }: CheckerEvent, textOf: TextOf) =>
  errorClass === "missing_shadda" && /^.[\u064b-\u0650\u0652]*\u0651?[^\u0651]*$/u.test(textOf(location));

const CERTAINTY = { missed: 2, corrected: 1, unclear: 0 };

/** A new suspicion this soon after another one ends means Tilawa changed its mind about the same slip. */
const SAME_SLIP_MS = 500;

/**
 * Tilawa's own mistakes() leaves out anything the reader puts right, so a slip followed by a second try looks clean.
 * This keeps those, as "corrected". Tilawa also ends a suspicion as "resolved" when it swaps it for a better
 * explanation; those are dropped, because the replacement is reported in their place.
 */
export function findMistakes(events: EngineEvent[], textOf: TextOf): Mistake[] {
  const checks = events.filter(
    (e): e is CheckerEvent => e.type === "checker" && !isTajweed(e) && !isJoiningShadda(e, textOf),
  );
  const final = new Map<string, { event: CheckerEvent; at: number }>();
  const firstSeen = new Map<string, number>();
  checks.forEach((event, at) => {
    if (!firstSeen.has(event.id)) firstSeen.set(event.id, at);
    final.set(event.id, { event, at });
  });

  const replaced = (id: string, end: CheckerEvent, at: number) =>
    [...firstSeen].some(
      ([other, seen]) =>
        other !== id && seen > at && !isPronunciation(checks[seen].errorClass) && checks[seen].timeMs - end.timeMs < SAME_SLIP_MS,
    );

  const mistakes: Mistake[] = [];
  for (const [id, { event, at }] of final) {
    if (isFalseAlarm(event)) continue;
    const { errorClass, location } = event;
    const detail = vowelDetail(event);
    const mistake = { errorClass, location, ...(detail && { detail }) };
    if (event.state === "confirmed") mistakes.push({ outcome: "missed", ...mistake });
    else if (event.state === "uncertain") mistakes.push({ outcome: "unclear", ...mistake });
    else if (event.state === "resolved" && !replaced(id, event, at))
      mistakes.push({ outcome: "corrected", ...mistake });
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

/** Tajweed notes Tilawa is sure of. */
export const findTajweed = (events: EngineEvent[], textOf: TextOf) =>
  events
    .filter((e): e is CheckerEvent => e.type === "checker" && e.state === "confirmed" && !isFalseAlarm(e))
    .filter((e) => isTajweed(e) || isJoiningShadda(e, textOf))
    .map(({ errorClass, location }) => ({ errorClass, location }));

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
