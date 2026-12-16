// The heatwise command line interface.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { loadConfig, templateConfig, validateConfig, ConfigError } from './config.js';
import type { HeatwiseConfig, LoadedConfig } from './config.js';
import { buildHeatReport } from './heat.js';
import type { HeatReport } from './heat.js';
import { buildPlan, dueCheckInsForToday, missingCheckIns } from './plan.js';
import type { Plan } from './plan.js';
import {
  appendCheckIn,
  checkinsPath,
  isCheckInStatus,
  loadCheckIns,
  nextCheckInId,
} from './checkins.js';
import type { CheckInEntry } from './checkins.js';
import { buildBlackoutPlan, loadCoolingCentres } from './blackout.js';
import { renderBlackoutText, renderPlanText, renderRiskText } from './report.js';
import { renderPlanHtml, renderPlanMarkdown, renderRiskCsv } from './export.js';
import { buildNotifyMessage, sendNotify } from './notify.js';
import { runDemo } from './demo.js';
import { ensureForecast } from './pipeline.js';
import type { ForecastCache } from './weather.js';
import { isDate, localDateISO, minutesToHhMm, parseHhMm } from './util.js';

const VERSION = '0.1.0';

const USAGE = `heatwise — household heatwave action planner

Usage: heatwise <command> [options]

Commands:
  init       Write a template heatwise.json
  validate   Check the config for errors and warnings
  fetch      Download the Open-Meteo forecast into the cache
  risk       Show the day-by-day heat risk table
  plan       Show the day-by-day action plan
  blackout   Plan cooling when the power is out
  check      Log a check-in, or list the log (--list, --due)
  export     Write the plan as Markdown, HTML, or CSV
  notify     Send an ntfy reminder for today
  demo       Run offline with bundled sample data

Options:
  --config <file>   Config file (default heatwise.json)
  --json            Print JSON instead of text
  --offline         Use only the cached forecast
  --force           Refetch, or overwrite files
  --now <ISO>       Treat this time as "now"
  --days <n>        Days to plan (1-14)
  --indoor <C>      Indoor temperature reading (default 28)
  --hours <n>       Hours to cover (1-12, default 6)
  --centres <file>  Cooling centres JSON file
  --date <date>     Day for a check-in (YYYY-MM-DD)
  --format <fmt>    Export format: md, html, csv
  --out <file>      Output file for export
  --contact <id>    Contact id for a check-in
  --status <s>      Check-in result: ok, need-help, unreachable
  --time <HH:MM>    Check-in time (default: now)
  --note <text>     Check-in note
  --list            List the check-in log
  --due             List check-ins due today
  --dry-run         Print the alert instead of sending
  -h, --help        Show this help
  -v, --version     Show the version`;

interface Options {
  config: string;
  json: boolean;
  offline: boolean;
  force: boolean;
  now?: string;
  days?: number;
  indoor?: number;
  hours?: number;
  centres?: string;
  date?: string;
  format?: string;
  out?: string;
  contact?: string;
  status?: string;
  time?: string;
  note?: string;
  list: boolean;
  due: boolean;
  dryRun: boolean;
  help: boolean;
  version: boolean;
}

