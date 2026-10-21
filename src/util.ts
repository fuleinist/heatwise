// Shared helpers. Zero runtime dependencies.

export function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

export function clamp01(n: number): number {
  return clamp(n, 0, 1);
}

export function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

// Format degrees. Integer values print without decimals ("38 °C").
export function fmtC(n: number): string {
  return `${round1(n)} °C`;
}

export function fmtScore(n: number): string {
  return n.toFixed(2);
}

// Dates are plain YYYY-MM-DD strings. All math runs in UTC to avoid DST steps.
export function parseDate(iso: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) throw new Error(`bad date: ${iso}`);
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
}

export function formatDate(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function isDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  return formatDate(parseDate(s)) === s;
}

export function addDays(iso: string, n: number): string {
  const d = parseDate(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return formatDate(d);
}

// The home-local date, from a UTC instant and the location's UTC offset.
export function localDateISO(utcOffsetSeconds: number, now: Date = new Date()): string {
  return formatDate(new Date(now.getTime() + utcOffsetSeconds * 1000));
}

// "2026-10-22T14:00" -> "14:00".
export function timeOfDay(isoTime: string): string {
  const m = /T(\d{2}:\d{2})/.exec(isoTime);
  return m ? m[1] : isoTime;
}

// "2026-10-22T14:00" -> "2026-10-22".
export function dateOf(isoTime: string): string {
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(isoTime);
  return m ? m[1] : isoTime;
}

// "HH:MM" -> minutes since midnight. Returns null for bad input.
export function parseHhMm(s: string): number | null {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(s);
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

export function minutesToHhMm(min: number): string {
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}