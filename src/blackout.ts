// Grid-down (blackout) cooling plan and cooling centre lookup. Zero runtime dependencies.

import { readFileSync } from 'node:fs';
import { formatDate, minutesToHhMm, parseHhMm, round1, timeOfDay } from './util.js';
import type { RiskLevel } from './heat.js';
import type { Forecast } from './weather.js';

export const BLACKOUT_HOURS_DEFAULT = 6;
export const BLACKOUT_INDOOR_DEFAULT = 28;
export const VENTILATE_MARGIN_C = 2;

export interface CoolingCentre {
  id: string;
  name: string;
  address?: string;
  latitude: number;
  longitude: number;
  phone?: string;
  hours?: string;
  source?: string;
}

export interface CoolingCentresFile {
  version: 1;
  source?: string;
  updated?: string;
  centres: CoolingCentre[];
}

export interface CentreHit {
  id: string;
  name: string;
  address?: string;
  distanceKm: number;
  phone?: string;
  hours?: string;
  source?: string;
}

export type BlackoutAction = 'ventilate' | 'shut';

export interface BlackoutBlock {
  from: string;
  to: string;
  action: BlackoutAction;
  minC: number;
  maxC: number;
  text: string;
}

export interface BlackoutOptions {
  now: Date;
  indoorC?: number;
  hours?: number;
  level?: RiskLevel | null;
  dayTempC?: number;
  coolRoom?: string;
  centres?: CoolingCentre[] | null;
  centresPath?: string | null;
}

export interface BlackoutPlan {
  home: { latitude: number; longitude: number; timezone: string };
  date: string;
  now: string;
  end: string;
  hours: number;
  indoorC: number;
  level: RiskLevel | null;
  headline: string;
  blocks: BlackoutBlock[];
  actions: string[];
  coolRoom: string;
  coolingCentre: CentreHit | null;
  assumptions: string[];
}

const EARTH_RADIUS_KM = 6371;

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function optionalString(
  obj: Record<string, unknown>,
  key: string,
  where: string,
): string | undefined {
  const v = obj[key];
  if (v === undefined) return undefined;
  if (typeof v !== 'string') {
    throw new Error(`bad cooling centres file: ${where}.${key} must be a string`);
  }
  return v;
}

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number): number => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function parseCoolingCentres(raw: unknown): CoolingCentresFile {
  if (!isObject(raw)) {
    throw new Error('bad cooling centres file: expected a JSON object');
  }
  if (raw.version !== 1) {
    throw new Error('bad cooling centres file: version must be 1');
  }
  const source = optionalString(raw, 'source', 'root');
  const updated = optionalString(raw, 'updated', 'root');

  if (!Array.isArray(raw.centres)) {
    throw new Error('bad cooling centres file: centres must be an array');
  }

  const seen = new Set<string>();
  const centres: CoolingCentre[] = [];

  for (let i = 0; i < raw.centres.length; i++) {
    const item = raw.centres[i];
    const where = `centres[${i}]`;
    if (!isObject(item)) {
      throw new Error(`bad cooling centres file: ${where} must be an object`);
    }
    if (typeof item.id !== 'string' || item.id.trim() === '') {
      throw new Error(`bad cooling centres file: ${where}.id must be a non-empty string`);
    }
    if (seen.has(item.id)) {
      throw new Error(`bad cooling centres file: duplicate id "${item.id}"`);
    }
    seen.add(item.id);

    if (typeof item.name !== 'string' || item.name.trim() === '') {
      throw new Error(`bad cooling centres file: ${where}.name must be a non-empty string`);
    }
    if (
      typeof item.latitude !== 'number' ||
      !Number.isFinite(item.latitude) ||
      item.latitude < -90 ||
      item.latitude > 90
    ) {
      throw new Error(`bad cooling centres file: ${where}.latitude must be from -90 to 90`);
    }
    if (
      typeof item.longitude !== 'number' ||
      !Number.isFinite(item.longitude) ||
      item.longitude < -180 ||
      item.longitude > 180
    ) {
      throw new Error(`bad cooling centres file: ${where}.longitude must be from -180 to 180`);
    }

    const address = optionalString(item, 'address', where);
    const phone = optionalString(item, 'phone', where);
    const hours = optionalString(item, 'hours', where);
    const itemSource = optionalString(item, 'source', where);

    const entry: CoolingCentre = {
      id: item.id,
      name: item.name,
      latitude: item.latitude,
      longitude: item.longitude,
    };
    if (address !== undefined) entry.address = address;
    if (phone !== undefined) entry.phone = phone;
    if (hours !== undefined) entry.hours = hours;
    if (itemSource !== undefined) entry.source = itemSource;
    centres.push(entry);
  }

  const file: CoolingCentresFile = { version: 1, centres };
  if (source !== undefined) file.source = source;
  if (updated !== undefined) file.updated = updated;
  return file;
}

export function loadCoolingCentres(path: string): CoolingCentresFile {
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    throw new Error(`cannot read cooling centres file: ${path}`);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    throw new Error(`bad cooling centres file: ${(err as Error).message}`);
  }
  return parseCoolingCentres(raw);
}

