import { useLayoutEffect, useRef } from "preact/hooks";
import type { Heard } from "./listener";
import { indexOf, linesIn, surahs, words, type Range } from "./quran";

const BIGGEST_TEXT = 34; // px
const NO_BASMALA = [1, 9]; // it is ayah 1 of Al-Fatihah, and At-Tawbah has none
const basmala = () => surahs[0].ayahs[0];

interface Props {
  range: Range;
  /** Hide words until they're recited. */
  hidden?: boolean;
  heard?: Heard | null;
  /** The word Al-Husary is on. */
  playing?: number | null;
  hinted?: ReadonlySet<number>;
}

/** The passage laid out line by line as in the printed 15-line mushaf, sized to fit the screen. */
export function Mushaf({ range, hidden = false, heard, playing, hinted }: Props) {
  const box = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const element = box.current!;
    const fit = () => {
      const style = getComputedStyle(element);
      const room = element.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      const size = parseFloat(style.fontSize);
      element.classList.add("measuring");
      const widest = Math.max(...[...element.children].map((line) => line.getBoundingClientRect().width));
      element.classList.remove("measuring");
      element.style.fontSize = `${Math.min(BIGGEST_TEXT, Math.floor(((size * room) / widest) * 10) / 10)}px`;
    };
    fit();
    void document.fonts.ready.then(fit);
    const observer = new ResizeObserver(fit);
    observer.observe(element.parentElement!);
    return () => observer.disconnect();
  }, [range.from, range.to]);

  const marks = new Map<number, string>();
  for (const m of heard?.mistakes ?? []) {
    const i = indexOf(m.location);
    if (i !== undefined) marks.set(i, m.outcome === "missed" ? "wrong" : m.outcome);
  }

  const rows = linesIn(range).flatMap(({ from, to, whole }) => {
    const row = (
      <div key={from} class={whole ? "line" : "line part"}>
        {words.slice(from, to + 1).map((w, n) => {
          const i = from + n;
          const state = marks.get(i) ?? (heard?.said.has(i) ? "said" : hinted?.has(i) ? "hinted" : hidden ? "hidden" : "");
          return (
            <span key={i} class="unit">
              <span class={`word ${state} ${playing === i ? "playing" : ""}`} aria-hidden={state === "hidden"}>
                {w.text}
              </span>
              {w.endsAyah && <span class="ayah-end">﴿{w.ayah.toLocaleString("ar-EG")}﴾</span>}
            </span>
          );
        })}
      </div>
    );
    const { surah, ayah, word } = words[from];
    const opens = ayah === 1 && word === 1;
    if (!opens) return [row];
    return [
      <div key={`${from}-name`} class="line surah-name">{surahs[surah - 1].arabic}</div>,
      ...(NO_BASMALA.includes(surah) ? [] : [<div key={`${from}-basmala`} class="line basmala">{basmala()}</div>]),
      row,
    ];
  });

  return (
    <div ref={box} class="mushaf" lang="ar" dir="rtl">
      {rows}
    </div>
  );
}
