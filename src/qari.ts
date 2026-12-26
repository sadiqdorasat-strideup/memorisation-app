/** Plays Al-Husary's teaching recitation (Muallim), one ayah file at a time, from any word to any word. */
import { setAudioSession } from "./listener";
import { indexOf, words, type Range } from "./quran";

const AUDIO = "https://everyayah.com/data/Husary_Muallim_128kbps/";
const pad = (n: number) => String(n).padStart(3, "0");

export interface Playback {
  stop(): void;
}

export interface PlayOptions {
  rate?: number;
  repeat?: boolean;
  onWord(index: number | null): void;
  onEnd(): void;
  onError(message: string): void;
}

type Times = (number | null)[]; // [start, end, start, end, …] in ms, a pair per word
const timings = new Map<number, Promise<Times[]>>();

function timingsOf(surah: number): Promise<Times[]> {
  let found = timings.get(surah);
  if (!found) {
    found = fetch(new URL(`data/timings/${surah}.json`, document.baseURI)).then((r) => {
      if (!r.ok) throw new Error(`Timings ${r.status}`);
      return r.json() as Promise<Times[]>;
    });
    found.catch(() => timings.delete(surah));
    timings.set(surah, found);
  }
  return found;
}

// One element for everything: iOS lets it play later ayahs because a tap started the first.
const audio = new Audio();
audio.preload = "auto";
let playing: Playback | null = null;

/** Call directly from a tap handler. */
export function play(range: Range, options: PlayOptions): Playback {
  playing?.stop();
  const me = { cancelled: false };
  setAudioSession("playback");

  // One clip per ayah, or part of one.
  const clips: Range[] = [];
  for (let i = range.from; i <= range.to; i++) {
    if (i === range.from || words[i].word === 1) clips.push({ from: i, to: i });
    else clips[clips.length - 1].to = i;
  }

  const source = (clip: Range) => `${AUDIO}${pad(words[clip.from].surah)}${pad(words[clip.from].ayah)}.mp3`;
  // iOS only plays what a tap started, and finding the first word takes a moment. So start now, silently.
  audio.muted = true;
  audio.src = source(clips[0]);
  audio.load();
  const unlocked = audio.play().then(() => audio.pause());
  unlocked.catch(() => {});

  async function run() {
    try {
      await unlocked;
      do {
        for (const clip of clips) {
          if (me.cancelled) return;
          await playClip(clip);
        }
      } while (options.repeat && !me.cancelled);
      if (!me.cancelled) {
        options.onWord(null);
        options.onEnd();
      }
    } catch (e) {
      if (me.cancelled) return;
      me.cancelled = true;
      options.onWord(null);
      options.onError(
        (e as Error).name === "NotAllowedError"
          ? "Safari blocked the audio. Tap play again."
          : "The recitation didn't load. Check your connection, then try again.",
      );
    }
  }

  async function playClip(clip: Range) {
    const { surah, ayah, word: firstWord } = words[clip.from];
    const times = (await timingsOf(surah))[ayah - 1];
    const lastWord = words[clip.to].word;
    const startMs = firstWord === 1 ? 0 : (times[(firstWord - 1) * 2] ?? 0);
    const wordEnd = times[(lastWord - 1) * 2 + 1];
    // Let the last word ring out, but not into the next one.
    const endMs = words[clip.to].endsAyah || wordEnd === null ? null : Math.min(wordEnd + 150, times[lastWord * 2] ?? Infinity);
    if (me.cancelled) return;
    const src = source(clip);
    if (audio.src !== src) audio.src = src;
    await ready();
    if (me.cancelled) return;
    audio.playbackRate = options.rate ?? 1;
    audio.currentTime = startMs / 1000;
    audio.muted = false;
    await audio.play();
    const firstOfAyah = indexOf({ surah, ayah, word: 1 })!;
    for (;;) {
      if (me.cancelled) return;
      if (audio.error) throw new Error("audio");
      const now = audio.currentTime * 1000;
      if (audio.ended || (endMs !== null && now >= endMs)) break;
      if (audio.paused) return stop(); // a call or another app took over
      let current: number | null = null;
      for (let w = firstWord; w <= lastWord; w++) {
        const start = times[(w - 1) * 2];
        if (start !== null && start <= now) current = firstOfAyah + w - 1;
      }
      options.onWord(current);
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
    audio.pause();
  }

  function stop() {
    if (me.cancelled) return;
    me.cancelled = true;
    audio.pause();
    options.onWord(null);
    options.onEnd();
  }

  playing = { stop };
  void run();
  return playing;
}

function ready(): Promise<void> {
  if (audio.readyState >= HTMLMediaElement.HAVE_METADATA) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const done = (then: () => void) => () => {
      audio.removeEventListener("loadedmetadata", ok);
      audio.removeEventListener("error", bad);
      then();
    };
    const ok = done(resolve);
    const bad = done(() => reject(new Error("audio")));
    audio.addEventListener("loadedmetadata", ok);
    audio.addEventListener("error", bad);
  });
}
