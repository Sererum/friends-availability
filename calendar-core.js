// Cell zero remains 13 November 2026 at 00:00 Moscow time.
export const FIRST_DATE = "2026-11-13";
export const LAST_DATE = "2030-12-31";
const DAY_MS = 86400000;
const epoch = Date.parse(FIRST_DATE + "T00:00:00Z");
export const TOTAL_DAYS = (Date.parse(LAST_DATE + "T00:00:00Z") - epoch) / DAY_MS + 1;
export const TOTAL_CELLS = TOTAL_DAYS * 24;
export const MAX_VISIBLE_DAYS = 40;
export const MAX_WRITE_CELLS = MAX_VISIBLE_DAYS * 24;
export const LEGACY_CELLS = 432;
export const STATUSES = [
  {label:"Без отметки", symbol:"", cost:6},
  {label:"Свободен", symbol:"✓", cost:0},
  {label:"Перенесу", symbol:"↔", cost:1},
  {label:"Крайний случай", symbol:"!", cost:3},
  {label:"Не знаю", symbol:"?", cost:5},
  {label:"Занят", symbol:"×", cost:10}
];
export const STATUS_ORDER = [5, 3, 2, 4, 1, 0];

export function dayIndex(iso) {
  if (typeof iso !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return NaN;
  const timestamp = Date.parse(iso + "T00:00:00Z");
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== iso) return NaN;
  return (timestamp - epoch) / DAY_MS;
}

export function dateISO(day) {
  return new Date(epoch + day * DAY_MS).toISOString().slice(0, 10);
}

export function todayMSK(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone:"Europe/Moscow", year:"numeric", month:"2-digit", day:"2-digit"
  }).format(now);
}

export function clampDay(day) {
  return Math.min(TOTAL_DAYS - 1, Math.max(0, day));
}

export function currentPeriod(mode, today = todayMSK()) {
  const day = dayIndex(today);
  const date = new Date(epoch + day * DAY_MS);
  if (mode === "week") {
    const monday = day - (date.getUTCDay() + 6) % 7;
    return [clampDay(monday), clampDay(monday + 6)];
  }
  const first = dayIndex(today.slice(0, 8) + "01");
  const next = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1));
  return [clampDay(first), clampDay((next.getTime() - epoch) / DAY_MS - 1)];
}

export function readRange(url) {
  const from = url.searchParams.get("from");
  const to = url.searchParams.get("to");
  if (from === null && to === null) return {start:0, end:LEGACY_CELLS - 1};
  const first = dayIndex(from);
  const last = dayIndex(to);
  if (!Number.isInteger(first) || !Number.isInteger(last) ||
      first < 0 || last >= TOTAL_DAYS || first > last) return null;
  return {start:first * 24, end:(last + 1) * 24 - 1};
}

export function validateWrite(input, today = todayMSK()) {
  const {cells, status, confirmedPastDate} = input ?? {};
  if (!Number.isInteger(status) || status < 0 || status > 5 ||
      !Array.isArray(cells) || !cells.length || cells.length > MAX_WRITE_CELLS ||
      cells.some(cell => !Number.isInteger(cell) || cell < 0 || cell >= TOTAL_CELLS)) {
    return {status:400, error:"Проверьте диапазон и статус."};
  }
  if (cells.some(cell => Math.floor(cell / 24) < dayIndex(today)) && confirmedPastDate !== today) {
    return {status:409, error:"Дата уже прошла", today};
  }
  return null;
}

export function statusAt(marks, person, cell) {
  const hour = cell % 24;
  return marks[person]?.[cell] ?? (hour < 10 || hour === 23 ? 5 : 0);
}

export function validDuration(minutes) {
  return Number.isInteger(minutes) && minutes >= 1 && minutes <= 1440;
}

export function summarize(marks, peopleCount, start, minutes) {
  if (!validDuration(minutes) || !Number.isInteger(start) || start < 0 ||
      start + Math.ceil(minutes / 60) > TOTAL_CELLS) return null;
  const slots = Array.from({length:peopleCount}, (_, person) =>
    Array.from({length:Math.ceil(minutes / 60)}, (_, hour) => statusAt(marks, person, start + hour)));
  const answers = slots.map(hours => hours.reduce((worst, status) =>
    STATUSES[worst].cost >= STATUSES[status].cost ? worst : status, 1));
  const present = new Set(slots.flat());
  return {
    start, minutes, slots, answers, present,
    tone:STATUS_ORDER.find(status => present.has(status)) ?? 0,
    free:answers.filter(status => status === 1).length,
    pending:answers.filter(status => status === 0 || status === 4).length,
    cost:answers.reduce((sum, status) => sum + STATUSES[status].cost, 0)
  };
}

export function groupCount(summary, filters) {
  return summary.slots.filter(hours => hours.every(status =>
    status === 1 || status === 2 && filters.moves || status === 3 && filters.lastResort)).length;
}

export function bestWindows(marks, peopleCount, firstDay, lastDay, minutes, filters, today = todayMSK()) {
  if (!validDuration(minutes)) return [];
  const windows = [];
  const first = Math.max(firstDay, dayIndex(today), 0) * 24;
  const end = Math.min((lastDay + 1) * 24, TOTAL_CELLS);
  for (let start = first; start + Math.ceil(minutes / 60) <= end; start++) {
    const summary = summarize(marks, peopleCount, start, minutes);
    if (!summary.present.has(5) && (filters.moves || !summary.present.has(2)) &&
        (filters.lastResort || !summary.present.has(3)) && (filters.pending || !summary.pending)) {
      windows.push(summary);
    }
  }
  return windows.sort((a, b) => a.pending - b.pending || b.free - a.free || a.cost - b.cost || a.start - b.start);
}