export function nearestCentre(
  centres: CoolingCentre[],
  latitude: number,
  longitude: number,
): CentreHit | null {
  if (centres.length === 0) return null;
  let best = centres[0];
  let bestDist = haversineKm(latitude, longitude, best.latitude, best.longitude);
  for (let i = 1; i < centres.length; i++) {
    const c = centres[i];
    const d = haversineKm(latitude, longitude, c.latitude, c.longitude);
    if (d < bestDist) {
      best = c;
      bestDist = d;
    }
  }
  const hit: CentreHit = {
    id: best.id,
    name: best.name,
    distanceKm: round1(bestDist),
  };
  if (best.address !== undefined) hit.address = best.address;
  if (best.phone !== undefined) hit.phone = best.phone;
  if (best.hours !== undefined) hit.hours = best.hours;
  if (best.source !== undefined) hit.source = best.source;
  return hit;
}

function nextHour(hhmm: string): string {
  const min = parseHhMm(hhmm) ?? 0;
  return minutesToHhMm((min + 60) % (24 * 60));
}

function textForAction(action: BlackoutAction, coolRoom: string): string {
  return action === 'ventilate'
    ? 'Open windows and doors. Pull cool air through.'
    : `Close windows, blinds and curtains. Stay in ${coolRoom}.`;
}

export function buildBlackoutPlan(forecast: Forecast, opts: BlackoutOptions): BlackoutPlan {
  const requestedHours = opts.hours ?? BLACKOUT_HOURS_DEFAULT;
  const indoorC = opts.indoorC ?? BLACKOUT_INDOOR_DEFAULT;
  const dayTempC = opts.dayTempC ?? 32;
  const coolRoom = (opts.coolRoom ?? '').trim() || 'the coolest room';

  const local = new Date(opts.now.getTime() + forecast.utcOffsetSeconds * 1000);
  const date = formatDate(local);
  const now = minutesToHhMm(local.getUTCHours() * 60 + local.getUTCMinutes());
  const startIso = `${date}T${String(local.getUTCHours()).padStart(2, '0')}:00`;

  const selected: Array<{ hhmm: string; temp: number; action: BlackoutAction }> = [];
  for (let i = 0; i < forecast.hourly.time.length && selected.length < requestedHours; i++) {
    const tIso = forecast.hourly.time[i];
    if (tIso < startIso) continue;
    const temp = forecast.hourly.temperature_2m[i];
    const action: BlackoutAction =
      temp <= indoorC - VENTILATE_MARGIN_C ? 'ventilate' : 'shut';
    selected.push({ hhmm: timeOfDay(tIso), temp, action });
  }

  if (selected.length === 0) {
    throw new Error('no hourly forecast covers this window. Run "heatwise fetch".');
  }

  const blocks: BlackoutBlock[] = [];
  for (const item of selected) {
    const prev = blocks[blocks.length - 1];
    if (prev && prev.action === item.action) {
      prev.to = nextHour(item.hhmm);
      prev.minC = round1(Math.min(prev.minC, item.temp));
      prev.maxC = round1(Math.max(prev.maxC, item.temp));
    } else {
      const t = round1(item.temp);
      blocks.push({
        from: item.hhmm,
        to: nextHour(item.hhmm),
        action: item.action,
        minC: t,
        maxC: t,
        text: textForAction(item.action, coolRoom),
      });
    }
  }

  const end = blocks[blocks.length - 1].to;
  const level = opts.level ?? null;
  const first = blocks[0];
  const headline =
    first.action === 'shut'
      ? `Keep the house shut until ${first.to}.`
      : 'Open the house and let cool air in.';

  const coolingCentre = opts.centres
    ? nearestCentre(opts.centres, forecast.latitude, forecast.longitude)
    : null;

  const actions: string[] = [];
  for (const block of blocks.slice(0, 2)) {
    actions.push(`${block.from}–${block.to}: ${block.text}`);
  }
  if (coolingCentre) {
    actions.push(
      `If the room stays above ${dayTempC} °C, go to ${coolingCentre.name} (${coolingCentre.distanceKm} km away).`,
    );
  } else {
    actions.push(
      `If the room stays above ${dayTempC} °C, go to the nearest air-conditioned public place.`,
    );
  }

  const assumptions: string[] = [];
  if (opts.indoorC === undefined) {
    assumptions.push(`No indoor reading given. The plan assumes ${indoorC} °C.`);
  } else {
    assumptions.push(`Indoor reading: ${indoorC} °C.`);
  }
  if (opts.centres == null && opts.centresPath) {
    assumptions.push(`No cooling centre file at ${opts.centresPath}.`);
  }
  assumptions.push(
    'The plan compares the forecast air temperature with the indoor reading. It does not model your home.',
  );

  return {
    home: {
      latitude: forecast.latitude,
      longitude: forecast.longitude,
      timezone: forecast.timezone,
    },
    date,
    now,
    end,
    hours: selected.length,
    indoorC,
    level,
    headline,
    blocks,
    actions,
    coolRoom,
    coolingCentre,
    assumptions,
  };
}
