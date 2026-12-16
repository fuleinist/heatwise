# heatwise

A household heatwave action planner.
It turns free forecast data into a day-by-day plan for families and neighbours.
Reminders prompt check-ins on people at risk.

No API keys. No runtime dependencies. Runs offline after one fetch, or with `demo`.

## What it does

- Reads free Open-Meteo data: daily temperatures, apparent temperatures, and humidity, plus an hourly series.
- Scores heat risk per day from day heat, night heat, and heatwave duration.
- Detects heatwave runs of three or more stressed days.
- Builds a day-by-day plan: get ready, during the heat, and evening actions.
- Personalises notes from household and contact risk flags.
- Schedules neighbour check-ins on hot days and logs the outcomes.
- Exports a printable plan sheet (HTML), a Markdown plan, and a CSV risk table.
- Sends reminders through ntfy.

## Requirements

- Node.js 20 or later.
- No API keys. The data service is free and open.

## Install and build

```sh
npm install
npm run build
npm test
```

Use the CLI from the repository:

```sh
node dist/src/cli.js --help
```

Or install the command globally:

```sh
npm install -g .
heatwise --help
```

## Quick start

```sh
node dist/src/cli.js init       # writes a template heatwise.json
node dist/src/cli.js validate   # checks the config
node dist/src/cli.js fetch      # downloads the forecast
node dist/src/cli.js risk       # prints the day-by-day risk table
node dist/src/cli.js plan       # prints the day-by-day plan
```

Edit `heatwise.json` first. Set the home location, the household, and any contacts.
Give each person an `id` and a `name`. Add `flags` so the plan can tailor its notes.

## Example output

```
Heat risk — Cherrybrook (Australia/Sydney)
Today: 2026-10-22. Thresholds: hot day 32 °C, hot night 20 °C.

* 2026-10-22  low      0.05  no stress
  2026-10-25  high     0.45  daytime heat (feels 32.1 °C)
  2026-10-26  low      0.00  no stress

* = today. Relief: 2026-10-26.
```

```
== 2026-10-25 — High heat risk: feels 32.1 °C by day, night min 18.6 °C. ==
  Get ready:
    - Close blinds and curtains before 09:00. Keep the sun out.
    - Charge phones and power banks.
  During the heat:
    - Drink water every hour. Do not wait for thirst.
    - Hottest hours near 13:00–17:00. Stay inside then.
  Evening:
    - Open up when the outside air cools (19:00 or later).
  Check-ins:
    - 09:00  Ted (older adult, lives alone)
    - 19:00  Ted (older adult, lives alone)
```

Add `--json` for machine-readable output.

## Commands

### init

Writes a template `heatwise.json`. Refuses to overwrite without `--force`.

### validate

Checks the config file. Prints problems and warnings. Exit code 3 on errors.

### fetch

Downloads 3 past days and 7 forecast days of daily and hourly values.
Values go into `data/cache/forecast.json`.

### risk

Shows the day-by-day risk table: level, score, and reasons.
The `*` marks today. Uses the cache. Run `fetch` first.

### plan

Shows the action plan for the next days (default 7).
Use `--days <n>` (1-14) to change the length.

### blackout

