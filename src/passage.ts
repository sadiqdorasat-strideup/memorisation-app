import ayahs from "./ayahs.json";

export interface Passage {
  surah: number;
  fromAyah: number;
  toAyah: number;
}

export interface Word {
  key: string; // surah:ayah:word, 1-based, as Tilawa counts words
  text: string;
}

export const LESSON_1: Passage = { surah: 2, fromAyah: 1, toAyah: 4 };
/** Yā-Sīn 1-5, the passage in the recording the end-to-end test plays. */
const TEST_CLIP: Passage = { surah: 36, fromAyah: 1, toAyah: 5 };

export const passageFromUrl = (search: string): Passage =>
  new URLSearchParams(search).get("passage") === "yasin" ? TEST_CLIP : LESSON_1;

export const wordKey = (w: { surah: number; ayah: number; word: number }) => `${w.surah}:${w.ayah}:${w.word}`;

const PAUSE_MARK = /^[\u06d6-\u06dc]+$/;

/** The words of each ayah. Pause marks stand alone in the text but aren't words, so they join the word before. */
export function wordsOf(p: Passage): Word[][] {
  const result: Word[][] = [];
  for (let ayah = p.fromAyah; ayah <= p.toAyah; ayah++) {
    const text = (ayahs as Record<string, string>)[`${p.surah}:${ayah}`];
    if (!text) throw new Error(`No text for ${p.surah}:${ayah}`);
    const words: string[] = [];
    for (const part of text.split(/\s+/)) {
      if (PAUSE_MARK.test(part) && words.length) words[words.length - 1] += ` ${part}`;
      else words.push(part);
    }
    result.push(words.map((w, i) => ({ key: wordKey({ surah: p.surah, ayah, word: i + 1 }), text: w })));
  }
  return result;
}
