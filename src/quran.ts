/** The Quran text, mushaf lines and lessons (public/data/quran.json, built by scripts/build-data.mjs). */

export interface Word {
  surah: number;
  ayah: number;
  /** 1-based within the ayah, as Tilawa counts words. */
  word: number;
  text: string;
  endsAyah: boolean;
}

/** Inclusive indexes into `words`. */
export interface Range {
  from: number;
  to: number;
}

interface Data {
  surahs: { name: string; arabic: string; ayahs: string[] }[];
  lines: [page: number, firstWord: number][];
  lessons: number[];
}

export let surahs: Data["surahs"] = [];
export let words: Word[] = [];
export let lessonCount = 0;
let lines: Data["lines"] = [];
let lessons: number[] = [];
let indexes = new Map<string, number>();

const key = (w: { surah: number; ayah: number; word: number }) => `${w.surah}:${w.ayah}:${w.word}`;

export async function loadQuran(): Promise<void> {
  const res = await fetch(new URL("data/quran.json", document.baseURI));
  if (!res.ok) throw new Error(`Couldn't load the Quran text (${res.status})`);
  const data = (await res.json()) as Data;
  surahs = data.surahs;
  lines = data.lines;
  lessons = data.lessons;
  lessonCount = lessons.length;
  words = surahs.flatMap(({ ayahs }, s) =>
    ayahs.flatMap((text, a) =>
      text.split(" ").map((t, w, all) => ({ surah: s + 1, ayah: a + 1, word: w + 1, text: t, endsAyah: w === all.length - 1 })),
    ),
  );
  indexes = new Map(words.map((w, i) => [key(w), i]));
}

export const indexOf = (w: { surah: number; ayah: number; word: number }): number | undefined => indexes.get(key(w));

export const lessonRange = (lesson: number): Range => ({
  from: lessons[lesson],
  to: (lessons[lesson + 1] ?? words.length) - 1,
});

export function ayahRange(surah: number, fromAyah: number, toAyah: number): Range {
  const from = indexOf({ surah, ayah: fromAyah, word: 1 });
  const lastWord = surahs[surah - 1].ayahs[toAyah - 1].split(" ").length;
  return { from: from!, to: indexOf({ surah, ayah: toAyah, word: lastWord })! };
}

/** The index of the last mushaf line starting at or before a word. */
function lineAt(word: number): number {
  let low = 0;
  let high = lines.length - 1;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (lines[mid][1] <= word) low = mid;
    else high = mid - 1;
  }
  return low;
}

export const pageOf = (word: number) => lines[lineAt(word)][0];

export interface Line extends Range {
  /** False when the range starts or stops partway through the printed line. */
  whole: boolean;
}

/** The mushaf lines a range covers, cut to the range. */
export function linesIn(range: Range): Line[] {
  const result: Line[] = [];
  for (let l = lineAt(range.from); l < lines.length && lines[l][1] <= range.to; l++) {
    const start = lines[l][1];
    const end = (lines[l + 1]?.[1] ?? words.length) - 1;
    const line = { from: Math.max(start, range.from), to: Math.min(end, range.to) };
    result.push({ ...line, whole: line.from === start && line.to === end });
  }
  return result;
}

/** Tilawa needs a few words to find its place, so shorter scraps join a neighbour. */
const FEWEST_WORDS = 4;
/** Parts are about a line, but run on by up to one more to finish an ayah. */
const LINES_PER_PART = 1;
const LONGEST_PART = LINES_PER_PART + 1;

/** Where a word ends, counted in mushaf lines from the start of the Quran. */
export function linesTo(word: number): number {
  const line = lineAt(word);
  const start = lines[line][1];
  const next = lines[line + 1]?.[1] ?? words.length;
  return line + (word - start + 1) / (next - start);
}

/** The parts a lesson is learned in. Each ends with an ayah, or with a printed line when the ayah's end is too far off. */
export function partsOf(range: Range): Range[] {
  const parts: Range[] = [];
  let from = range.from;
  while (from <= range.to) {
    const start = from === 0 ? 0 : linesTo(from - 1);
    let to = range.to;
    let best = Infinity;
    for (let i = from + FEWEST_WORDS - 1; i <= range.to; i++) {
      const length = linesTo(i) - start;
      if (length > LONGEST_PART) break;
      const endsLine = Number.isInteger(linesTo(i));
      if (!words[i].endsAyah && !endsLine) continue;
      // Any ayah end in reach beats a line end.
      const miss = Math.abs(length - LINES_PER_PART) + (words[i].endsAyah ? 0 : LONGEST_PART);
      if (miss < best) [best, to] = [miss, i];
    }
    if (range.to - to < FEWEST_WORDS) to = range.to;
    parts.push({ from, to });
    from = to + 1;
  }
  return parts;
}

export function describe({ from, to }: Range): string {
  const a = words[from];
  const b = words[to];
  if (a.surah !== b.surah) return `${surahs[a.surah - 1].name} ${a.ayah} to ${surahs[b.surah - 1].name} ${b.ayah}`;
  return `${surahs[a.surah - 1].name} ${a.ayah}${b.ayah === a.ayah ? "" : ` to ${b.ayah}`}`;
}
