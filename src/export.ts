// Markdown, HTML, and CSV exports.

import type { HeatReport, RiskLevel } from './heat.js';
import type { DayPlan, Plan, PlanPhase } from './plan.js';
import { PHASE_LABELS } from './report.js';
import { escapeHtml } from './util.js';

export interface ExportOptions {
  name?: string;
}

const DISCLAIMER =
  'General planning help, not medical advice. In an emergency call 000 (AU).';

function homeTitle(plan: Plan, opts: ExportOptions): string {
  return opts.name ?? 'Home';
}

export function renderPlanMarkdown(plan: Plan, opts: ExportOptions = {}): string {
  const lines: string[] = [];
  lines.push('# Heatwise plan');
  lines.push('');
  lines.push(
    `${homeTitle(plan, opts)} — today ${plan.today}. Relief: ${plan.reliefDate ?? 'no cool change in the window'}.`,
  );
  for (const day of plan.days) {
    lines.push('');
    lines.push(`## ${day.date} — ${day.headline}`);
    for (const phase of ['prepare', 'during', 'evening'] as PlanPhase[]) {
      const actions = day.actions.filter((a) => a.phase === phase);
      if (actions.length === 0) continue;
      lines.push('');
      lines.push(`**${PHASE_LABELS[phase]}**`);
      lines.push('');
      for (const a of actions) lines.push(`- ${a.text}`);
    }
    if (day.checkIns.length) {
      lines.push('');
      lines.push('**Check-ins**');
      lines.push('');
      for (const t of day.checkIns) lines.push(`- ${t.time} — ${t.name} (${t.reason})`);
    }
    if (day.notes.length) {
      lines.push('');
      lines.push('**Notes**');
      lines.push('');
      for (const n of day.notes) lines.push(`- ${n}`);
    }
  }
  lines.push('');
  lines.push('---');
  lines.push('');
  lines.push(DISCLAIMER);
  return lines.join('\n');
}

const LEVEL_CLASS: Record<RiskLevel, string> = {
  low: 'day-low',
  moderate: 'day-moderate',
  high: 'day-high',
  severe: 'day-severe',
  extreme: 'day-extreme',
};

function htmlList(items: string[]): string {
  if (items.length === 0) return '';
  return `<ul>${items.map((t) => `<li>${escapeHtml(t)}</li>`).join('')}</ul>`;
}

function htmlDay(day: DayPlan): string {
  const parts: string[] = [];
  parts.push(`<section class="day ${LEVEL_CLASS[day.level]}">`);
  parts.push(
    `<h2>${escapeHtml(day.date)} <span class="badge">${escapeHtml(day.level)}</span></h2>`,
  );
  parts.push(`<p class="headline">${escapeHtml(day.headline)}</p>`);
  for (const phase of ['prepare', 'during', 'evening'] as PlanPhase[]) {
    const actions = day.actions.filter((a) => a.phase === phase).map((a) => a.text);
    if (actions.length === 0) continue;
    parts.push(`<h3>${escapeHtml(PHASE_LABELS[phase])}</h3>`);
    parts.push(htmlList(actions));
  }
  if (day.checkIns.length) {
    parts.push('<h3>Check-ins</h3>');
    parts.push(htmlList(day.checkIns.map((t) => `${t.time} — ${t.name} (${t.reason})`)));
  }
  if (day.notes.length) {
    parts.push('<h3>Notes</h3>');
    parts.push(htmlList(day.notes));
  }
  parts.push('</section>');
  return parts.join('\n');
}

const HTML_CSS = `
:root { color-scheme: light; }
body { font: 16px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; margin: 0 auto; padding: 24px; max-width: 760px; color: #1c1c1c; }
h1 { font-size: 1.5rem; margin: 0 0 4px; }
.sub { color: #555; margin: 0 0 20px; }
.day { border: 1px solid #ddd; border-left: 6px solid #999; border-radius: 8px; padding: 14px 16px; margin: 0 0 14px; page-break-inside: avoid; }
.day-low { border-left-color: #9e9e9e; }
.day-moderate { border-left-color: #e8a13c; }
.day-high { border-left-color: #e2601e; }
.day-severe { border-left-color: #c62828; }
.day-extreme { border-left-color: #7b1fa2; }
.badge { font-size: .8rem; text-transform: uppercase; letter-spacing: .04em; background: #eee; border-radius: 999px; padding: 2px 8px; margin-left: 8px; vertical-align: middle; }
h2 { font-size: 1.1rem; margin: 0 0 6px; }
.headline { margin: 0 0 10px; }
h3 { font-size: .95rem; margin: 10px 0 4px; }
ul { margin: 0 0 6px 22px; padding: 0; }
li { margin: 0 0 3px; }
footer { color: #666; font-size: .85rem; margin-top: 18px; }
@media print { body { padding: 0; } .day { border-color: #bbb; } }
`.trim();

export function renderPlanHtml(plan: Plan, opts: ExportOptions = {}): string {
  const title = `Heatwise plan — ${plan.today}`;
  const parts: string[] = [];
  parts.push('<!doctype html>');
  parts.push('<html lang="en">');
  parts.push('<head>');
  parts.push('<meta charset="utf-8">');
  parts.push('<meta name="viewport" content="width=device-width, initial-scale=1">');
  parts.push(`<title>${escapeHtml(title)}</title>`);
  parts.push(`<style>${HTML_CSS}</style>`);
  parts.push('</head>');
  parts.push('<body>');
  parts.push('<h1>Heatwise plan</h1>');
  parts.push(
    `<p class="sub">${escapeHtml(homeTitle(plan, opts))} — today ${escapeHtml(plan.today)}. ` +
      `Relief: ${escapeHtml(plan.reliefDate ?? 'no cool change in the window')}.</p>`,
  );
  if (plan.days.length === 0) {
    parts.push('<p>No upcoming days in the forecast.</p>');
  }
  for (const day of plan.days) parts.push(htmlDay(day));
  parts.push(`<footer>${escapeHtml(DISCLAIMER)}</footer>`);
  parts.push('</body>');
  parts.push('</html>');
  return parts.join('\n');
}

function csvField(v: string): string {
  return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

export function renderRiskCsv(report: HeatReport, plan?: Plan): string {
  const rows: string[] = [];
  rows.push('date,level,score,at_max_c,t_min_c,hot_day,hot_night,run_day,check_ins');
  for (const d of report.days) {
    const dayPlan = plan?.days.find((p) => p.date === d.date);
    rows.push(
      [
        d.date,
        d.level,
        d.score.toFixed(2),
        String(d.atMax),
        String(d.tMin),
        d.hotDay ? 'true' : 'false',
        d.hotNight ? 'true' : 'false',
        d.runDay === null ? '' : String(d.runDay),
        String(dayPlan ? dayPlan.checkIns.length : 0),
      ]
        .map(csvField)
        .join(','),
    );
  }
  return rows.join('\n');
}