/** Follows a recitation with Tilawa, on the device. */
import type { EngineEvent, TilawaSession } from "@tilawa/core";
import { createTilawa, prepareMicrophone } from "@tilawa/core/web";
import type { Microphone, Tilawa } from "@tilawa/core/web";
import { findMistakes, findRepeats, findTajweed, PRONUNCIATION, type Mistake } from "./mistakes";
import { indexOf, words, type Range } from "./quran";

export type Stage = "loading" | "listening" | "checking";

export interface Heard {
  /** Indexes of the words recited so far. */
  said: ReadonlySet<number>;
  mistakes: Mistake[];
}

export interface Result extends Heard {
  /** Every word in the range was followed. Tilawa doesn't report an opening it never heard. */
  complete: boolean;
  /** Rules to look at. They never count as mistakes. */
  tajweed: Pick<Mistake, "errorClass" | "location">[];
  wentBackTo: number[];
  seconds: number;
  /** What Tilawa suspected and when, for checking its judgement. */
  log: string[];
}

export interface Callbacks {
  onStage(stage: Stage, progress?: number): void;
  onHeard(heard: Heard): void;
  onLevel(db: number): void;
  onResult(result: Result): void;
  onError(message: string): void;
}

export interface Recitation {
  /** Ends the take and gives its result. */
  stop(): void;
  /** Ends the take without one. */
  cancel(): void;
}

let loading: Promise<Tilawa> | null = null;
let progressListener: ((fraction: number) => void) | null = null;

function engine(onProgress: (fraction: number) => void): Promise<Tilawa> {
  progressListener = onProgress;
  loading ??= createTilawa({
    assetBase: new URL("v6/", document.baseURI).href,
    telemetry: false,
    onProgress: (p) => progressListener?.(p.stage === "model" ? p.fraction : 1),
  }).catch((e) => {
    loading = null; // so the next tap tries again
    throw e;
  });
  return loading;
}

/** Once the last word is heard, the take ends after a pause this long. */
const QUIET_MS = 1000;
/** Quiet means this far below the loudest the reciter has been. */
const QUIET_DB = 20;
const LONGEST_WAIT_MS = 8000;

/** Call directly from a tap handler: iOS only opens the microphone during the tap. */
export function recite(range: Range, on: Callbacks): Recitation {
  setAudioSession("play-and-record");
  const prepared = prepareMicrophone();
  const events: EngineEvent[] = [];
  const said = new Set<number>();
  let session: TilawaSession | null = null;
  let mic: Microphone | null = null;
  let wakeLock: WakeLockSentinel | null = null;
  let over = false;
  let startedAt = 0;
  let loudest = -Infinity;
  let loudAt = 0;
  let endHeardAt = 0;

  const inRange = (i: number | undefined): i is number => i !== undefined && i >= range.from && i <= range.to;
  const textOf = (w: Mistake["location"]) => words[indexOf(w)!].text;
  const mistakes = () => findMistakes(events, textOf).filter((m) => inRange(indexOf(m.location)));

  function onEvent(e: EngineEvent) {
    if (over) return;
    events.push(e);
    if (e.type === "position" && e.state === "locked" && e.observed[0]) {
      const { span, word } = e.observed[0];
      const to = indexOf(word);
      if (to === undefined) return;
      // The span runs from where Tilawa found its place, so it also covers words heard before that.
      for (let i = indexOf(span.start) ?? to; i <= to; i++) if (inRange(i)) said.add(i);
      if (to >= range.to) endHeardAt ||= performance.now();
      else endHeardAt = 0;
    }
    on.onHeard({ said: new Set(said), mistakes: mistakes() });
  }

  function onLevel(db: number) {
    if (over) return;
    const now = performance.now();
    loudest = Math.max(loudest, db);
    if (db > loudest - QUIET_DB) loudAt = now;
    on.onLevel(db);
    if (!endHeardAt) return;
    const quiet = now - Math.max(loudAt, endHeardAt) > QUIET_MS;
    if (quiet || now - endHeardAt > LONGEST_WAIT_MS) void finish(true);
  }

  async function finish(wanted: boolean) {
    if (over) return;
    if (!mic || !session) {
      over = true;
      prepared.release();
      return;
    }
    const seconds = (performance.now() - startedAt) / 1000;
    if (wanted) on.onStage("checking");
    else over = true;
    const ending = mic;
    mic = null;
    try {
      await ending.stop(); // decides every open mistake, so events keep coming until it's done
      over = true;
      if (wanted) {
        const complete = said.size === range.to - range.from + 1;
        const tajweed = findTajweed(events, textOf).filter((t) => inRange(indexOf(t.location)));
        const wentBackTo = findRepeats(events, indexOf).filter(inRange);
        on.onResult({ said, mistakes: mistakes(), complete, tajweed, wentBackTo, seconds, log: logOf(events) });
      }
    } catch (e) {
      over = true;
      if (wanted) on.onError(explain(e));
    } finally {
      session.dispose();
      void wakeLock?.release();
    }
  }

  async function start() {
    try {
      on.onStage("loading");
      const tilawa = await engine((fraction) => !over && on.onStage("loading", fraction));
      if (over) return;
      const [from, to] = [words[range.from], words[range.to]];
      session = tilawa.startMemorization(
        { from: { surah: from.surah, ayah: from.ayah }, to: { surah: to.surah, ayah: to.ayah } },
        {
          confirm: { after: "next-word" },
          pronunciation: { classes: PRONUNCIATION },
        },
      );
      session.subscribe(onEvent);
      const opened = await tilawa.listen(session, { prepared, onLevel, onError: (e) => on.onError(explain(e)) });
      mic = opened;
      if (over) {
        await opened.stop();
        session.dispose();
        return;
      }
      startedAt = performance.now();
      on.onStage("listening");
      wakeLock = (await navigator.wakeLock?.request("screen").catch(() => null)) ?? null;
      if (over) void wakeLock?.release();
    } catch (e) {
      prepared.release();
      session?.dispose();
      if (!over) on.onError(explain(e));
      over = true;
    }
  }

  void start();
  return { stop: () => void finish(true), cancel: () => void finish(false) };
}

/** iOS plays quietly through the earpiece while a page is set up to record, so say which one is happening. */
export function setAudioSession(type: "playback" | "play-and-record") {
  const { audioSession } = navigator as { audioSession?: { type: string } };
  if (audioSession) audioSession.type = type;
}

const logOf = (events: EngineEvent[]) =>
  events.flatMap((e) => {
    if (e.type !== "checker") return [];
    const { surah, ayah, word } = e.location;
    const sounds = e.expected || e.observed ? ` ${e.expected ?? ""}>${e.observed ?? ""}` : "";
    return [`${(e.timeMs / 1000).toFixed(1)}s ${e.state} ${e.errorClass} ${surah}:${ayah}:${word}${sounds}`];
  });

function explain(error: unknown): string {
  const reason = (error as { reason?: string } | null)?.reason;
  if (reason === "denied") return "The microphone is blocked. Allow it for this site in Safari's page settings, then try again.";
  if (reason === "unavailable") return "The microphone couldn't be opened. Close other apps using it, then try again.";
  if ((error as { stage?: string } | null)?.stage) return "The listening model didn't load. Check your connection, then try again.";
  return `Something went wrong: ${error instanceof Error ? error.message : String(error)}`;
}