function parseArgs(argv: string[]): { command: string | null; opts: Options; errors: string[] } {
  const opts: Options = {
    config: 'heatwise.json',
    json: false,
    offline: false,
    force: false,
    list: false,
    due: false,
    dryRun: false,
    help: false,
    version: false,
  };
  const errors: string[] = [];
  let command: string | null = null;
  const takesValue = new Set([
    'config',
    'now',
    'days',
    'indoor',
    'hours',
    'centres',
    'date',
    'format',
    'out',
    'contact',
    'status',
    'time',
    'note',
  ]);

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--') || (arg.startsWith('-') && arg.length === 2)) {
      let name = arg;
      let inline: string | undefined;
      const eq = arg.indexOf('=');
      if (arg.startsWith('--') && eq !== -1) {
        name = arg.slice(0, eq);
        inline = arg.slice(eq + 1);
      }
      switch (name) {
        case '-h':
        case '--help':
          opts.help = true;
          continue;
        case '-v':
        case '--version':
          opts.version = true;
          continue;
        case '--json':
          opts.json = true;
          continue;
        case '--offline':
          opts.offline = true;
          continue;
        case '--force':
          opts.force = true;
          continue;
        case '--list':
          opts.list = true;
          continue;
        case '--due':
          opts.due = true;
          continue;
        case '--dry-run':
          opts.dryRun = true;
          continue;
      }
      const key = name.replace(/^--?/, '');
      if (takesValue.has(key)) {
        const value = inline !== undefined ? inline : argv[++i];
        if (value === undefined) {
          errors.push(`${name} needs a value`);
          continue;
        }
        switch (key) {
          case 'config':
            opts.config = value;
            break;
          case 'now':
            if (Number.isNaN(Date.parse(value))) errors.push('--now must be an ISO date-time');
            else opts.now = value;
            break;
          case 'days': {
            const n = Number(value);
            if (!Number.isInteger(n) || n < 1 || n > 14) errors.push('--days must be an integer from 1 to 14');
            else opts.days = n;
            break;
          }
          case 'indoor': {
            const n = Number(value);
            if (value.trim() === '' || !Number.isFinite(n) || n < 10 || n > 50) {
              errors.push('--indoor must be a number from 10 to 50');
            } else {
              opts.indoor = n;
            }
            break;
          }
          case 'hours': {
            const n = Number(value);
            if (!Number.isInteger(n) || n < 1 || n > 12) {
              errors.push('--hours must be an integer from 1 to 12');
            } else {
              opts.hours = n;
            }
            break;
          }
          case 'centres':
            opts.centres = value;
            break;
          case 'date':
            if (!isDate(value)) errors.push('--date must be YYYY-MM-DD');
            else opts.date = value;
            break;
          case 'format':
            if (!['md', 'html', 'csv'].includes(value)) errors.push('--format must be md, html, or csv');
            else opts.format = value;
            break;
          case 'out':
            opts.out = value;
            break;
          case 'contact':
            opts.contact = value;
            break;
          case 'status':
            if (!isCheckInStatus(value)) errors.push('--status must be ok, need-help, or unreachable');
            else opts.status = value;
            break;
          case 'time':
            if (parseHhMm(value) === null) errors.push('--time must be HH:MM');
            else opts.time = value;
            break;
          case 'note':
            opts.note = value;
            break;
        }
        continue;
      }
      errors.push(`unknown option: ${name}`);
      continue;
    }
    if (command === null) command = arg;
    else errors.push(`unexpected argument: ${arg}`);
  }

  return { command, opts, errors };
}

interface Context {
  loaded: LoadedConfig;
  cache: ForecastCache;
  report: HeatReport;
  plan: Plan;
  entries: CheckInEntry[];
  now: Date;
}

async function context(opts: Options): Promise<Context> {
  const loaded = loadConfig(opts.config);
  const now = opts.now ? new Date(opts.now) : new Date();
  const ensured = await ensureForecast(loaded.config, {
    offline: opts.offline,
    force: opts.force,
    now,
  });
  const today = opts.now
    ? localDateISO(ensured.cache.forecast.utcOffsetSeconds, now)
    : undefined;
  const report = buildHeatReport(ensured.cache.forecast, {
    dayTempC: loaded.config.thresholds.dayTempC,
    nightTempC: loaded.config.thresholds.nightTempC,
    today,
  });
  const plan = buildPlan(report, loaded.config, { days: opts.days });
  const entries = loadCheckIns(checkinsPath(loaded.config.dataDir));
  return { loaded, cache: ensured.cache, report, plan, entries, now };
}

function homeName(config: HeatwiseConfig): string | undefined {
  return config.home.name;
}

function cmdInit(opts: Options): number {
  if (existsSync(opts.config) && !opts.force) {
    throw new Error(`${opts.config} already exists. Use --force to overwrite.`);
  }
  writeFileSync(opts.config, templateConfig(), 'utf8');
  console.log(`Wrote ${opts.config}. Edit it, then run "heatwise validate".`);
  return 0;
}

function cmdValidate(opts: Options): number {
  let text: string;
  try {
    text = readFileSync(opts.config, 'utf8');
  } catch {
    throw new Error(`cannot read config: ${opts.config}`);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    throw new Error(`config is not valid JSON: ${(err as Error).message}`);
  }
  const { errors, warnings } = validateConfig(raw);
  if (opts.json) {
    console.log(JSON.stringify({ ok: errors.length === 0, errors, warnings }, null, 2));
  } else {
    for (const w of warnings) console.log(`warning: ${w}`);
    for (const e of errors) console.log(`error: ${e}`);
    if (errors.length === 0) console.log(`OK: ${warnings.length} warning(s).`);
  }
  return errors.length === 0 ? 0 : 3;
}

