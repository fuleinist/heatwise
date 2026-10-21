// ntfy reminders.

import type { Plan } from './plan.js';
import type { RiskLevel } from './heat.js';

export interface NotifyConfig {
  server: string;
  topic: string;
}

export interface NotifyMessage {
  title: string;
  body: string;
  priority: number;
  tags: string[];
}

export interface NotifyResult {
  ok: boolean;
  dryRun: boolean;
  status?: number;
}

const LEVEL_PRIORITY: Record<RiskLevel, number> = {
  low: 2,
  moderate: 3,
  high: 4,
  severe: 4,
  extreme: 5,
};

export function buildNotifyMessage(plan: Plan): NotifyMessage {
  const today = plan.days.find((d) => d.date === plan.today) ?? plan.days[0];
  if (!today) {
    return {
      title: 'Heatwise: no upcoming days',
      body: 'No forecast days to plan. Run heatwise fetch --force.',
      priority: 2,
      tags: ['thermometer'],
    };
  }
  const title = `Heatwise: ${today.date} — ${today.level} heat risk`;
  const lines: string[] = [today.headline];
  const actions = today.actions.slice(0, 3).map((a) => a.text);
  if (actions.length) lines.push(`Do: ${actions.join(' ')}`);
  if (today.checkIns.length) {
    const checks = today.checkIns.map((t) => `${t.name} ${t.time}`).join(', ');
    lines.push(`Check on: ${checks}.`);
  }
  if (plan.reliefDate) lines.push(`Relief: cool change due ${plan.reliefDate}.`);
  return {
    title,
    body: lines.join('\n'),
    priority: LEVEL_PRIORITY[today.level] ?? 3,
    tags: ['thermometer'],
  };
}

export async function sendNotify(
  config: NotifyConfig,
  message: NotifyMessage,
  opts: { dryRun?: boolean } = {},
): Promise<NotifyResult> {
  if (opts.dryRun) return { ok: true, dryRun: true };
  const url = config.server.replace(/\/+$/, '');
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      topic: config.topic,
      title: message.title,
      message: message.body,
      priority: message.priority,
      tags: message.tags,
    }),
  });
  return { ok: res.ok, dryRun: false, status: res.status };
}