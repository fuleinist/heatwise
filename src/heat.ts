// The heat risk model. Pure functions over forecast data.

import { clamp01, fmtC, localDateISO, round2, timeOfDay } from './util.js';
import type { Forecast } from './weather.js';

export const LEVELS = ['low', 'moderate', 'high', 'severe', 'extreme'] as const;
export type RiskLevel = (typeof LEVELS)[number];

export const DAY_TEMP_DEFAULT = 32;
export const NIGHT_TEMP_DEFAULT = 20;
export const RUN_MIN_DAYS = 3;
export const HOT_WINDOW_AT_C = 30;
export const COOL_EVENING_T_C = 24;
export const COOL_EVENING_FROM = '19:00';

export interface HeatOptions {
  dayTempC?: number;
  nightTempC?: number;
  today?: string;
}

export interface HourWindow {
  start: string;
  end: string;
}

export interface DayHeat {
  date: string;
  tMax: number;
  tMin: number;
  atMax: number;
  atMin: number;
  rhMean: number;
  dayScore: number;
  nightScore: number;
  score: number;
  level: RiskLevel;
  hotDay: boolean;
  hotNight: boolean;
  runDay: number | null;
  runLength: number | null;
  hotWindow: HourWindow | null;
  coolEvening: string | null;
  hoursOver30: number;
  reasons: string[];
}

export interface HeatReport {
  home: { latitude: number; longitude: number; timezone: string };
  today: string;
  dayTempC: number;
  nightTempC: number;
  days: DayHeat[];
  reliefDate: string | null;
}

export function levelForScore(score: number): RiskLevel {
  if (score < 0.25) return 'low';
  if (score < 0.45) return 'moderate';
  if (score < 0.65) return 'high';
  if (score < 0.85) return 'severe';
  return 'extreme';
}

export function levelRank(level: RiskLevel): number {
  return LEVELS.indexOf(level);
}

export function isAtLeast(level: RiskLevel, min: RiskLevel): boolean {
  return levelRank(level) >= levelRank(min);
}

interface HourlySlice {
  times: string[];
  t: number[];
  at: number[];
}

function hourlyForDate(f: Forecast, date: string): HourlySlice {
  const times: string[] = [];
  const t: number[] = [];
  const at: number[] = [];
  for (let i = 0; i < f.hourly.time.length; i++) {
    if (!f.hourly.time[i].startsWith(date)) continue;
    times.push(timeOfDay(f.hourly.time[i]));
    t.push(f.hourly.temperature_2m[i]);
    at.push(f.hourly.apparent_temperature[i]);
  }
  return { times, t, at };
}

function hotWindow(slice: HourlySlice): HourWindow | null {
  let start = -1;
  let end = -1;
  for (let i = 0; i < slice.at.length; i++) {
    if (slice.at[i] >= HOT_WINDOW_AT_C) {
      if (start === -1) start = i;
      end = i;
    }
  }
  return start === -1 ? null : { start: slice.times[start], end: slice.times[end] };
}

function coolEvening(slice: HourlySlice): string | null {
  for (let i = 0; i < slice.times.length; i++) {
    if (slice.times[i] >= COOL_EVENING_FROM && slice.t[i] < COOL_EVENING_T_C) {
      return slice.times[i];
    }
  }
  return null;
}

function hoursOver(slice: HourlySlice, limit: number): number {
  return slice.at.filter((v) => v >= limit).length;
}

function assignRuns(days: DayHeat[]): void {
  let start = -1;
  for (let i = 0; i <= days.length; i++) {
    const stressed = i < days.length && (days[i].hotDay || days[i].hotNight);
    if (stressed && start === -1) start = i;
    if (!stressed && start !== -1) {
      const len = i - start;
      if (len >= RUN_MIN_DAYS) {
        for (let j = start; j < i; j++) {
          days[j].runDay = j - start + 1;
          days[j].runLength = len;
        }
      }
      start = -1;
    }
  }
}

function reasonsFor(day: DayHeat): string[] {
  const out: string[] = [];
  if (day.hotDay) out.push(`daytime heat (feels ${fmtC(day.atMax)})`);
  if (day.hotNight) out.push(`hot night (min ${fmtC(day.tMin)})`);
  if (day.runDay !== null && day.runDay >= 2) out.push(`day ${day.runDay} of a heat streak`);
  return out;
}

function findRelief(days: DayHeat[], today: string): string | null {
  let seenStress = false;
  for (const day of days) {
    if (day.date < today) continue;
    if (day.level !== 'low') {
      seenStress = true;
      continue;
    }
    if (seenStress) return day.date;
  }
  return null;
}

export function buildHeatReport(forecast: Forecast, opts: HeatOptions = {}): HeatReport {
  const dayTempC = opts.dayTempC ?? DAY_TEMP_DEFAULT;
  const nightTempC = opts.nightTempC ?? NIGHT_TEMP_DEFAULT;
  const today = opts.today ?? localDateISO(forecast.utcOffsetSeconds);

  const days: DayHeat[] = [];
  for (let i = 0; i < forecast.daily.time.length; i++) {
    const date = forecast.daily.time[i];
    const tMax = forecast.daily.temperature_2m_max[i];
    const tMin = forecast.daily.temperature_2m_min[i];
    const atMax = forecast.daily.apparent_temperature_max[i];
    const atMin = forecast.daily.apparent_temperature_min[i];
    const rhMean = forecast.daily.relative_humidity_2m_mean[i];
    const slice = hourlyForDate(forecast, date);
    days.push({
      date,
      tMax,
      tMin,
      atMax,
      atMin,
      rhMean,
      dayScore: clamp01((atMax - 26) / 14),
      nightScore: clamp01((tMin - 14) / 10),
      score: 0,
      level: 'low',
      hotDay: atMax >= dayTempC,
      hotNight: tMin >= nightTempC,
      runDay: null,
      runLength: null,
      hotWindow: hotWindow(slice),
      coolEvening: coolEvening(slice),
      hoursOver30: hoursOver(slice, HOT_WINDOW_AT_C),
      reasons: [],
    });
  }

  assignRuns(days);

  for (const day of days) {
    const bonus = day.runDay !== null ? Math.min(0.15, 0.05 * (day.runDay - 1)) : 0;
    const score = round2(clamp01(day.dayScore * 0.55 + day.nightScore * 0.45 + bonus));
    day.score = score;
    day.level = levelForScore(score);
    day.reasons = reasonsFor(day);
  }

  return {
    home: {
      latitude: forecast.latitude,
      longitude: forecast.longitude,
      timezone: forecast.timezone,
    },
    today,
    dayTempC,
    nightTempC,
    days,
    reliefDate: findRelief(days, today),
  };
}