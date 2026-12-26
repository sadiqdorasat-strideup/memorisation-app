import type { EngineEvent, TilawaSession } from "@tilawa/core";
import { createTilawa, prepareMicrophone } from "@tilawa/core/web";
import type { Microphone, Tilawa } from "@tilawa/core/web";
import { findMistakes, findRepeats, type Mistake } from "./mistakes";
import { passageFromUrl, wordKey, wordsOf } from "./passage";
import "./style.css";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const mushaf = $("mushaf");
const status = $("status");
const progress = $<HTMLProgressElement>("progress");
const meter = $("meter");
const toggle = $<HTMLButtonElement>("toggle");
const hide = $<HTMLInputElement>("hide");
const results = $("results");
const mistakeList = $("mistakes");
const note = $<HTMLInputElement>("note");
const copied = $("copied");

const passage = passageFromUrl(location.search);
const ayahs = wordsOf(passage);
const words = ayahs.flat();
const indexOf = new Map(words.map((w, i) => [w.key, i]));
const spans = new Map<string, HTMLElement>();

const MISTAKES: Record<string, string> = {
  wrong_word: "Heard a different word at",
  omitted_word: "Missed",
  added_word: "Heard an extra word near",
  skipped_passage: "Skipped from",
  short_vowel: "Wrong harakah on",
  long_vowel: "Wrong long vowel on",
};

interface Take {
  result: string;
  mistakes: string[];
  notHeard: string[];
  wentBackTo: string[];
  /** Everything Tilawa suspected, with times, to check its judgement against what was really said. */
  log: string[];
  wordsFollowed: string;
  seconds: number;
  /** How far behind the voice the app was when Stop was tapped. Near 0 is good. */
  secondsBehind: number;
  loadSeconds: number | null;
  right: string;
  note: string;
}
const takes: Take[] = [];

let tilawa: Tilawa | null = null;
let loadSeconds: number | null = null;
let current: { session: TilawaSession; mic: Microphone; startedAt: number } | null = null;
let said = new Set<number>();
let events: EngineEvent[] = [];
let wakeLock: WakeLockSentinel | null = null;

function drawPassage() {
  $("passage-name").textContent =
    `${passage.surah === 2 ? "Al-Baqarah" : "Ya-Sin"}, ayahs ${passage.fromAyah} to ${passage.toAyah}`;
  ayahs.forEach((ayah, i) => {
    for (const word of ayah) {
      const span = document.createElement("span");
      span.className = "word";
      span.textContent = word.text;
      spans.set(word.key, span);
      mushaf.append(span, " ");
    }
    const end = document.createElement("span");
    end.className = "ayah-end";
    end.textContent = `﴿${(passage.fromAyah + i).toLocaleString("ar-EG")}﴾`;
    mushaf.append(end, " ");
  });
}

function onEvent(e: EngineEvent) {
  events.push(e);
  if (e.type === "position") {
    const best = e.observed[0];
    if (e.state !== "locked" || !best) return;
    const from = indexOf.get(wordKey(best.span.start));
    const to = indexOf.get(wordKey(best.word));
    if (to === undefined) return;
    for (let i = from ?? to; i <= to; i++) {
      said.add(i);
      spans.get(words[i].key)!.classList.add("said");
    }
  } else if (e.type === "checker") {
    markMistakes(findMistakes(events).filter(inPassage));
    // "due" is a gap the reader has already read past: red until they go back for it.
    if (e.due) spans.get(wordKey(e.location))?.classList.add("wrong");
  }
}

const inPassage = (m: Mistake) => indexOf.has(wordKey(m.location));

function markMistakes(mistakes: Mistake[]) {
  for (const span of spans.values()) span.classList.remove("wrong", "corrected", "unclear");
  for (const m of mistakes)
    spans.get(wordKey(m.location))!.classList.add(m.outcome === "missed" ? "wrong" : m.outcome);
}

function reset() {
  said = new Set();
  events = [];
  results.hidden = true;
  copied.textContent = "";
  for (const span of spans.values()) span.classList.remove("said", "wrong", "corrected", "unclear");
}

function describe(error: unknown): string {
  const reason = (error as { reason?: string }).reason;
  if (reason === "denied")
    return "The microphone is blocked. Allow it for this site in Safari's page settings, then tap Start again.";
  if (reason === "unavailable") return "No microphone could be opened. Close other apps using it and try again.";
  return `Something went wrong: ${error instanceof Error ? `${error.name}: ${error.message}` : String(error)}`;
}