async function cmdFetch(opts: Options): Promise<number> {
  const loaded = loadConfig(opts.config);
  const now = opts.now ? new Date(opts.now) : new Date();
  const ensured = await ensureForecast(loaded.config, { force: true, now });
  const f = ensured.cache.forecast;
  const first = f.daily.time[0];
  const last = f.daily.time[f.daily.time.length - 1];
  console.log(
    `Fetched ${f.daily.time.length} days (${first}..${last}) for ${f.timezone}. Saved the cache.`,
  );
  return 0;
}

async function cmdRisk(opts: Options): Promise<number> {
  const ctx = await context(opts);
  if (opts.json) console.log(JSON.stringify(ctx.report, null, 2));
  else console.log(renderRiskText(ctx.report, { name: homeName(ctx.loaded.config) }));
  return 0;
}

async function cmdPlan(opts: Options): Promise<number> {
  const ctx = await context(opts);
  if (opts.json) console.log(JSON.stringify(ctx.plan, null, 2));
  else console.log(renderPlanText(ctx.plan, { name: homeName(ctx.loaded.config) }));
  return 0;
}

async function cmdBlackout(opts: Options): Promise<number> {
  const ctx = await context(opts);
  const level = ctx.report.days.find((d) => d.date === ctx.report.today)?.level ?? null;
  const configCentres = ctx.loaded.config.blackout?.centresFile;
  const defaultCentres = join(ctx.loaded.config.dataDir, 'cooling-centres.json');
  const centresPath = opts.centres ?? configCentres ?? defaultCentres;

  let centres = null;
  if (opts.centres !== undefined) {
    centres = loadCoolingCentres(centresPath).centres;
  } else if (existsSync(centresPath)) {
    centres = loadCoolingCentres(centresPath).centres;
  }

  const plan = buildBlackoutPlan(ctx.cache.forecast, {
    now: ctx.now,
    indoorC: opts.indoor ?? ctx.loaded.config.blackout?.indoorTempC,
    hours: opts.hours,
    level,
    dayTempC: ctx.loaded.config.thresholds.dayTempC,
    coolRoom: ctx.loaded.config.blackout?.coolRoom,
    centres,
    centresPath,
  });

  if (opts.json) console.log(JSON.stringify(plan, null, 2));
  else console.log(renderBlackoutText(plan, { name: homeName(ctx.loaded.config) }));
  return 0;
}

function localTimeOf(instant: Date, utcOffsetSeconds: number): string {
  const shifted = new Date(instant.getTime() + utcOffsetSeconds * 1000);
  return minutesToHhMm(shifted.getUTCHours() * 60 + shifted.getUTCMinutes());
}

async function cmdCheck(opts: Options): Promise<number> {
  const ctx = await context(opts);

  if (opts.list) {
    if (ctx.entries.length === 0) console.log('No check-ins logged yet.');
    for (const e of ctx.entries) {
      const note = e.note ? ` — ${e.note}` : '';
      console.log(`${e.id}  ${e.date} ${e.time}  ${e.contactId}  ${e.status}${note}`);
    }
    const due = dueCheckInsForToday(ctx.plan, ctx.entries);
    console.log(due.length ? `Due today: ${due.map((t) => `${t.name} ${t.time}`).join(', ')}.` : 'No check-ins due today.');
    return 0;
  }

  if (opts.due) {
    const due = dueCheckInsForToday(ctx.plan, ctx.entries);
    if (due.length === 0) console.log('No check-ins due today.');
    for (const t of due) console.log(`${t.time}  ${t.name} (${t.reason})`);
    return 0;
  }

  if (!opts.contact) throw new Error('--contact is required to log a check-in');
  if (!opts.status) throw new Error('--status is required to log a check-in (ok, need-help, unreachable)');
  const status = opts.status;
  if (!isCheckInStatus(status)) throw new Error('--status must be ok, need-help, or unreachable');
  const contact = ctx.loaded.config.contacts.find((c) => c.id === opts.contact);
  if (!contact) {
    const ids = ctx.loaded.config.contacts.map((c) => c.id).join(', ') || 'none';
    throw new Error(`unknown contact: ${opts.contact} (known: ${ids})`);
  }
  const date = opts.date ?? ctx.report.today;
  const time = opts.time ?? localTimeOf(ctx.now, ctx.cache.forecast.utcOffsetSeconds);
  const entry: CheckInEntry = {
    id: nextCheckInId(ctx.entries, date),
    date,
    time,
    contactId: contact.id,
    status,
    loggedAt: ctx.now.toISOString(),
  };
  if (opts.note) entry.note = opts.note;
  appendCheckIn(checkinsPath(ctx.loaded.config.dataDir), entry);
  console.log(`Logged ${entry.id}: ${contact.name} — ${status} at ${time} on ${date}.`);
  const all = loadCheckIns(checkinsPath(ctx.loaded.config.dataDir));
  const todayDay = ctx.plan.days.find((d) => d.date === date);
  if (todayDay) {
    const remaining = missingCheckIns(todayDay, all);
    console.log(
      remaining.length
        ? `Still due: ${remaining.map((t) => `${t.name} ${t.time}`).join(', ')}.`
        : 'All check-ins done for that day.',
    );
  }
  return 0;
}

