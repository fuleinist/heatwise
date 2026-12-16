# heatwise — SPEC (v0.1)

A household heatwave action planner.
It turns free forecast data into a day-by-day plan for families and neighbours.
Reminders prompt check-ins on people at risk.

Build date: 2026-10-22. Build harness: DSH (spec-first).

## Goals

- Score heat risk per day for a home location. Use day heat, night heat, and duration.
- Detect heatwave runs in the BOM style: three or more stressed days in a row.
- Build a day-by-day action plan. Include prepare, during, and evening actions.
- Personalise notes from household and contact risk flags.
- Schedule neighbour check-ins. Log the outcomes.
- Export a printable plan sheet (HTML), a Markdown plan, and a CSV risk table.
- Send reminders through ntfy.
- Zero runtime dependencies. Node >= 20.

## Non-goals (v1)

- Interactive web UI. An export command writes the printable page.
- Medical advice. heatwise gives general planning help only.
- Fine-grained indoor temperature modelling.
- Calendar (.ics) export. Planned for a later version.
- Phone call or SMS sending. ntfy is the reminder channel.

## Data sources (verified 2026-10-22)

Open-Meteo forecast API. No key required.

- Base URL: `https://api.open-meteo.com/v1/forecast`
- Daily variables: `temperature_2m_max`, `temperature_2m_min`, `apparent_temperature_max`, `apparent_temperature_min`, `relative_humidity_2m_mean`.
- Hourly variables: `temperature_2m`, `apparent_temperature`, `relative_humidity_2m`.
- `timezone=auto` returns local times for the home.
- `past_days=3` gives context for heat streaks. `forecast_days=7` powers the plan.
- Error responses use status 400 and `{"reason":"...","error":true}`. HTTP 200 responses hold the data.

heatwise fetches 3 past days + 7 forecast days.

## Risk model

Per day, from the daily values:

- `dayScore` = clamp01((atMax − 26) / 14). It reaches 1 at 40 °C.
- `nightScore` = clamp01((tMin − 14) / 10). It reaches 1 at 24 °C.
- `base` = 0.55 × dayScore + 0.45 × nightScore.
- `score` = clamp01(base + duration bonus). The bonus is 0.05 per prior heatwave day, capped at 0.15.

Levels: low < 0.25 ≤ moderate < 0.45 ≤ high < 0.65 ≤ severe < 0.85 ≤ extreme.

Stress flags per day:

- `hotDay` = atMax ≥ dayTempC (default 32).
- `hotNight` = tMin ≥ nightTempC (default 20).

Heatwave run: three or more consecutive days where `hotDay` or `hotNight` holds.
The run index (1-based) feeds the duration bonus.

Reasons: "daytime heat (feels 38 °C)", "hot night (min 25 °C)", "day 3 of a heat streak".

Relief: the first forecast day where the level drops below moderate.

## Hourly windows

From the hourly series for each day:

- `hotWindow`: first and last hour where at ≥ 30 °C.
- `coolEvening`: first hour at or after 19:00 where t < 24 °C (ventilation window).
- `hoursOver30`: count of hours where at ≥ 30 °C.

## Plan rules

Levels select actions. Lower levels show a subset.

- moderate: hydrate, close blinds at 09:00, shift exercise to early morning, light meals.
- high: add charge devices, cold packs, pets to the cool room, check-in 1×.
- severe: add check-in 2×, wet towels, plan the cool room, outage readiness.
- extreme: add "treat as emergency", health-line note, stay inside 11:00–17:00.

Flag notes (per person, when the flag applies):

- elderly: check twice. Watch for confusion and dizziness.
- infant: breastfeed more often. Never cover the pram. Cool baths help.
- pregnant: take care with long standing.
- chronic: keep medicines cool. Follow care plans.
- medication: some medicines raise heat risk. Ask a pharmacist.
- mobility: plan help for movement. Keep aids in the cool room.
- outdoor-work: shift tasks before 10:00. Take shade breaks.
- lives-alone: call on schedule. Confirm a helper can visit.

Check-ins: contacts with risk flags get a morning check (09:00) on moderate or
higher days, plus an evening check (19:00) on high or higher days.
Windows come from config (`plan.checkInWindows`).

## Commands

