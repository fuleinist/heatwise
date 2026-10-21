// Check-in log. One JSON object per line (JSONL).

import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { isDate, parseHhMm } from './util.js';

export const CHECKIN_STATUSES = ['ok', 'need-help', 'unreachable'] as const;
export type CheckInStatus = (typeof CHECKIN_STATUSES)[number];

export interface CheckInEntry {
  id: string;
  date: string;
  time: string;
  contactId: string;
  status: CheckInStatus;
  note?: string;
  loggedAt: string;
}

export function checkinsPath(dataDir: string): string {
  return join(dataDir, 'checkins.jsonl');
}

export function isCheckInStatus(s: string): s is CheckInStatus {
  return (CHECKIN_STATUSES as readonly string[]).includes(s);
}

export function parseCheckIn(v: unknown): CheckInEntry | null {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  if (typeof o.id !== 'string' || o.id === '') return null;
  if (typeof o.date !== 'string' || !isDate(o.date)) return null;
  if (typeof o.time !== 'string' || parseHhMm(o.time) === null) return null;
  if (typeof o.contactId !== 'string' || o.contactId === '') return null;
  if (typeof o.status !== 'string' || !isCheckInStatus(o.status)) return null;
  if (o.note !== undefined && typeof o.note !== 'string') return null;
  if (typeof o.loggedAt !== 'string') return null;
  const entry: CheckInEntry = {
    id: o.id,
    date: o.date,
    time: o.time,
    contactId: o.contactId,
    status: o.status,
    loggedAt: o.loggedAt,
  };
  if (typeof o.note === 'string') entry.note = o.note;
  return entry;
}

export function loadCheckIns(path: string): CheckInEntry[] {
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    return [];
  }
  const out: CheckInEntry[] = [];
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const entry = parseCheckIn(JSON.parse(trimmed));
      if (entry) out.push(entry);
    } catch {
      // skip bad lines
    }
  }
  return out;
}

export function appendCheckIn(path: string, entry: CheckInEntry): void {
  mkdirSync(dirname(path), { recursive: true });
  appendFileSync(path, JSON.stringify(entry) + '\n', 'utf8');
}

export function checkInsOn(entries: CheckInEntry[], date: string): CheckInEntry[] {
  return entries.filter((e) => e.date === date);
}

// "c-20260112-3" style ids. The number restarts per day.
export function nextCheckInId(entries: CheckInEntry[], date: string): string {
  const prefix = `c-${date.replace(/-/g, '')}-`;
  let max = 0;
  for (const e of entries) {
    if (!e.id.startsWith(prefix)) continue;
    const n = Number(e.id.slice(prefix.length));
    if (Number.isFinite(n) && n > max) max = n;
  }
  return `${prefix}${max + 1}`;
}