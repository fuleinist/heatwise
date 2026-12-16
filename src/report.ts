// Text renderers for the console.

import type { BlackoutPlan } from './blackout.js';
import type { HeatReport } from './heat.js';
import type { DayPlan, Plan, PlanPhase } from './plan.js';

export interface RenderOptions {
  name?: string;
}

export const PHASE_LABELS: Record<PlanPhase, string> = {
  prepare: 'Get ready',
  during: 'During the heat',
  evening: 'Evening',
};

function titleFor(report: HeatReport, opts: RenderOptions): string {
  const name = opts.name ?? 'Home';
  return `${name} (${report.home.timezone})`;
}

export function renderRiskText(report: HeatReport, opts: RenderOptions = {}): string {
  const lines: string[] = [];
  lines.push(`Heat risk — ${titleFor(report, opts)}`);
  lines.push(
    `Today: ${report.today}. Thresholds: hot day ${report.dayTempC} °C, hot night ${report.nightTempC} °C.`,
  );
  lines.push('');
  for (const d of report.days) {
    const marker = d.date === report.today ? '*' : ' ';
    const level = d.level.padEnd(8);
    const reasons = d.reasons.length ? d.reasons.join('; ') : 'no stress';
    lines.push(`${marker} ${d.date}  ${level} ${d.score.toFixed(2)}  ${reasons}`);
  }
  lines.push('');
  lines.push(`* = today. Relief: ${report.reliefDate ?? 'no cool change in the window'}.`);
  return lines.join('\n');
}

export function renderPlanText(plan: Plan, opts: RenderOptions = {}): string {
  const lines: string[] = [];
  lines.push(`Heatwise plan — ${opts.name ?? 'Home'} (${plan.home.timezone})`);
  lines.push(
    `Today: ${plan.today}. Relief: ${plan.reliefDate ?? 'no cool change in the window'}.`,
  );
  if (plan.days.length === 0) {
    lines.push('');
    lines.push('No upcoming days in the forecast. Run "heatwise fetch --force".');
    return lines.join('\n');
  }
  for (const day of plan.days) {
    lines.push('');
    lines.push(`== ${day.date} — ${day.headline} ==`);
    for (const phase of ['prepare', 'during', 'evening'] as PlanPhase[]) {
      const actions = day.actions.filter((a) => a.phase === phase);
      if (actions.length === 0) continue;
      lines.push(`  ${PHASE_LABELS[phase]}:`);
      for (const a of actions) lines.push(`    - ${a.text}`);
    }
    if (day.checkIns.length) {
      lines.push('  Check-ins:');
      for (const t of day.checkIns) {
        lines.push(`    - ${t.time}  ${t.name} (${t.reason})`);
      }
    }
    if (day.notes.length) {
      lines.push('  Notes:');
      for (const n of day.notes) lines.push(`    - ${n}`);
    }
  }
  return lines.join('\n');
}

export function dayLine(day: DayPlan): string {
  return `${day.date} — ${day.headline}`;
}

export function renderBlackoutText(plan: BlackoutPlan, opts: RenderOptions = {}): string {
  const lines: string[] = [];
  lines.push(`Blackout cooling plan — ${opts.name ?? 'Home'} (${plan.home.timezone})`);
  const hourWord = plan.hours === 1 ? 'hour' : 'hours';
  lines.push(
    `Now ${plan.now}. Window ${plan.hours} ${hourWord} to ${plan.end}. Indoor ${plan.indoorC} °C.`,
  );
  lines.push(plan.headline);
  lines.push('');
  for (const b of plan.blocks) {
    const action = b.action.padEnd(9);
    lines.push(`  ${b.from}–${b.to}  ${action}  ${b.minC}–${b.maxC} °C  ${b.text}`);
  }
  lines.push('');
  lines.push('Actions:');
  for (const a of plan.actions) {
    lines.push(`  - ${a}`);
  }
  lines.push('');
  if (plan.coolingCentre) {
    const c = plan.coolingCentre;
    const addr = c.address ? `, ${c.address}` : '';
    lines.push(`Cooling centre: ${c.name} (${c.distanceKm} km away)${addr}.`);
  } else {
    lines.push('Cooling centre: none loaded.');
  }
  if (plan.assumptions.length) {
    lines.push('');
    lines.push('Notes:');
    for (const note of plan.assumptions) {
      lines.push(`  - ${note}`);
    }
  }
  return lines.join('\n');
}