import { render, type ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import { Practice, type Verdict } from "./practice";
import { afterPass, carryOn, load, parse, PASSES_NEEDED, save, today, todaysLesson, withTry, type Progress, type Try } from "./progress";
import { ayahRange, describe, lessonCount, lessonRange, linesIn, loadQuran, pageOf, partsOf, surahs, type Range } from "./quran";
import { ProgressDetails, streakText } from "./progress-screen";
import { afterRevision, dueToday, revisedToday, revisionRange } from "./revision";
import { streak } from "./stats";
import "./style.css";

type Screen = "home" | "revise" | "progress" | "learn" | "exam" | "any";
type Update = (change: (p: Progress) => Progress) => void;

const markDisputed = (p: Progress): Progress => ({
  ...p,
  tries: p.tries.map((t, i) => (i === p.tries.length - 1 ? { ...t, disputed: true } : t)),
});

function App() {
  const [progress, setProgress] = useState(load);
  const [screen, setScreen] = useState<Screen>("home");
  const [saveFailed, setSaveFailed] = useState(false);

  const update: Update = (change) =>
    setProgress((p) => {
      const next = change(p);
      try {
        save(next);
        setSaveFailed(false);
      } catch {
        setSaveFailed(true);
      }
      return next;
    });
  const go = (next: Screen) => {
    setScreen(next);
    scrollTo(0, 0);
  };

  return (
    <main>
      {saveFailed && <p class="warning">This phone isn't letting the app save. Your progress will be lost when you close it.</p>}
      {screen === "home" && <Home progress={progress} update={update} go={go} />}
      {screen === "revise" && <Revise progress={progress} update={update} go={go} />}
      {screen === "progress" && (
        <>
          <Top title="Your progress" go={go} />
          <ProgressDetails progress={progress} />
        </>
      )}
      {screen === "learn" && <Learn progress={progress} update={update} go={go} />}
      {screen === "exam" && <Exam progress={progress} update={update} go={go} />}
      {screen === "any" && <AnySection progress={progress} update={update} go={go} />}
    </main>
  );
}

interface ScreenProps {
  progress: Progress;
  update: Update;
  go(screen: Screen): void;
}

function Top({ title, children, go }: { title: string; children?: ComponentChildren; go(s: Screen): void }) {
  return (
    <header>
      <button type="button" class="back" onClick={() => go("home")}>‹ Home</button>
      <h1>{title}</h1>
      {children}
    </header>
  );
}

const lessonFacts = (range: Range) => {
  const lines = linesIn(range).length;
  return `Page ${pageOf(range.from)}, ${lines} ${lines === 1 ? "line" : "lines"}`;
};

function Home({ progress, update, go }: ScreenProps) {
  const { lesson, done } = todaysLesson(progress);
  const finished = lesson >= lessonCount;
  const range = finished ? null : lessonRange(lesson);
  const started = progress.step > 0 || progress.passes > 0;
  const next = done && lesson + 1 < lessonCount ? lessonRange(lesson + 1) : null;
  const due = dueToday(progress);
  const extra = !done && progress.completed.at(-1) === today();

  return (
    <>
      <header>
        <h1>{done ? "Today's lesson is done" : finished ? "You've finished every lesson" : extra ? "Extra lesson" : "Today's lesson"}</h1>
      </header>
      {due.length > 0 && (
        <section class="card">
          <p class="eyebrow">Warm up first</p>
          <h2>{due.length} {due.length === 1 ? "lesson" : "lessons"} to recite from memory</h2>
          <p>Your newest lessons come round every day, and older ones about once a month.</p>
          <button type="button" class="main" onClick={() => go("revise")}>{revisedToday(progress) ? "Continue the warm-up" : "Start the warm-up"}</button>
        </section>
      )}
      {!due.length && revisedToday(progress) > 0 && <p>Your warm-up is done for today.</p>}
      {range && (
        <section class="card">
          <p class="eyebrow">Lesson {lesson + 1} of {lessonCount.toLocaleString("en")}</p>
          <h2>{describe(range)}</h2>
          <p>{lessonFacts(range)}</p>
          {!done && progress.passes > 0 && <Dots passes={progress.passes} />}
          <button type="button" class={due.length ? "quiet" : "main"} onClick={() => go("learn")}>{done ? "Practise it again" : started ? "Continue" : "Start"}</button>
          {!done && <button type="button" class="quiet" onClick={() => go("exam")}>Take the test</button>}
        </section>
      )}
      {extra && !finished && <p>Today's lesson is done, so this one is a bonus. Whatever you don't finish waits for tomorrow.</p>}
      {next && (
        <section class="card">
          <p class="eyebrow">Tomorrow, or now if you want more</p>
          <h2>{describe(next)}</h2>
          <p>{lessonFacts(next)}</p>
          <button
            type="button"
            class="quiet"
            onClick={() => {
              update(carryOn);
              go("learn");
            }}
          >
            Start the next lesson
          </button>
        </section>
      )}
      <section class="card">
        <h2>Test yourself on any section</h2>
        <button type="button" class="quiet" onClick={() => go("any")}>Choose a section</button>
      </section>
      <section class="card">
        <h2>Your progress</h2>
        <p>{progress.completed.length ? `${streakText(streak(progress.completed))}. ${progress.completed.length} of ${lessonCount.toLocaleString("en")} lessons finished.` : "Your calendar fills in as you finish lessons."}</p>
        <button type="button" class="quiet" onClick={() => go("progress")}>See your progress</button>
      </section>
      <Extras progress={progress} update={update} />
    </>
  );
}

function Dots({ passes }: { passes: number }) {
  return (
    <p class="dots" aria-label={`${passes} of ${PASSES_NEEDED} clean passes`}>
      {Array.from({ length: PASSES_NEEDED }, (_, i) => <span key={i} class={i < passes ? "on" : ""} />)}
      {passes} of {PASSES_NEEDED} clean passes in a row
    </p>
  );
}

/** Learn each part, joining it to the ones before: part 1, part 2, parts 1-2, part 3, parts 1-3, … */
function stepsOf(range: Range): { title: string; range: Range; joined: boolean }[] {
  const parts = partsOf(range);
  return parts.flatMap((part, i) => [
    { title: `Part ${i + 1} of ${parts.length}`, range: part, joined: false },
    ...(i ? [{ title: `Parts 1 to ${i + 1} together`, range: { from: range.from, to: part.to }, joined: true }] : []),
  ]);
}

function Learn({ progress, update, go }: ScreenProps) {
  const { lesson, done } = todaysLesson(progress);
  const steps = stepsOf(lessonRange(lesson));
  const [step, setStep] = useState(done ? 0 : Math.min(progress.step, steps.length));
  const [clean, setClean] = useState(false);

  function move(to: number) {
    setStep(to);
    setClean(false);
    if (!done) update((p) => ({ ...p, step: Math.max(p.step, to) }));
    scrollTo(0, 0);
  }

  if (step === steps.length)
    return (
      <>
        <Top title="You've been through every part" go={go} />
        <p>
          {done
            ? "This lesson is already complete."
            : `When you're ready, take the test: ${describe(lessonRange(lesson))} from memory, ${PASSES_NEEDED} times in a row without a mistake.`}
        </p>
        {!done && <button type="button" class="main" onClick={() => go("exam")}>Take the test</button>}
        <button type="button" class="quiet" onClick={() => move(0)}>Go through it again</button>
      </>
    );

  const { title, range, joined } = steps[step];
  return (
    <>
      <Top title={title} go={go}>
        <progress max={steps.length} value={step} aria-label="Progress through this lesson" />
        <p>
          <strong>{describe(range)}</strong>. All the parts make up {done ? "this" : "today's"} lesson, {describe(lessonRange(lesson))}.
        </p>
        <p>Listen, read it aloud, then hide the words and say it from memory.</p>
      </Top>
      <Practice
        key={step}
        range={range}
        mode="learn"
        startHidden={joined}
        onResult={(verdict, record, wasHidden) => {
          update((p) => withTry(p, record));
          setClean(verdict === "clean" && wasHidden);
        }}
        onDispute={() => update(markDisputed)}
      />
      <nav class="row">
        {step > 0 && <button type="button" class="quiet" onClick={() => move(step - 1)}>Back</button>}
        <button type="button" class={clean ? "main" : "quiet"} onClick={() => move(step + 1)}>Next</button>
      </nav>
    </>
  );
}

function Revise({ progress, update, go }: ScreenProps) {
  const [queue] = useState(() => dueToday(progress)); // fixed, so the count doesn't shift as each one is done
  const [at, setAt] = useState(0);
  const [heard, setHeard] = useState(false);
  const { done } = todaysLesson(progress);

  if (at >= queue.length) {
    const left = dueToday(progress).length;
    return (
      <>
        <Top title={left ? "End of the warm-up" : "Warm-up done"} go={go}>
          {left > 0 && <p>{left} {left === 1 ? "lesson is" : "lessons are"} still to recite. You can come back to {left === 1 ? "it" : "them"} from Home.</p>}
        </Top>
        <button type="button" class="main" onClick={() => go(done ? "home" : "learn")}>{done ? "Done" : "Go to the new lesson"}</button>
      </>
    );
  }

  const lesson = queue[at];
  const range = revisionRange(lesson);
  return (
    <>
      <Top title={`Warm-up, ${at + 1} of ${queue.length}`} go={go}>
        <progress max={queue.length} value={at} aria-label="Progress through the warm-up" />
        <p><strong>{describe(range)}</strong> from memory, once. If it has a mistake, it comes back sooner.</p>
      </Top>
      <Practice
        key={lesson}
        range={range}
        mode="revision"
        exam
        startLabel="Start reciting"
        onResult={(verdict, record) => {
          update((p) => {
            const kept = withTry(p, record);
            return verdict === "incomplete" ? kept : afterRevision(kept, lesson, verdict === "clean");
          });
          if (verdict !== "incomplete") setHeard(true);
        }}
        onDispute={() => update((p) => markDisputed({ ...p, revised: { ...p.revised, [lesson]: { on: today(), clean: true } } }))}
      />
      <button
        type="button"
        class={heard ? "main" : "quiet"}
        onClick={() => {
          setAt(at + 1);
          setHeard(false);
          scrollTo(0, 0);
        }}
      >
        {heard ? "Next" : "Skip for now"}
      </button>
    </>
  );
}

function Exam({ progress, update, go }: ScreenProps) {
  // Stay on the lesson the test began with, even once it's complete.
  const [lesson] = useState(() => todaysLesson(progress).lesson);
  const [before, setBefore] = useState(progress);
  const range = lessonRange(lesson);
  const complete = progress.completed.length > lesson;

  function count(verdict: Verdict, record: Try) {
    setBefore(progress);
    update((p) => {
      const kept = withTry(p, record);
      return verdict === "incomplete" ? kept : afterPass(kept, verdict === "clean");
    });
  }
  const dispute = () => update((p) => markDisputed(afterPass({ ...p, passes: before.passes }, true)));

  if (complete)
    return (
      <>
        <Top title="Lesson complete" go={go} />
        <section class="card">
          <Dots passes={PASSES_NEEDED} />
          <h2>{describe(range)}</h2>
          <p>{streakText(streak(progress.completed))}. {progress.completed.length} of {lessonCount.toLocaleString("en")} lessons finished.</p>
          <button type="button" class="main" onClick={() => go("home")}>Done for today</button>
          <button type="button" class="quiet" onClick={() => go("progress")}>See your progress</button>
          {lesson + 1 < lessonCount && (
            <button
              type="button"
              class="quiet"
              onClick={() => {
                update(carryOn);
                go("learn");
              }}
            >
              Start the next lesson
            </button>
          )}
        </section>
        <Caution />
      </>
    );

  return (
    <>
      <Top title="Test" go={go}>
        <p>{describe(range)} from memory. A mistake starts the count again, even if you correct it.</p>
      </Top>
      <Dots passes={progress.passes} />
      <Practice range={range} mode="test" exam startLabel="Start reciting" onResult={count} onDispute={dispute} />
      <Caution />
    </>
  );
}

const Caution = () => (
  <p class="fine">The app can miss mistakes, so a clean pass isn't proof. Recite to a teacher when you can.</p>
);

function AnySection({ progress, update, go }: ScreenProps) {
  const learned = progress.completed.length ? lessonRange(progress.completed.length - 1) : null;
  const [surah, setSurah] = useState(2);
  const [from, setFrom] = useState(1);
  const [to, setTo] = useState(5);
  const [chosen, setChosen] = useState<Range | null>(null);
  const ayahs = surahs[surah - 1].ayahs.length;
  const numbers = (first: number) => Array.from({ length: ayahs - first + 1 }, (_, i) => first + i);

  if (chosen)
    return (
      <>
        <Top title={describe(chosen)} go={go} />
        <Practice
          range={chosen}
          mode="section"
          startHidden
          onResult={(_, record) => update((p) => withTry(p, record))}
          onDispute={() => update(markDisputed)}
        />
        <button type="button" class="quiet" onClick={() => setChosen(null)}>Choose another section</button>
        <Caution />
      </>
    );

  return (
    <>
      <Top title="Test any section" go={go}>
        <p>This doesn't affect today's lesson.</p>
      </Top>
      {learned && (
        <button type="button" class="quiet" onClick={() => setChosen(learned)}>Last lesson: {describe(learned)}</button>
      )}
      <form
        class="card"
        onSubmit={(e) => {
          e.preventDefault();
          setChosen(ayahRange(surah, from, to));
          scrollTo(0, 0);
        }}
      >
        <label class="field">
          Surah
          <select
            value={surah}
            onChange={(e) => {
              const picked = Number(e.currentTarget.value);
              setSurah(picked);
              setFrom(1);
              setTo(Math.min(5, surahs[picked - 1].ayahs.length));
            }}
          >
            {surahs.map((s, i) => <option key={i} value={i + 1}>{i + 1}. {s.name}</option>)}
          </select>
        </label>
        <div class="row">
          <label class="field">
            From ayah
            <select
              value={from}
              onChange={(e) => {
                const picked = Number(e.currentTarget.value);
                setFrom(picked);
                setTo(Math.max(picked, to));
              }}
            >
              {numbers(1).map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
          <label class="field">
            To ayah
            <select value={to} onChange={(e) => setTo(Number(e.currentTarget.value))}>
              {numbers(from).map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
        </div>
        <button type="submit" class="main">Open</button>
      </form>
    </>
  );
}

function Extras({ progress, update }: Pick<ScreenProps, "progress" | "update">) {
  const [note, setNote] = useState("");

  async function copyReport() {
    const report = JSON.stringify({ browser: navigator.userAgent, tries: progress.tries }, null, 1);
    try {
      await navigator.clipboard.writeText(report);
      setNote("Copied. Paste it into the chat.");
    } catch {
      setNote("Copying was blocked.");
    }
  }

  async function backUp() {
    const file = new File([JSON.stringify(progress)], `quran-progress-${today()}.json`, { type: "application/json" });
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file] }).catch(() => {}); // closing the sheet isn't an error
      return;
    }
    const link = document.createElement("a");
    link.href = URL.createObjectURL(file);
    link.download = file.name;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  async function restore(input: HTMLInputElement) {
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    try {
      const saved = parse(await file.text());
      const lessons = (p: Progress) => `${p.completed.length} ${p.completed.length === 1 ? "lesson" : "lessons"}`;
      if (!confirm(`Replace the progress on this phone (${lessons(progress)}) with the backup (${lessons(saved)})?`)) return;
      update(() => saved);
      setNote("Backup restored.");
    } catch {
      setNote("That file isn't a backup from this app.");
    }
  }

  return (
    <details>
      <summary>Backup and more</summary>
      <p>Your progress is saved only on this phone. Clearing Safari's website data deletes it, so save a backup now and then.</p>
      <div class="row">
        <button type="button" class="quiet" onClick={() => void backUp()}>Save a backup</button>
        <label class="button quiet">
          Restore a backup
          <input type="file" accept="application/json,.json" onChange={(e) => void restore(e.currentTarget)} />
        </label>
      </div>
      <p>If the app judges you wrongly, copy the report of your last {progress.tries.length || "few"} recitations. It holds no audio.</p>
      <button type="button" class="quiet" disabled={!progress.tries.length} onClick={() => void copyReport()}>Copy the report</button>
      <p role="status">{note}</p>
      <p class="fine">
        Your voice stays on this phone. Nothing is recorded or uploaded. Al-Husary's recitation streams from everyayah.com.
      </p>
      <p class="fine">
        Listening by <a href="https://github.com/yazinsai/tilawa">Tilawa</a> (MIT). Text from <a href="https://tanzil.net">Tanzil</a> (CC
        BY 3.0). Word timings from <a href="https://github.com/cpfair/quran-align">quran-align</a> (CC BY 4.0). Page layout from quran-qcf4
        (MIT). Font: DigitalKhatt (OFL).
      </p>
    </details>
  );
}

const root = document.getElementById("app")!;
loadQuran().then(
  () => {
    void navigator.storage?.persist?.();
    render(<App />, root);
  },
  () => (root.textContent = "The Quran text didn't load. Check your connection, then reopen the app."),
);