async function cmdExport(opts: Options): Promise<number> {
  const ctx = await context(opts);
  const format = opts.format ?? 'md';
  const content =
    format === 'html'
      ? renderPlanHtml(ctx.plan, { name: homeName(ctx.loaded.config) })
      : format === 'csv'
        ? renderRiskCsv(ctx.report, ctx.plan)
        : renderPlanMarkdown(ctx.plan, { name: homeName(ctx.loaded.config) });
  const base = format === 'csv' ? 'risk' : 'plan';
  const out = opts.out ?? join(ctx.loaded.config.dataDir, 'export', `${base}-${ctx.report.today}.${format}`);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, content + (format === 'csv' ? '\n' : format === 'md' ? '\n' : ''), 'utf8');
  console.log(`Wrote ${out} (${format}).`);
  return 0;
}

async function cmdNotify(opts: Options): Promise<number> {
  const ctx = await context(opts);
  const message = buildNotifyMessage(ctx.plan);
  if (opts.dryRun) {
    console.log('[dry-run] ntfy alert:');
    console.log(`Title: ${message.title}`);
    console.log(message.body);
    console.log(`Priority: ${message.priority}. Tags: ${message.tags.join(', ')}.`);
    return 0;
  }
  if (!ctx.loaded.config.notify.topic) {
    throw new Error('notify.topic is empty in the config. Add a topic, or use --dry-run.');
  }
  const res = await sendNotify(ctx.loaded.config.notify, message);
  if (!res.ok) throw new Error(`ntfy returned status ${res.status}`);
  console.log(`Sent to ${ctx.loaded.config.notify.server}/${ctx.loaded.config.notify.topic}.`);
  return 0;
}

function cmdDemo(opts: Options): number {
  const { config, report, plan } = runDemo();
  console.log(renderPlanText(plan, { name: config.home.name }));
  console.log('');
  console.log(renderRiskText(report, { name: config.home.name }));
  const out = join(config.dataDir, 'demo', 'plan.html');
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, renderPlanHtml(plan, { name: config.home.name }), 'utf8');
  console.log('');
  console.log(`Wrote ${out} (printable HTML). Demo used no network.`);
  return 0;
}

export async function main(argv: string[]): Promise<number> {
  const parsed = parseArgs(argv);
  const { command, opts, errors } = parsed;

  if (errors.length) {
    for (const e of errors) console.error(`heatwise: ${e}`);
    console.error('Run "heatwise -h" for usage.');
    return 2;
  }
  if (opts.version && !command) {
    console.log(`heatwise ${VERSION}`);
    return 0;
  }
  if (opts.help || command === 'help') {
    console.log(USAGE);
    return 0;
  }
  if (command === null) {
    console.log(USAGE);
    return 2;
  }

  try {
    switch (command) {
      case 'init':
        return cmdInit(opts);
      case 'validate':
        return cmdValidate(opts);
      case 'fetch':
        return await cmdFetch(opts);
      case 'risk':
        return await cmdRisk(opts);
      case 'plan':
        return await cmdPlan(opts);
      case 'blackout':
        return await cmdBlackout(opts);
      case 'check':
        return await cmdCheck(opts);
      case 'export':
        return await cmdExport(opts);
      case 'notify':
        return await cmdNotify(opts);
      case 'demo':
        return cmdDemo(opts);
      default:
        console.error(`heatwise: unknown command: ${command}`);
        console.error('Run "heatwise -h" for usage.');
        return 2;
    }
  } catch (err) {
    if (err instanceof ConfigError) {
      console.error(`heatwise: ${err.message}`);
      return 3;
    }
    console.error(`heatwise: ${(err as Error).message}`);
    return 1;
  }
}

const isMain = (() => {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return import.meta.url === pathToFileURL(entry).href;
  } catch {
    return false;
  }
})();

if (isMain) {
  main(process.argv.slice(2))
    .then((code) => {
      process.exitCode = code;
    })
    .catch((err: unknown) => {
      console.error(`heatwise: ${(err as Error).message}`);
      process.exitCode = 1;
    });
}