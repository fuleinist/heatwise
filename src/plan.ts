// Day-by-day plan builder.

import type { CheckInEntry } from './checkins.js';
import type { HeatwiseConfig } from './config.js';
import type { DayHeat, HeatReport, RiskLevel } from './heat.js';
import { isAtLeast } from './heat.js';
import { FLAG_LABELS, FLAG_NOTES, flagLabels, isHeatFlag, personHasRisk } from './flags.js';
import { fmtC, parseHhMm } from './util.js';

export type PlanPhase = 'prepare' | 'during' | 'evening';

export interface PlanAction {
  phase: PlanPhase;
  text: string;
}

export interface CheckInTask {
  contactId: string;
  name: string;
  time: string;
  reason: string;
}

export interface DayPlan {
  date: string;
  level: RiskLevel;
  headline: string;
  actions: PlanAction[];
  notes: string[];
  checkIns: CheckInTask[];
}

export interface Plan {
  home: { latitude: number; longitude: number; timezone: string };
  today: string;
  days: DayPlan[];
  reliefDate: string | null;
}

export interface PlanOptions {
  days?: number;
}

const LEVEL_WORDS: Record<RiskLevel, string> = {
  low: 'Low',
  moderate: 'Moderate',
  high: 'High',
  severe: 'Severe',
  extreme: 'Extreme',
};

function headlineForDay(day: DayHeat, reliefDate: string | null): string {
  const relief = reliefDate === day.date ? ' Cool change arrives.' : '';
  if (day.level === 'low') {
    return `Low heat risk: no action needed. Feels ${fmtC(day.atMax)} by day.${relief}`;
  }
  const bits = [`${LEVEL_WORDS[day.level]} heat risk: feels ${fmtC(day.atMax)} by day, night min ${fmtC(day.tMin)}.`];
  if (day.runDay !== null && day.runDay >= 2) {
    bits.push(`Streak day ${day.runDay} of ${day.runLength}.`);
  } else if (day.runDay === 1 && day.runLength !== null && day.runLength >= 3) {
    bits.push(`Heat streak starts (${day.runLength} days ahead).`);
  }
  if (reliefDate === day.date) bits.push('Cool change arrives.');
  return bits.join(' ');
}

function actionsForDay(day: DayHeat, config: HeatwiseConfig, reliefDate: string | null): PlanAction[] {
  const out: PlanAction[] = [];
  const add = (phase: PlanPhase, text: string): void => {
    out.push({ phase, text });
  };
  const level = day.level;

  if (isAtLeast(level, 'moderate')) {
    add('prepare', 'Close blinds and curtains before 09:00. Keep the sun out.');
    add('prepare', 'Do heavy chores early. Rest in the afternoon.');
    add('during', 'Drink water every hour. Do not wait for thirst.');
    if (day.coolEvening) {
      add('evening', `Open up when the outside air cools (${day.coolEvening} or later).`);
    }
  }
  if (isAtLeast(level, 'high')) {
    add('prepare', 'Charge phones and power banks.');
    add('prepare', 'Freeze water bottles and cold packs tonight.');
    add('during', 'Use fans and damp cloths. Cool the neck and wrists.');
    if (config.pets.length) {
      add('during', `Keep pets in the cool room. Refill their water. (${config.pets.join(', ')})`);
    }
    add('evening', 'Take a cool shower before bed.');
  }
  if (isAtLeast(level, 'severe')) {
    add('prepare', 'Set up the cool room: the coolest room at home.');
    add('prepare', 'Check the outage plan. Keep torches and batteries ready.');
    add('during', 'Wet towels and cool showers help. Rest in the coolest spot.');
    add('during', 'If you feel dizzy or weak, act at once. Call for help.');
    add('evening', 'Keep the cool room shut for tomorrow.');
  }
  if (isAtLeast(level, 'extreme')) {
    add('prepare', 'Treat today as an emergency. Stay calm and follow the plan.');
    add('during', 'Stay inside 11:00–17:00. Avoid direct sun and hot cars.');
    add('during', 'In an emergency call 000. Health advice: healthdirect 1800 022 222.');
  }
  if (day.hotWindow && isAtLeast(level, 'high')) {
    add('during', `Hottest hours near ${day.hotWindow.start}–${day.hotWindow.end}. Stay inside then.`);
  }
  if (reliefDate === day.date) {
    add('evening', 'The cool change arrives. Open the house when it does.');
  }
  return out;
}

function notesForDay(day: DayHeat, config: HeatwiseConfig): string[] {
  const out: string[] = [];
  if (!isAtLeast(day.level, 'moderate')) return out;
  for (const person of [...config.household, ...config.contacts]) {
    for (const flag of person.flags ?? []) {
      if (!isHeatFlag(flag)) continue;
      out.push(`${person.name} (${FLAG_LABELS[flag]}): ${FLAG_NOTES[flag]}`);
    }
  }
  if (config.pets.length) {
    out.push(
      `Pets (${config.pets.join(', ')}): never leave them in a hot car. Shade and water at all times.`,
    );
  }
  return out;
}

function checkInTasksForDay(day: DayHeat, config: HeatwiseConfig): CheckInTask[] {
  const out: CheckInTask[] = [];
  const [morning, evening] = config.plan.checkInWindows;
  const times: string[] = [];
  if (isAtLeast(day.level, 'moderate')) times.push(morning);
  if (isAtLeast(day.level, 'high')) times.push(evening);
  if (times.length === 0) return out;
  for (const contact of config.contacts) {
    if (!personHasRisk(contact)) continue;
    for (const time of times) {
      const labels = flagLabels(contact.flags);
      out.push({
        contactId: contact.id,
        name: contact.name,
        time,
        reason: labels.length ? labels.join(', ') : 'check-in',
      });
    }
  }
  return out;
}

export function buildPlan(report: HeatReport, config: HeatwiseConfig, opts: PlanOptions = {}): Plan {
  const count = opts.days ?? config.plan.days;
  const upcoming = report.days.filter((d) => d.date >= report.today).slice(0, count);
  const days: DayPlan[] = upcoming.map((day) => ({
    date: day.date,
    level: day.level,
    headline: headlineForDay(day, report.reliefDate),
    actions: actionsForDay(day, config, report.reliefDate),
    notes: notesForDay(day, config),
    checkIns: checkInTasksForDay(day, config),
  }));
  return {
    home: report.home,
    today: report.today,
    days,
    reliefDate: report.reliefDate,
  };
}

// A check counts for the half of the day when it is logged.
function halfOf(time: string): 'am' | 'pm' {
  const min = parseHhMm(time) ?? 0;
  return min < 13 * 60 ? 'am' : 'pm';
}

export function missingCheckIns(day: DayPlan, entries: CheckInEntry[]): CheckInTask[] {
  return day.checkIns.filter((t) => {
    const half = halfOf(t.time);
    return !entries.some(
      (e) => e.date === day.date && e.contactId === t.contactId && halfOf(e.time) === half,
    );
  });
}

export function dueCheckInsForToday(plan: Plan, entries: CheckInEntry[]): CheckInTask[] {
  const today = plan.days.find((d) => d.date === plan.today);
  return today ? missingCheckIns(today, entries) : [];
}