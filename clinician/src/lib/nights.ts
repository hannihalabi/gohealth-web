// How a night of sleep is named. One rule in the database, the portal and the app: a night belongs to the morning the
// patient wakes up (sleep that ends between 12:00 the day before and 12:00 that day). It is always named by both days,
// "tors–fre", never "i natt" or a single weekday, which can be read as the coming night or the night after that day.
import { addDays } from "./booking";

const weekday = new Intl.DateTimeFormat("sv-SE", { weekday: "short", timeZone: "UTC" });
const dayNumber = new Intl.DateTimeFormat("sv-SE", { day: "numeric", timeZone: "UTC" });
const month = new Intl.DateTimeFormat("sv-SE", { month: "short", timeZone: "UTC" });
const at = (day: string) => new Date(day + "T12:00:00Z");
const clean = (text: string) => text.replaceAll(".", "");
const wd = (day: string) => clean(weekday.format(at(day)));
const dm = (day: string) => `${dayNumber.format(at(day))} ${clean(month.format(at(day)))}`;

/** The evening the night starts, for the night that ends on `wakeDay`. */
export const nightStart = (wakeDay: string) => addDays(wakeDay, -1);

/** "tors–fre" */
export function nightShort(wakeDay: string) {
  return `${wd(nightStart(wakeDay))}–${wd(wakeDay)}`;
}

/** "to–fr", for narrow charts. */
export function nightTiny(wakeDay: string) {
  return `${wd(nightStart(wakeDay)).slice(0, 2)}–${wd(wakeDay).slice(0, 2)}`;
}

/** "3–4 dec", or "30 nov–1 dec" across a month. */
export function nightDates(wakeDay: string) {
  const start = nightStart(wakeDay);
  return month.format(at(start)) === month.format(at(wakeDay))
    ? `${dayNumber.format(at(start))}–${dm(wakeDay)}`
    : `${dm(start)}–${dm(wakeDay)}`;
}

/** "tors 3–fre 4 dec", or "mån 30 nov–tis 1 dec" across a month. */
export function nightLong(wakeDay: string) {
  const start = nightStart(wakeDay);
  return month.format(at(start)) === month.format(at(wakeDay))
    ? `${wd(start)} ${dayNumber.format(at(start))}–${wd(wakeDay)} ${dm(wakeDay)}`
    : `${wd(start)} ${dm(start)}–${wd(wakeDay)} ${dm(wakeDay)}`;
}
