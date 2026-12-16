// Config load, validation, and the init template.

import { readFileSync } from 'node:fs';
import { parseHhMm } from './util.js';
import { HEAT_FLAGS, unknownFlags } from './flags.js';

export interface PersonConfig {
  id: string;
  name: string;
  age?: number;
  flags?: string[];
}

export interface ContactConfig extends PersonConfig {
  relationship?: string;
  phone?: string;
}

export interface BlackoutConfig {
  coolRoom?: string;
  indoorTempC?: number;
  centresFile?: string;
}

export interface HeatwiseConfig {
  version: number;
  dataDir: string;
  home: { name?: string; latitude: number; longitude: number };
  household: PersonConfig[];
  contacts: ContactConfig[];
  pets: string[];
  thresholds: { dayTempC: number; nightTempC: number };
  plan: { days: number; checkInWindows: [string, string] };
  notify: { server: string; topic: string };
  blackout?: BlackoutConfig;
}

export interface ValidationResult {
  errors: string[];
  warnings: string[];
}

export class ConfigError extends Error {}

export const DEFAULTS = {
  dayTempC: 32,
  nightTempC: 20,
  days: 7,
  checkInWindows: ['09:00', '19:00'] as [string, string],
  dataDir: 'data',
  notifyServer: 'https://ntfy.sh',
};

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function checkRange(v: unknown, lo: number, hi: number, name: string, errors: string[]): void {
  if (v === undefined) return;
  if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) {
    errors.push(`${name} must be a number from ${lo} to ${hi}`);
  }
}

function validatePeople(
  list: unknown[],
  where: string,
  errors: string[],
  warnings: string[],
): void {
  const seen = new Set<string>();
  list.forEach((p, i) => {
    const at = `${where}[${i}]`;
    if (!isObject(p)) {
      errors.push(`${at} must be an object`);
      return;
    }
    if (typeof p.id !== 'string' || p.id.trim() === '') {
      errors.push(`${at}.id must be a non-empty string`);
    } else if (seen.has(p.id)) {
      errors.push(`${at}.id "${p.id}" is a duplicate`);
    } else {
      seen.add(p.id);
    }
    if (typeof p.name !== 'string' || p.name.trim() === '') {
      errors.push(`${at}.name must be a non-empty string`);
    }
    if (
      p.age !== undefined &&
      (typeof p.age !== 'number' || !Number.isInteger(p.age) || p.age < 0 || p.age > 120)
    ) {
      errors.push(`${at}.age must be an integer from 0 to 120`);
    }
    if (p.flags !== undefined) {
      if (!Array.isArray(p.flags)) {
        errors.push(`${at}.flags must be an array`);
      } else {
        const bad = unknownFlags(p.flags);
        if (bad.length) {
          errors.push(
            `${at}.flags has unknown value(s): ${bad.join(', ')}. Valid flags: ${HEAT_FLAGS.join(', ')}`,
          );
        }
        if (where === 'household' && p.flags.includes('lives-alone')) {
          warnings.push(`${at}: "lives-alone" fits contacts better than household members`);
        }
      }
    }
  });
}

export function validateConfig(raw: unknown): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!isObject(raw)) {
    errors.push('config must be a JSON object');
    return { errors, warnings };
  }

  if (raw.version !== 1) errors.push('version must be 1');

  if (raw.dataDir !== undefined && (typeof raw.dataDir !== 'string' || raw.dataDir.trim() === '')) {
    errors.push('dataDir must be a non-empty string');
  }

  const home = raw.home;
  if (!isObject(home)) {
    errors.push('home object is required');
  } else {
    if (
      typeof home.latitude !== 'number' ||
      !Number.isFinite(home.latitude) ||
      home.latitude < -90 ||
      home.latitude > 90
    ) {
      errors.push('home.latitude must be a number from -90 to 90');
    }
    if (
      typeof home.longitude !== 'number' ||
      !Number.isFinite(home.longitude) ||
      home.longitude < -180 ||
      home.longitude > 180
    ) {
      errors.push('home.longitude must be a number from -180 to 180');
    }
    if (home.name !== undefined && typeof home.name !== 'string') {
      errors.push('home.name must be a string');
    }
  }

  const household = raw.household;
  if (!Array.isArray(household) || household.length === 0) {
    errors.push('household must list at least one member');
  } else {
    validatePeople(household, 'household', errors, warnings);
  }

  const contacts = raw.contacts;
  if (contacts !== undefined) {
    if (!Array.isArray(contacts)) {
      errors.push('contacts must be an array');
    } else {
      validatePeople(contacts, 'contacts', errors, warnings);
    }
  }

  const pets = raw.pets;
  if (pets !== undefined) {
    if (!Array.isArray(pets) || pets.some((p) => typeof p !== 'string' || p.trim() === '')) {
      errors.push('pets must be an array of names');
    }
  }

  const th = raw.thresholds;
  if (th !== undefined) {
    if (!isObject(th)) {
      errors.push('thresholds must be an object');
    } else {
      checkRange(th.dayTempC, 20, 50, 'thresholds.dayTempC', errors);
      checkRange(th.nightTempC, 10, 35, 'thresholds.nightTempC', errors);
    }
  }

  const plan = raw.plan;
  if (plan !== undefined) {
    if (!isObject(plan)) {
      errors.push('plan must be an object');
    } else {
      if (
        plan.days !== undefined &&
        (typeof plan.days !== 'number' ||
          !Number.isInteger(plan.days) ||
          plan.days < 1 ||
          plan.days > 14)
      ) {
        errors.push('plan.days must be an integer from 1 to 14');
      }
      const w = plan.checkInWindows;
      if (w !== undefined) {
        if (
          !Array.isArray(w) ||
          w.length !== 2 ||
          w.some((x) => typeof x !== 'string' || parseHhMm(x) === null)
        ) {
          errors.push('plan.checkInWindows must hold two "HH:MM" times');
        } else if (
          (parseHhMm(w[0] as string) as number) >= (parseHhMm(w[1] as string) as number)
        ) {
          warnings.push('plan.checkInWindows: the morning window should come first');
        }
      }
    }
  }

  const notify = raw.notify;
  if (notify !== undefined) {
    if (!isObject(notify)) {
      errors.push('notify must be an object');
    } else {
      if (
        notify.server !== undefined &&
        (typeof notify.server !== 'string' || !/^https?:\/\//.test(notify.server))
      ) {
        errors.push('notify.server must start with http:// or https://');
      }
      if (notify.topic !== undefined && typeof notify.topic !== 'string') {
        errors.push('notify.topic must be a string');
      }
      if (notify.topic === undefined || notify.topic === '') {
        warnings.push('notify.topic is empty: notifications are off');
      }
    }
  }

  const blackout = raw.blackout;
  if (blackout !== undefined) {
    if (!isObject(blackout)) {
      errors.push('blackout must be an object');
    } else {
      if (
        blackout.coolRoom !== undefined &&
        (typeof blackout.coolRoom !== 'string' || blackout.coolRoom.trim() === '')
      ) {
        errors.push('blackout.coolRoom must be a non-empty string');
      }
      checkRange(blackout.indoorTempC, 10, 50, 'blackout.indoorTempC', errors);
      if (
        blackout.centresFile !== undefined &&
        (typeof blackout.centresFile !== 'string' || blackout.centresFile.trim() === '')
      ) {
        errors.push('blackout.centresFile must be a non-empty string');
      }
    }
  }

  return { errors, warnings };
}