async function start() {
  // Must run before any await: iOS only starts audio created during the tap.
  const prepared = prepareMicrophone();
  toggle.disabled = true;
  reset();
  let session: TilawaSession | null = null;
  try {
    if (!tilawa) {
      const began = performance.now();
      progress.hidden = false;
      tilawa = await createTilawa({
        assetBase: new URL("v6/", document.baseURI).href,
        telemetry: false,
        onProgress: (p) => {
          status.textContent = p.stage === "warmup" ? "Getting ready…" : "Downloading the listening model…";
          progress.value = p.fraction;
        },
      });
      loadSeconds = round((performance.now() - began) / 1000);
      progress.hidden = true;
    }
    session = tilawa.startMemorization(passage, {
      confirm: { after: "next-word" },
      pronunciation: { classes: ["short_vowel", "long_vowel"] }, // harakat; off in Tilawa by default
    });
    session.subscribe(onEvent);
    const bar = meter.firstElementChild as HTMLElement;
    const mic = await tilawa.listen(session, {
      prepared,
      onLevel: (db) => (bar.style.width = `${Math.max(0, Math.min(100, (db + 60) * 2))}%`),
      onError: (e) => (status.textContent = describe(e)),
    });
    current = { session, mic, startedAt: performance.now() };
    wakeLock = (await navigator.wakeLock?.request("screen").catch(() => null)) ?? null;
    meter.hidden = false;
    status.textContent = "Listening. Recite now, and tap Stop when you finish.";
    toggle.textContent = "Stop";
  } catch (error) {
    prepared.release();
    session?.dispose();
    progress.hidden = true;
    status.textContent = describe(error);
  } finally {
    toggle.disabled = false;
  }
}

const round = (n: number) => Math.round(n * 10) / 10;

async function stop() {
  if (!current) return;
  const { session, mic, startedAt } = current;
  current = null;
  toggle.disabled = true;
  status.textContent = "Checking the last words…";
  const seconds = (performance.now() - startedAt) / 1000;
  const stopping = performance.now();
  try {
    await mic.stop();
    showResults(findMistakes(events).filter(inPassage), seconds, (performance.now() - stopping) / 1000);
    status.textContent = "Tap Start to go again.";
  } catch (error) {
    status.textContent = describe(error);
  } finally {
    session.dispose();
    void wakeLock?.release();
    meter.hidden = true;
    toggle.textContent = "Start";
    toggle.disabled = false;
  }
}

function showResults(mistakes: Mistake[], seconds: number, secondsBehind: number) {
  // Tilawa doesn't report an opening it never heard, so a clean pass needs every word followed.
  const complete = said.size === words.length;
  const certain = mistakes.filter((m) => m.outcome !== "unclear").length;
  const verdict = certain
    ? `${certain} ${certain === 1 ? "mistake" : "mistakes"} found`
    : mistakes.length
      ? "No definite mistakes, but some words were unclear"
      : complete
      ? "Clean pass"
      : said.size
        ? "No mistakes, but it didn't hear every word"
        : "It couldn't follow you";
  $("verdict").textContent = verdict;
  const repeats = findRepeats(events, (w) => indexOf.get(wordKey(w)));
  const line = (before: string, index: number, after: string) => {
    const item = document.createElement("li");
    const word = document.createElement("bdi");
    word.lang = "ar";
    word.textContent = words[index].text;
    item.append(`${before} `, word, after);
    return item;
  };
  mistakeList.replaceChildren(
    ...mistakes.map((m) =>
      line(
        m.outcome === "unclear" ? "Not sure about" : (MISTAKES[m.errorClass] ?? m.errorClass),
        indexOf.get(wordKey(m.location))!,
        `${m.detail ? `: ${m.detail}` : ""} (ayah ${m.location.ayah})${m.outcome === "corrected" ? ", then corrected" : ""}`,
      ),
    ),
    ...repeats.map((i) => line("Went back to", i, ` (ayah ${words[i].key.split(":")[1]})`)),
  );
  markMistakes(mistakes);
  for (const radio of document.querySelectorAll<HTMLInputElement>("input[name=right]")) radio.checked = false;
  note.value = "";
  takes.push({
    result: verdict,
    mistakes: mistakes.map((m) => `${m.outcome} ${m.errorClass} ${wordKey(m.location)}`),
    notHeard: words.filter((_, i) => !said.has(i)).map((w) => w.key),
    wentBackTo: repeats.map((i) => words[i].key),
    log: events.flatMap((e) =>
      e.type === "checker" ? [`${round(e.timeMs / 1000)}s ${e.state} ${e.errorClass} ${wordKey(e.location)} ${e.expected ?? ""}>${e.observed ?? ""}`] : [],
    ),
    wordsFollowed: `${said.size}/${words.length}`,
    seconds: round(seconds),
    secondsBehind: round(secondsBehind),
    loadSeconds,
    right: "not answered",
    note: "",
  });
  results.hidden = false;
}

toggle.addEventListener("click", () => void (current ? stop() : start()));
hide.addEventListener("change", () => mushaf.classList.toggle("hide", hide.checked));
for (const radio of document.querySelectorAll<HTMLInputElement>("input[name=right]"))
  radio.addEventListener("change", () => (takes.at(-1)!.right = radio.value));
note.addEventListener("input", () => (takes.at(-1)!.note = note.value));

$("copy").addEventListener("click", async () => {
  const report = JSON.stringify({ browser: navigator.userAgent, passage, takes }, null, 1);
  try {
    await navigator.clipboard.writeText(report);
    copied.textContent = `Copied ${takes.length} ${takes.length === 1 ? "try" : "tries"}. Paste it into the chat.`;
  } catch {
    copied.textContent = "Copying was blocked. Send a screenshot of this page instead.";
  }
});

drawPassage();
