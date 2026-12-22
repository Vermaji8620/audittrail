/** Date-only values (YYYY-MM-DD or UTC midnight) are calendar dates and are shown without time-zone shifting. */
function isCalendarDate(v: string | number) { return typeof v === "string" && (/^\d{4}-\d{2}-\d{2}$/.test(v) || v.endsWith("T00:00:00.000Z")); }
export function fmtDate(iso?: string | number | null, opts: Intl.DateTimeFormatOptions = { month: "short", day: "numeric", year: "numeric" }) {
  if (iso === undefined || iso === null || iso === "") return "—";
  return new Date(iso).toLocaleDateString("en-US", isCalendarDate(iso) ? { ...opts, timeZone: "UTC" } : opts);
}
export function fmtDateTime(iso?: string | number | null) {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
}
export function fmtRelative(iso?: string | number | null, now = Date.now()) {
  if (!iso) return "—";
  const d = (typeof iso === "number" ? iso : Date.parse(iso)) - now;
  const abs = Math.abs(d);
  const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  if (abs < 60000) return "just now";
  if (abs < 3600000) return rtf.format(Math.round(d / 60000), "minute");
  if (abs < 86400000) return rtf.format(Math.round(d / 3600000), "hour");
  if (abs < 30 * 86400000) return rtf.format(Math.round(d / 86400000), "day");
  return fmtDate(iso);
}
export function fmtNum(n: number | null | undefined, digits = 0) {
  if (n === null || n === undefined || Number.isNaN(n)) return "—";
  return n.toLocaleString("en-US", { maximumFractionDigits: digits, minimumFractionDigits: digits });
}
export function fmtPct(n: number | null | undefined, digits = 1) { return n === null || n === undefined ? "—" : `${fmtNum(n, digits)}%`; }
export function fmtBytes(n?: number) {
  if (!n) return "—";
  if (n < 1024) return `${n} B`;
  if (n < 1048576) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1048576).toFixed(1)} MB`;
}
export function daysBetween(a: string | number, b: string | number) { return Math.round(((typeof b === "number" ? b : Date.parse(b)) - (typeof a === "number" ? a : Date.parse(a))) / 86400000); }
export function plural(n: number, one: string, many = `${one}s`) { return `${fmtNum(n)} ${n === 1 ? one : many}`; }
export function isoDay(t: number | string = Date.now()) { return new Date(t).toISOString().slice(0, 10); }