export function normalizeConfig(raw: Record<string, unknown>): HeatwiseConfig {
  const home = (isObject(raw.home) ? raw.home : {}) as Record<string, unknown>;
  const th = (isObject(raw.thresholds) ? raw.thresholds : {}) as Record<string, unknown>;
  const plan = (isObject(raw.plan) ? raw.plan : {}) as Record<string, unknown>;
  const notify = (isObject(raw.notify) ? raw.notify : {}) as Record<string, unknown>;
  const blackoutRaw = (isObject(raw.blackout) ? raw.blackout : {}) as Record<string, unknown>;
  const blackout: BlackoutConfig = {};
  if (typeof blackoutRaw.coolRoom === 'string' && blackoutRaw.coolRoom.trim() !== '') {
    blackout.coolRoom = blackoutRaw.coolRoom;
  }
  if (
    typeof blackoutRaw.indoorTempC === 'number' &&
    Number.isFinite(blackoutRaw.indoorTempC) &&
    blackoutRaw.indoorTempC >= 10 &&
    blackoutRaw.indoorTempC <= 50
  ) {
    blackout.indoorTempC = blackoutRaw.indoorTempC;
  }
  if (typeof blackoutRaw.centresFile === 'string' && blackoutRaw.centresFile.trim() !== '') {
    blackout.centresFile = blackoutRaw.centresFile;
  }
  const windows =
    Array.isArray(plan.checkInWindows) && plan.checkInWindows.length === 2
      ? ([String(plan.checkInWindows[0]), String(plan.checkInWindows[1])] as [string, string])
      : DEFAULTS.checkInWindows;

  return {
    version: 1,
    dataDir:
      typeof raw.dataDir === 'string' && raw.dataDir.trim() !== '' ? raw.dataDir : DEFAULTS.dataDir,
    home: {
      name: typeof home.name === 'string' ? home.name : undefined,
      latitude: home.latitude as number,
      longitude: home.longitude as number,
    },
    household: Array.isArray(raw.household) ? (raw.household as PersonConfig[]) : [],
    contacts: Array.isArray(raw.contacts) ? (raw.contacts as ContactConfig[]) : [],
    pets: Array.isArray(raw.pets) ? (raw.pets as string[]) : [],
    thresholds: {
      dayTempC: typeof th.dayTempC === 'number' ? th.dayTempC : DEFAULTS.dayTempC,
      nightTempC: typeof th.nightTempC === 'number' ? th.nightTempC : DEFAULTS.nightTempC,
    },
    plan: {
      days: typeof plan.days === 'number' ? plan.days : DEFAULTS.days,
      checkInWindows: windows,
    },
    notify: {
      server: typeof notify.server === 'string' ? notify.server : DEFAULTS.notifyServer,
      topic: typeof notify.topic === 'string' ? notify.topic : '',
    },
    blackout,
  };
}

export interface LoadedConfig {
  config: HeatwiseConfig;
  warnings: string[];
}

export function loadConfig(path: string): LoadedConfig {
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    throw new ConfigError(`cannot read config: ${path}`);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    throw new ConfigError(`config is not valid JSON: ${(err as Error).message}`);
  }
  const { errors, warnings } = validateConfig(raw);
  if (errors.length) {
    throw new ConfigError(`config has ${errors.length} error(s):\n- ${errors.join('\n- ')}`);
  }
  return { config: normalizeConfig(raw as Record<string, unknown>), warnings };
}

export function templateConfig(): string {
  const cfg = {
    version: 1,
    dataDir: 'data',
    home: { name: 'Home', latitude: -33.73, longitude: 151.05 },
    household: [{ id: 'you', name: 'You', flags: [] }],
    contacts: [],
    pets: [],
    thresholds: { dayTempC: 32, nightTempC: 20 },
    plan: { days: 7, checkInWindows: ['09:00', '19:00'] },
    notify: { server: 'https://ntfy.sh', topic: '' },
  };
  return JSON.stringify(cfg, null, 2) + '\n';
}