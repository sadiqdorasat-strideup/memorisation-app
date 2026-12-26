import { useEffect, useRef, useState } from "preact/hooks";
import { recite, type Heard, type Recitation, type Result, type Stage } from "./listener";
import type { Mistake } from "./mistakes";
import { Mushaf } from "./mushaf";
import type { Try } from "./progress";
import { play, type Playback } from "./qari";
import { describe, indexOf, words, type Range } from "./quran";

const MISTAKES: Record<string, string> = {
  wrong_word: "Heard a different word at",
  omitted_word: "Missed",
  added_word: "Heard an extra word near",
  skipped_passage: "Skipped from",
  short_vowel: "Wrong harakah on",
  long_vowel: "Wrong long vowel on",
  missing_shadda: "Missing shadda on",
};

/** consonant_*: Tilawa names the two letters that were confused, or "other". */
const mistakeName = (errorClass: string) =>
  MISTAKES[errorClass] ?? (errorClass.startsWith("consonant_") ? "Wrong letter in" : "Mistake at");

const TAJWEED: Record<string, string> = {
  missing_shadda: "Joining (idgham) into",
  madd_natural: "Madd on",
  vowel_length: "Vowel length on",
  ghunna: "Ghunnah on",
  qalqalah: "Qalqalah on",
  tafkheem: "Heavy and light letters in",
};

/** Every word was followed, no mistakes (corrected ones included), and no hints. */
export type Verdict = "clean" | "mistakes" | "incomplete";

interface Props {
  range: Range;
  /** What this is, for the report. */
  mode: string;
  /** From memory: the words stay hidden, and the reciter is only there after a mistake. */
  exam?: boolean;
  startHidden?: boolean;
  startLabel?: string;
  onResult(verdict: Verdict, record: Try, wasHidden: boolean): void;
  /** The reciter says the last result was wrong. */
  onDispute(): void;
}

/** A passage to listen to and recite. */
export function Practice({ range, mode, exam = false, startHidden = false, startLabel = "Recite", onResult, onDispute }: Props) {
  const [hidden, setHidden] = useState(exam || startHidden);
  const [stage, setStage] = useState<Stage | null>(null);
  const [loaded, setLoaded] = useState(0);
  const [heard, setHeard] = useState<Heard | null>(null);
  const [level, setLevel] = useState(0);
  const [result, setResult] = useState<{ take: Result; verdict: Verdict } | null>(null);
  const [disputed, setDisputed] = useState(false);
  const [message, setMessage] = useState("");
  const [hinted, setHinted] = useState<ReadonlySet<number>>(new Set());
  const [slow, setSlow] = useState(false);
  const [repeat, setRepeat] = useState(false);
  const [playingWord, setPlayingWord] = useState<number | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const canListen = !exam || result?.verdict === "mistakes";
  const recitation = useRef<Recitation | null>(null);
  const playback = useRef<Playback | null>(null);
  const hints = useRef<ReadonlySet<number>>(hinted);

  const abandon = () => {
    recitation.current?.cancel();
    recitation.current = null;
    setStage(null);
  };

  useEffect(() => {
    // iOS cuts the microphone off when the app is left, so what follows can't be trusted.
    const left = () => {
      if (!document.hidden || !recitation.current) return;
      abandon();
      setHeard(null);
      setMessage("Listening stopped because you left the app. That try doesn't count either way.");
    };
    document.addEventListener("visibilitychange", left);
    return () => {
      document.removeEventListener("visibilitychange", left);
      recitation.current?.cancel();
      playback.current?.stop();
    };
  }, []);

  function start() {
    playback.current?.stop();
    setResult(null);
    setDisputed(false);
    setHeard(null);
    setMessage("");
    setHinted((hints.current = new Set()));
    const wasHidden = hidden;
    recitation.current = recite(range, {
      onStage(next, fraction = 0) {
        setStage(next);
        setLoaded(fraction);
      },
      onHeard: setHeard,
      onLevel: (db) => setLevel(Math.max(0, Math.min(100, (db + 60) * 2))),
      onError(text) {
        recitation.current?.cancel();
        recitation.current = null;
        setStage(null);
        setMessage(text);
      },
      onResult(take) {
        recitation.current = null;
        setStage(null);
        setHeard(take);
        const wrong = take.mistakes.some((m) => m.outcome !== "unclear") || hints.current.size > 0;
        const verdict = wrong ? "mistakes" : take.complete ? "clean" : "incomplete";
        setResult({ take, verdict });
        const place = (i: number) => `${words[i].surah}:${words[i].ayah}:${words[i].word}`;
        const record: Try = {
          at: new Date().toISOString(),
          passage: `${place(range.from)} to ${place(range.to)}`,
          mode,
          result: hints.current.size ? `${verdict}, ${hints.current.size} hints` : verdict,
          mistakes: take.mistakes.map((m) => `${m.outcome} ${m.errorClass} ${m.location.surah}:${m.location.ayah}:${m.location.word}`),
          seconds: Math.round(take.seconds),
          log: take.log,
        };
        onResult(verdict, record, wasHidden);
      },
    });
  }

  function stop() {
    if (stage === "listening") recitation.current?.stop();
    else abandon();
  }

  /** Shows the next word, or one more if the reciter is still stuck. */
  function hint() {
    let next = Math.max(range.from - 1, ...(heard?.said ?? []), ...hints.current) + 1;
    if (next > range.to) return;
    setHinted((hints.current = new Set([...hints.current, next])));
  }

  function listen(part: Range) {
    if (isPlaying) return playback.current?.stop();
    setMessage("");
    setIsPlaying(true);
    playback.current = play(part, {
      rate: slow ? 0.75 : 1,
      repeat: repeat && part === range,
      onWord: setPlayingWord,
      onEnd: () => setIsPlaying(false),
      onError(text) {
        setIsPlaying(false);
        setMessage(text);
      },
    });
  }

  const status =
    stage === "loading"
      ? loaded > 0 && loaded < 1
        ? "Loading the listening model… (about 70 MB the first time)"
        : "Getting ready…"
      : stage === "listening"
        ? "Listening. Recite now."
        : stage === "checking"
          ? "Checking…"
          : message;

  return (
    <section class="practice">
      <Mushaf range={range} hidden={hidden && !result} heard={heard} playing={playingWord} hinted={hinted} />

      <p class="status" role="status">{status}</p>
      {stage === "loading" && <progress max={1} value={loaded} />}
      {stage === "listening" && <div class="meter"><span style={{ width: `${level}%` }} /></div>}

      {stage ? (
        <div class="row">
          <button type="button" class="main" onClick={stop} disabled={stage === "checking"}>
            {stage === "loading" ? "Cancel" : "Stop"}
          </button>
          {hidden && stage === "listening" && (
            <button type="button" class="quiet" onClick={hint}>I'm stuck, show a word</button>
          )}
        </div>
      ) : (
        <>
          {canListen && (
            <button type="button" class="quiet" onClick={() => listen(range)}>
              {isPlaying ? "Stop Al-Husary" : "Hear Al-Husary"}
            </button>
          )}
          {canListen && (
            <div class="row">
              <label><input type="checkbox" checked={slow} disabled={isPlaying} onChange={(e) => setSlow(e.currentTarget.checked)} /> Slower</label>
              <label><input type="checkbox" checked={repeat} disabled={isPlaying} onChange={(e) => setRepeat(e.currentTarget.checked)} /> Repeat</label>
            </div>
          )}
          <button type="button" class={result?.verdict === "clean" ? "quiet" : "main"} onClick={start}>
            {result ? "Recite again" : startLabel}
          </button>
          {!exam && (
            <label>
              <input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.currentTarget.checked)} /> Hide the words until I say them
            </label>
          )}
        </>
      )}

      {result && !stage && (
        <Outcome
          range={range}
          {...result}
          hints={hinted.size}
          disputed={disputed}
          isPlaying={isPlaying}
          onListen={listen}
          onDispute={() => {
            setDisputed(true);
            onDispute();
          }}
        />
      )}
    </section>
  );
}

