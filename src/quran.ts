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

/** Tilawa needs a few words to find its place, so a scrap of a line is practised with its neighbour. */
const FEWEST_WORDS = 4;

/** The parts a lesson is learned in: its mushaf lines, with short scraps joined on. */
export function partsOf(range: Range): Range[] {
  const parts: Range[] = [];
  for (const { from, to } of linesIn(range)) {
    const previous = parts.at(-1);
    const short = (r: Range) => r.to - r.from + 1 < FEWEST_WORDS;
    if (previous && (short({ from, to }) || short(previous))) previous.to = to;
    else parts.push({ from, to });
  }
  return parts;
}

export function describe({ from, to }: Range): string {
  const a = words[from];
  const b = words[to];
  if (a.surah !== b.surah) return `${surahs[a.surah - 1].name} ${a.ayah} to ${surahs[b.surah - 1].name} ${b.ayah}`;
  return `${surahs[a.surah - 1].name} ${a.ayah}${b.ayah === a.ayah ? "" : ` to ${b.ayah}`}`;
}
