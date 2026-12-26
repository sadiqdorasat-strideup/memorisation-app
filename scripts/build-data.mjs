// Builds public/data/ from three sources. Only needed when a source or the lesson rules change; the output is committed.
//
//   node scripts/build-data.mjs <quran.json> <quran-qcf4 folder> <Husary_Muallim_128kbps.json>
//
// quran.json                    Tanzil Uthmani text, from github.com/yazinsai/tilawa (web/frontend/public)
// quran-qcf4                    which words are on which mushaf line, from the npm package of that name
// Husary_Muallim_128kbps.json   when each word starts and ends, from github.com/cpfair/quran-align
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [textFile, layoutDir, timingFile] = process.argv.slice(2);
const read = (file) => JSON.parse(readFileSync(file, "utf8"));

const LINES_PER_LESSON = 5;
const LONGEST_LESSON = 6; // lines: one more than usual, to finish an ayah
/** Lessons start here: Al-Fatihah is already known. */
const FIRST_SURAH = 2;

// --- Words. Pause, hizb and sajda signs stand alone in the text, but they aren't words: join them to one.
const SIGN = /^[\u06d6-\u06dc\u06de\u06e9]+$/;
const HIZB = "\u06de";
const CAN_PAUSE = /[\u06d6\u06d7\u06d8\u06da]/;
// Tanzil joins these two words here; the printed mushaf and Tilawa count them as two.
const JOINED = "بَعْدَمَا";
const SPLIT_AT = new Set(["2:181", "8:6", "13:37"]);

const surahs = [];
const words = []; // { surah, ayah, word, text }
for (const { surah, ayah, text_uthmani, surah_name, surah_name_en } of read(textFile)) {
  surahs[surah - 1] ??= { name: surah_name_en, arabic: surah_name, ayahs: [] };
  let parts = text_uthmani.replace(/\ufeff/g, "").trim().split(/\s+/);
  if (ayah === 1 && surah !== 1 && surah !== 9) parts = parts.slice(4); // the basmala is its own line
  if (SPLIT_AT.has(`${surah}:${ayah}`))
    parts = parts.flatMap((p) => (p === JOINED ? [JOINED.slice(0, -3), JOINED.slice(-3)] : [p]));
  const joined = [];
  let prefix = "";
  for (const p of parts) {
    if (p === HIZB) prefix = `${p}\u00a0`;
    else if (SIGN.test(p)) joined[joined.length - 1] += `\u00a0${p}`;
    else {
      joined.push(prefix + p);
      prefix = "";
    }
  }
  joined.forEach((text, i) => words.push({ surah, ayah, word: i + 1, text, last: i === joined.length - 1 }));
  surahs[surah - 1].ayahs.push(joined.join(" "));
}
const indexOf = new Map(words.map((w, i) => [`${w.surah}:${w.ayah}:${w.word}`, i]));

// --- Mushaf lines, as [page, index of the first word].
const lines = [];
const placed = new Set();
for (let page = 1; page <= 604; page++) {
  for (const line of read(join(layoutDir, "pages", `${String(page).padStart(3, "0")}.json`)).lines) {
    // A sajda sign counts as a word there and has no word here, so it finds no index.
    const found = line.words
      .filter((w) => w.type === "word")
      .map((w) => indexOf.get(`${w.verse_key}:${w.position}`))
      .filter((i) => i !== undefined);
    for (const i of found) placed.add(i);
    if (found.length) lines.push([page, found[0]]);
  }
}
if (placed.size !== words.length) throw new Error(`${words.length - placed.size} words are on no line`);
lines.forEach(([, first], i) => {
  if (i && first <= lines[i - 1][1]) throw new Error(`Line ${i} is out of order`);
});

// --- Lessons: whole ayahs, as close to five lines as possible overall. An ayah too long for one lesson may also
// break at a pause sign, and as a last resort at the end of a line.
const lineStart = lines.map(([, first]) => first);
const position = []; // where each word ends, counted in lines
lineStart.forEach((first, l) => {
  const next = lineStart[l + 1] ?? words.length;
  for (let i = first; i < next; i++) position[i] = l + (i - first + 1) / (next - first);
});
const from = words.findIndex((w) => w.surah === FIRST_SURAH);
const ayahLength = new Map();
words.forEach((w, i) => {
  if (w.word === 1) ayahLength.set(`${w.surah}:${w.ayah}`, { start: position[i - 1] ?? 0 });
  if (w.last) {
    const a = ayahLength.get(`${w.surah}:${w.ayah}`);
    a.length = position[i] - a.start;
  }
});
const lineEnds = new Set(lineStart.map((first) => first - 1));
const breaks = [{ at: from - 1, cost: 0 }];
for (let i = from; i < words.length; i++) {
  const w = words[i];
  const long = ayahLength.get(`${w.surah}:${w.ayah}`).length > LONGEST_LESSON;
  if (w.last) breaks.push({ at: i, cost: 0 });
  else if (long && CAN_PAUSE.test(w.text)) breaks.push({ at: i, cost: 50 });
  else if (long && lineEnds.has(i)) breaks.push({ at: i, cost: 150 });
}
const best = breaks.map(() => ({ cost: Infinity, back: -1 }));
best[0].cost = 0;
for (let b = 1; b < breaks.length; b++) {
  for (let a = b - 1; a >= 0; a--) {
    const length = position[breaks[b].at] - (position[breaks[a].at] ?? 0);
    if (length > LONGEST_LESSON) break;
    const cost = best[a].cost + (length - LINES_PER_LESSON) ** 2 + breaks[b].cost;
    if (cost < best[b].cost) best[b] = { cost, back: a };
  }
}
const lessons = [];
if (best.at(-1).cost === Infinity) throw new Error("No way to cut the lessons");
for (let b = breaks.length - 1; b > 0; b = best[b].back) lessons.unshift(breaks[best[b].back].at + 1);

// --- Timings, one file per surah: for each ayah [start, end, start, end, …] in ms, one pair per word.
const segments = new Map(read(timingFile).map((t) => [`${t.surah}:${t.ayah}`, t.segments]));
let untimed = 0;
mkdirSync("public/data/timings", { recursive: true });
surahs.forEach(({ ayahs }, s) => {
  const timings = ayahs.map((text, a) => {
    const key = `${s + 1}:${a + 1}`;
    const count = text.split(" ").length;
    const times = Array(count * 2).fill(null);
    for (const [first, end, startMs, endMs] of segments.get(key) ?? [])
      // Timings count the joined word as one, so from there on they'd be a word out. Leave those ayahs untimed.
      for (let w = first; w < end && w < count && !SPLIT_AT.has(key); w++) times.splice(w * 2, 2, startMs, endMs);
    untimed += times.filter((t) => t === null).length / 2;
    return times;
  });
  writeFileSync(`public/data/timings/${s + 1}.json`, JSON.stringify(timings));
});

writeFileSync("public/data/quran.json", JSON.stringify({ surahs, lines, lessons }));

const sizes = lessons.map((first, i) => position[(lessons[i + 1] ?? words.length) - 1] - position[first - 1]);
const midAyah = lessons.filter((first) => words[first].word !== 1).length;
console.log({
  words: words.length, lines: lines.length, lessons: lessons.length, midAyah, untimed,
  shortest: Math.min(...sizes).toFixed(1), longest: Math.max(...sizes).toFixed(1),
  fourToSix: sizes.filter((s) => s >= 4 && s <= 6).length,
});