- `heatwise init` — write a template heatwise.json.
- `heatwise validate` — check the config. Print errors and warnings.
- `heatwise fetch` — download the forecast into the cache.
- `heatwise risk` — show the day-by-day risk table.
- `heatwise plan` — show the day-by-day plan. Include check-ins due.
- `heatwise blackout` — plan cooling when the power is out.
- `heatwise check` — record a check-in, or list the log and due list.
- `heatwise export` — write the plan as Markdown, HTML, or CSV.
- `heatwise notify` — send ntfy reminders for today.
- `heatwise demo` — run offline with bundled sample data.

Options: `--config <file>` (default heatwise.json), `--json`, `--offline`,
`--force`, `--now <ISO>`, `--days <n>`, `--date <YYYY-MM-DD>`,
`--format md|html|csv`, `--out <file>`, `--contact <id>`,
`--status ok|need-help|unreachable`, `--note <text>`, `--list`, `--due`,
`--dry-run`, `-h`, `-v`.

## Config keys (heatwise.json)

- `version`: 1.
- `dataDir`: directory for cache and log. Default "data".
- `home`: `name` (optional), `latitude`, `longitude`.
- `household[]`: `id`, `name`, `age` (optional), `flags[]` (optional).
- `contacts[]`: `id`, `name`, `relationship` (optional), `phone` (optional), `flags[]` (optional).
- `pets[]`: names (optional).
- `thresholds`: `dayTempC` (20–50, default 32), `nightTempC` (10–35, default 20).
- `plan`: `days` (1–14, default 7), `checkInWindows`: two "HH:MM" strings.
- `notify`: `server`, `topic`.
- `blackout` (optional): `coolRoom` (non-empty string), `indoorTempC` (10–50), `centresFile` (non-empty string).

Flag vocabulary: `elderly`, `infant`, `pregnant`, `chronic`, `medication`,
`mobility`, `outdoor-work`, `lives-alone`.

## Blackout mode

Grid-down cooling guidance for a heatwave power cut (`heatwise blackout`).

Rule:

- Window starts at the local hour of `now` (floored to `HH:00`) and selects up to `hours` hourly forecast entries (1–12, default 6).
- Indoor temperature defaults to `28 °C` (`--indoor`, else `blackout.indoorTempC`, else `28`).
- Per hour: `ventilate` when `temperature_2m <= indoorC - 2` (`VENTILATE_MARGIN_C = 2`), else `shut`.
- Adjacent hours with the same action merge into one block (`from`, `to` wrapped at midnight, `minC`, `maxC`, `text`).
- Actions list at most the first two blocks plus one cool-space fallback line keyed to `thresholds.dayTempC` (default 32 °C), naming the nearest cooling centre when loaded.
- The plan compares forecast air temperature against the indoor reading; it does not model the home.

Config keys (`blackout` object in `heatwise.json`, all optional):

- `coolRoom`: non-empty string (defaults to `"the coolest room"`).
- `indoorTempC`: finite number from 10 to 50.
- `centresFile`: non-empty string path to a cooling centres JSON file.

Cooling centres file (`version: 1`):

- Resolution order: `--centres <file>` (must exist and be valid; exit 1 on failure), then `blackout.centresFile`, then `<dataDir>/cooling-centres.json` (missing file allowed).
- Schema: `{ version: 1, source?, updated?, centres: [{ id, name, latitude, longitude, address?, phone?, hours?, source? }] }`.
- `id` and `name` must be non-empty strings, `id` must be unique, `latitude` in -90..90, `longitude` in -180..180, optional fields must be strings.
- Nearest centre uses great-circle haversine distance (Earth radius 6371 km) rounded to 1 decimal place.
- Sample file: `examples/cooling-centres.example.json`.

## Data files

- `data/cache/forecast.json` — cached forecast with its fetch time.
- `data/checkins.jsonl` — check-in log. One JSON object per line.

## Export formats

- Markdown: a plan sheet with one section per day. Print-ready.
- HTML: a self-contained printable page. No external assets. No JavaScript.
- CSV columns: `date,level,score,at_max_c,t_min_c,hot_day,hot_night,run_day,check_ins`.

## Acceptance criteria

- `npm run build` passes with TypeScript strict. No runtime dependencies.
- `npm test` passes. Tests run via `node --test "dist/test/**/*.test.js"`.
- `fetch`, `risk`, and `plan` work against live Open-Meteo for a Sydney home.
- `demo` works with no network.
- `export` writes a valid HTML page and a Markdown sheet.
- README shows install, build, and usage. Examples ship in `examples/`.
- Node >= 20.