Plans cooling during a heatwave power cut using the cached hourly forecast.
See [Blackout mode](#blackout-mode) below for options and the cooling centres file.

### check

Records a check-in, or lists the log.

```sh
node dist/src/cli.js check --due                          # who is due today
node dist/src/cli.js check --contact ted --status ok      # log a check
node dist/src/cli.js check --contact ted --status need-help --note "needs a fan"
node dist/src/cli.js check --list                         # the full log
```

Give `--status ok`, `need-help`, or `unreachable`. The time defaults to now.
Use `--time` and `--date` to record a check for another moment.
A check counts for the morning or the evening half of the day, by its time.

### export

Writes the plan as Markdown or HTML, or the risk table as CSV.

```sh
node dist/src/cli.js export                          # data/export/plan-<today>.md
node dist/src/cli.js export --format html            # data/export/plan-<today>.html
node dist/src/cli.js export --format csv             # data/export/risk-<today>.csv
node dist/src/cli.js export --out my-plan.html --format html
```

CSV columns: `date,level,score,at_max_c,t_min_c,hot_day,hot_night,run_day,check_ins`.

The HTML page is self-contained and print-ready. No external assets. No JavaScript.

### notify

Sends one ntfy message for today.

```sh
node dist/src/cli.js notify --dry-run   # prints the message, sends nothing
node dist/src/cli.js notify             # sends through ntfy
```

Set `notify.topic` in the config first. `notify.server` defaults to `https://ntfy.sh`.

### demo

Runs fully offline with a bundled heatwave scenario.

```sh
node dist/src/cli.js demo
```

## Blackout mode

When the power goes out during a heatwave, `heatwise blackout` uses the cached hourly forecast to decide when to keep the house shut and when to open up for cross-ventilation.

```sh
node dist/src/cli.js blackout --offline
node dist/src/cli.js blackout --offline --indoor 29 --hours 8
node dist/src/cli.js blackout --offline --centres examples/cooling-centres.example.json
node dist/src/cli.js blackout --offline --json
```

Options:

- `--indoor <C>` — current indoor temperature reading (10–50, default 28 °C, or `blackout.indoorTempC` in config).
- `--hours <n>` — forecast hours to cover (1–12, default 6).
- `--centres <file>` — path to a cooling centres JSON file. Defaults to `blackout.centresFile` in config, then `data/cooling-centres.json`. An explicit `--centres` path must exist and be valid; a missing default file is fine.

Example output:

```
Blackout cooling plan — Home (Australia/Sydney)
Now 18:00. Window 6 hours to 00:00. Indoor 28 °C.
Keep the house shut until 22:00.

  18:00–22:00  shut       27–31.2 °C  Close windows, blinds and curtains. Stay in the coolest room.
  22:00–00:00  ventilate  24–25.4 °C  Open windows and doors. Pull cool air through.

Actions:
  - 18:00–22:00: Close windows, blinds and curtains. Stay in the coolest room.
  - 22:00–00:00: Open windows and doors. Pull cool air through.
  - If the room stays above 32 °C, go to Parramatta Library (Phive) (15.1 km away).

Cooling centre: Parramatta Library (Phive) (15.1 km away), 5 Parramatta Square, Parramatta NSW 2150.
```

Cooling centres file format (`version: 1`):

```json
{
  "version": 1,
  "source": "Local council cool centres list",
  "updated": "2025-10-21",
  "centres": [
    {
      "id": "parramatta-library",
      "name": "Parramatta Library (Phive)",
      "address": "5 Parramatta Square, Parramatta NSW 2150",
      "latitude": -33.8159855,
      "longitude": 151.0042487
    }
  ]
}
```

Required fields per centre: `id` (unique non-empty string), `name`, `latitude` (-90..90), and `longitude` (-180..180). Optional string fields: `address`, `phone`, `hours`, `source`.

Source note: the sample list in `examples/cooling-centres.example.json` is drawn from the WentWest Western Sydney Cool Centres list (dated 21 October 2025), with coordinates from OpenStreetMap Nominatim (ODbL).

## How the model works

- Day score: `(atMax − 26) / 14`, capped to 0..1. It reaches 1 at 40 °C.
- Night score: `(tMin − 14) / 10`, capped to 0..1. It reaches 1 at 24 °C.
- Score = 0.55 × day score + 0.45 × night score, plus a duration bonus.
- The bonus adds 0.05 per prior day of a heatwave, up to 0.15.
- Levels: low < 0.25, moderate < 0.45, high < 0.65, severe < 0.85, extreme otherwise.
- A hot day is `atMax ≥ 32 °C` (configurable). A hot night is `tMin ≥ 20 °C`.
- A heatwave run is three or more stressed days in a row.
- Hourly windows: the hot window counts hours where `at ≥ 30 °C`.
  The evening window is the first hour at or after 19:00 where `t < 24 °C`.
- Relief is the first low day after a stressed stretch.

## Check-ins

- Contacts with at least one risk flag get a morning check on moderate days or higher.
- High days and above add an evening check.
- Check-in windows come from `plan.checkInWindows` (default 09:00 and 19:00).
- Logged checks are appended to `data/checkins.jsonl`.

## Flag vocabulary

Use these flags on household members and contacts:
`elderly`, `infant`, `pregnant`, `chronic`, `medication`, `mobility`,
`outdoor-work`, `lives-alone`.

Each flag adds a plain-language note to hot days. For example, `elderly` adds
"Watch for confusion and dizziness. Check twice today."

## Data source

Open-Meteo forecast API, no key required: `https://api.open-meteo.com/v1/forecast`.

- Daily variables: `temperature_2m_max`, `temperature_2m_min`,
  `apparent_temperature_max`, `apparent_temperature_min`, `relative_humidity_2m_mean`.
- Hourly variables: `temperature_2m`, `apparent_temperature`, `relative_humidity_2m`.
- Times are local to the home (`timezone=auto`).
- The tool fetches 3 past days and 7 forecast days. It stays inside the free tier.

## Data files

- `data/cache/forecast.json` — forecast cache with its fetch time
- `data/checkins.jsonl` — check-in log, one JSON object per line

The `data/` directory and `heatwise.json` are gitignored.

## Exit codes

- 0: success
- 1: runtime error (missing cache, refused overwrite)
- 2: usage error (bad flags or command)
- 3: config error

## Scheduled checks

Run `fetch` and `notify` from cron or a scheduler. Example, daily at 06:00:

```sh
node dist/src/cli.js fetch && node dist/src/cli.js notify
```

## Safety note

heatwise gives general planning help. It is not medical advice.
In an emergency, call 000 in Australia. For health advice, call healthdirect on
1800 022 222 (Australia).

## Status

v0.1.0. The specification is in SPEC.md. Built spec-first on the DSH harness.

## License

MIT