import { useState } from "preact/hooks";
import { today, type Progress } from "./progress";
import { lessonCount } from "./quran";
import { finish, streak, totals } from "./stats";

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en")} ${n === 1 ? one : many}`;
export const streakText = (days: number) => `${plural(days, "day")} in a row`;

const format = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Date(date).toLocaleDateString("en-GB", { ...options, timeZone: "UTC" });

/** The calendar, streak, totals and finish date. */
export function ProgressDetails({ progress }: { progress: Progress }) {
  const { completed } = progress;
  const { lines, pages, surahs, share } = totals(progress);
  const end = finish(progress);
  const percent = share * 100;

  return (
    <>
      <section class="card">
        <h2>{streakText(streak(completed))}</h2>
        <Calendar completed={completed} />
      </section>

      <section class="card">
        <h2>Memorised so far</h2>
        <dl class="totals">
          <div><dt>{lines === 1 ? "Line" : "Lines"}</dt><dd>{lines.toLocaleString("en")}</dd></div>
          <div><dt>Full {pages === 1 ? "page" : "pages"}</dt><dd>{pages}</dd></div>
          <div><dt>Full {surahs === 1 ? "surah" : "surahs"}</dt><dd>{surahs}</dd></div>
        </dl>
        <progress max={1} value={share} aria-label="Share of the way to An-Nas" />
        <p>
          {percent > 0 && percent < 0.1 ? "Less than 0.1" : percent.toFixed(1)}% of the way from Al-Baqarah to An-Nas:{" "}
          {plural(completed.length, "lesson")} of {lessonCount.toLocaleString("en")}.
        </p>
      </section>

      <section class="card">
        <h2>{end ? `Finish around ${format(end.date, { month: "long", year: "numeric" })}` : "Finished"}</h2>
        {end && (
          <p>
            {end.measured
              ? `At your recent pace of ${end.pace.toFixed(1)} lessons a day.`
              : "At one lesson a day. This follows your own pace after a week."}
          </p>
        )}
      </section>
    </>
  );
}

function Calendar({ completed }: { completed: string[] }) {
  const [month, setMonth] = useState(today().slice(0, 7));
  const [year, number] = month.split("-").map(Number);
  const length = new Date(Date.UTC(year, number, 0)).getUTCDate();
  const blanks = (new Date(`${month}-01`).getUTCDay() + 6) % 7; // weeks start on Monday
  const move = (by: number) => setMonth(new Date(Date.UTC(year, number - 1 + by)).toISOString().slice(0, 7));
  const days = Array.from({ length }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`);

  return (
    <div class="calendar">
      <div class="month">
        <button type="button" class="back" aria-label="Month before" disabled={month <= (completed[0] ?? today()).slice(0, 7)} onClick={() => move(-1)}>‹</button>
        <strong aria-live="polite">{format(`${month}-01`, { month: "long", year: "numeric" })}</strong>
        <button type="button" class="back" aria-label="Month after" disabled={month >= today().slice(0, 7)} onClick={() => move(1)}>›</button>
      </div>
      <ol>
        {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => <li key={`d${i}`} class="weekday" aria-hidden="true">{d}</li>)}
        {days.map((date, i) => {
          const lessons = completed.filter((d) => d === date).length;
          const label = `${format(date, { day: "numeric", month: "long" })}, ${lessons ? `${plural(lessons, "lesson")} finished` : "no lesson finished"}`;
          return (
            <li
              key={date}
              class={`${lessons ? "done" : ""} ${date === today() ? "today" : ""}`}
              style={i ? undefined : { gridColumnStart: blanks + 1 }}
              aria-label={label}
            >
              {i + 1}
              {lessons > 1 && <small>×{lessons}</small>}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