interface OutcomeProps {
  range: Range;
  take: Result;
  verdict: Verdict;
  hints: number;
  disputed: boolean;
  isPlaying: boolean;
  onListen(part: Range): void;
  onDispute(): void;
}

function Outcome({ range, take, verdict, hints, disputed, isPlaying, onListen, onDispute }: OutcomeProps) {
  const certain = take.mistakes.filter((m) => m.outcome !== "unclear");
  const unclear = take.mistakes.filter((m) => m.outcome === "unclear");
  const notHeard = Array.from({ length: range.to - range.from + 1 }, (_, n) => range.from + n).find((i) => !take.said.has(i));
  const heading = disputed
    ? "Counted as correct"
    : verdict === "clean"
      ? "No mistakes heard"
      : verdict === "incomplete"
        ? "It didn't hear every word"
        : certain.length
          ? `${certain.length} ${certain.length === 1 ? "mistake" : "mistakes"} heard`
          : "You used a hint";

  const item = (m: Pick<Mistake, "errorClass" | "location"> & Partial<Mistake>) => {
    const at = indexOf(m.location)!;
    // A few words either side, within the ayah: one word alone is hard to place by ear.
    const last = words[at].word === 1 ? at + 2 : at + 1;
    const around = { from: Math.max(at - words[at].word + 1, at - 1), to: at };
    while (around.to < last && !words[around.to].endsAyah) around.to++;
    return (
      <li key={`${at}-${m.errorClass}`}>
        <span>
          {m.outcome === "unclear" ? "Not sure about" : m.outcome ? mistakeName(m.errorClass) : TAJWEED[m.errorClass]}{" "}
          <bdi lang="ar">{words[at].text}</bdi>
          {m.detail && `: ${m.detail}`} (ayah {m.location.ayah}){m.outcome === "corrected" && ", then corrected"}
        </span>
        <button type="button" class="small" disabled={isPlaying} onClick={() => onListen(around)}>Hear it</button>
      </li>
    );
  };

  return (
    <div class="outcome" aria-live="polite">
      <h2>{heading}</h2>
      {verdict === "incomplete" && (
        <p>
          {take.said.size ? (
            <>It lost you around <bdi lang="ar">{words[notHeard!].text}</bdi> (ayah {words[notHeard!].ayah}).</>
          ) : (
            "It couldn't follow you."
          )}{" "}
          Recite from the start of {describe(range)}, a little closer to the phone.
        </p>
      )}
      {certain.length > 0 && <ul>{certain.map(item)}</ul>}
      {hints > 0 && certain.length > 0 && <p>You also used a hint.</p>}
      {unclear.length > 0 && (
        <>
          <p>These were too unclear to judge, so they don't count against you. Check them yourself.</p>
          <ul>{unclear.map(item)}</ul>
        </>
      )}
      {take.tajweed.length > 0 && (
        <>
          <p>Tajweed to listen for. This doesn't count against you.</p>
          <ul>{take.tajweed.map(item)}</ul>
        </>
      )}
      {certain.length > 0 && !hints && !disputed && (
        <button type="button" class="small" onClick={onDispute}>The app is wrong, I said it correctly</button>
      )}
    </div>
  );
}
