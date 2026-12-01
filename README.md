# PSA Electric Car Monitor & Controller

Personal web app to monitor and control PSA/Stellantis electric cars (tested with a Peugeot e-208) and
**charge automatically only during off-peak ("vazio") hours** of the EDA — Electricidade dos Açores tariff
(tri-hourly, weekly cycle).

> Based on [**psa_car_controller**](https://github.com/flobz/psa_car_controller) by
> [**flobz**](https://github.com/flobz), the original author. All of the PSA integration (OAuth login, OTP code,
> remote commands over MQTT) builds on that project's reverse-engineering work. This version is a rewrite for
> personal use, with a new interface, a new architecture and tariff-driven automation. Many thanks to the
> author and all contributors of the original project.

## Features

### Cars and automation
- **Several cars** — every car of the same PSA account (one login, one MQTT link). Pick the car in the sidebar
  card; every page shows the selected car. Tariff, prices and places are shared; automation, offset, battery
  limit and battery capacity are set per car.
- **Charging automation** — drives the car's deferred-charging mode:
  - turns deferred charging off at the start of off-peak (+ offset, 10 min by default → `00:10`);
  - turns it back on before off-peak ends (− offset → `06:50`);
  - merges back-to-back off-peak windows (e.g. Saturday 23:00 → Monday 07:00) with no commands at midnight;
  - verifies every command, retries, and alerts on failure.
- **Battery limit** (80 % by default, its own switch) — enforced everywhere whenever the car is charging, even
  with the tariff automation off.
- **Location-aware rules** — named places (home, work, other; radius 25–2000 m, default 150 m). Tariff rules
  apply only at home; at work the car is charged once per plug-in below the limit; elsewhere "defer" is sent
  only to enforce the limit; "Charge now" works everywhere. A position older than 60 min is trusted only while
  the odometer shows the car has not moved.

### Pages
- **Dashboard** — battery and range, automation state, 30-day charging cost (and cost per 100 km), cable,
  mileage, battery health, quick actions, today's tariff strip, last-24 h battery chart and activity.
- **Automation** — tabs for *Rules* (switches, offset, battery-limit slider, what happens at each place, next
  events), *Tariff* (weekly grid in 15-minute blocks, summer June–October / winter November–May, "Reset EDA"),
  *Prices* (per-period prices with an effective-from date, plus VAT — 16 % by default) and *Activity*.
- **Charges** — month by month: energy, cost (home split per tariff period, work free, other places at their
  own price), work/home share; tap a charge to see its curve. A tucked-away "Recalculate costs" re-prices past
  charges from a date with the current tariff, VAT, capacity and place prices.
- **Trips** — month by month, derived from odometer changes, with approximate energy and consumption; tap a
  trip for a map (start/end) and details. An unnamed coordinate can be turned into a place, which also names
  past trips inside its radius.
- **Consumption** — any date range (7 days to last year, or custom): average consumption, distance, energy
  used and charged (by place), charging cost and cost per 100 km, with daily or monthly charts.
- **Control** — state of each function with only the actions that change it: "Charge now" (overrides the
  automation until the limit or unplug), climate control, locks, lights and horn; recent commands.
- **Settings** — tabs for *PSA account*, *Car* (battery capacity, refresh interval), *Places* (map editor),
  *Notifications*, *Language & region* and *Security* (password).

### Interface and notifications
- **Responsive** — works on phones (top bar + slide-out menu, card lists) and on wide screens.
- **Sidebar car card** — car name, battery, range, charging state, data age, MQTT link, wake-up button and
  the auto / light / dark theme switch.
- **Portuguese (pt-PT) or English**, chosen at first run and changeable later; date format (DD/MM/YYYY,
  YYYY-MM-DD, MM/DD/YYYY), metric or imperial units (display only) and currency symbol (€, £, $ — amounts are
  never converted). 24-hour clock, `Atlantic/Azores` timezone.
- **Discord notifications** with a switch per type: PSA session lost, MQTT down, command failed or confirmed,
  charge started/ended (energy, cost, final battery, duration), battery limit reached, cable plugged/unplugged
  and manual charge ended. Failures and charge start/end are on by default.

The built-in "EDA tri-horário semanal" preset ships with the EDA 2026 BTN tri-hourly prices (from
01/10/2026, before VAT). Battery capacity (default 46 kWh, usable) drives the energy and cost figures.

## Important warnings

- **Use on your local network (LAN) only.** The app controls real cars (including unlocking them) and is
  protected by a single password. Do not expose it to the Internet.
- **Run the diagnostic script before trusting the automation** (see below). It is the only way to confirm that
  deferred mode stops an ongoing charge and which timezone the car uses for the programmed hour.
- The PSA API is not officially intended for this use and may change without notice.

## Installation (Docker)

Requirements: Docker with Docker Compose.

```bash
git clone https://github.com/deciosfernandes/psa_electric_car_monitor_controller.git
cd psa_electric_car_monitor_controller
docker compose up -d --build
```

Open `http://<server>:3208` (host port set in `docker-compose.yml`; the container listens on 5000).

### First run

1. Choose the language and set the app password.
2. **Settings → PSA account**: pick the app (MyPeugeot, MyCitroën, …), country and account credentials. If the
   automatic login fails, the app shows a link to finish the login manually and paste the code.
3. Request the SMS code and enter it together with your mobile app PIN. Every car of the account is added.
4. **Automation**: check the offset (10 min), battery limit (80 %) and tariff hours; check the prices and VAT.
5. **Settings → Places**: create Home (and Work) — "use the car's current position" is the quickest way.
6. **Settings → Notifications** (optional): paste the Discord webhook, use "Send test" and pick the types.
7. Run the diagnostic script (below).

### Data and backups

Everything lives in `./data` (mounted at `/data` in the container): database, configuration, PSA tokens, OTP
secret and certificates. The folder is created and restricted automatically so only the app can read it; the
app runs as a non-root user. Back up this folder and never share it.

### Updating

```bash
cp -r data data-backup   # recommended: new versions may migrate the database on start
git pull
docker compose up -d --build
```

Data in `./data` is kept and migrated automatically (for example, history recorded before multi-car support is
assigned to the account's first car).

## Diagnostic script

Required **once**, with the car plugged in and the battery below the limit, ideally during winter time (when
the Azores are at UTC−1 the timezone test is conclusive). It takes 20–60 minutes because PSA rate-limits car
wake-up requests. It uses the account's default (first) car.

**Stop the app first** (`docker compose down`): the script and the app must not use the same PSA credentials
at the same time.

```bash
cd backend
python -m venv .venv
.venv/Scripts/pip install -e '.[dev]'          # Linux/macOS: .venv/bin/pip
.venv/Scripts/python scripts/spike_deferred.py # Linux/macOS: .venv/bin/python
```

To share credentials with the Docker app, first point `PSACC_DATA_DIR` at the repository's `data` folder
(PowerShell: `$env:PSACC_DATA_DIR = "..\data"`).

The result is written to `spike-report.json` in the data folder, without tokens, VIN or location. Timezone
verdict:

| Result | Meaning |
|---|---|
| `local` | The car reads the hour in Azores local time — the automation can be used. |
| `utc` | The car reads the hour in UTC — do not use the automation until this is fixed. |
| `inconclusive` | The test was not conclusive (see `reason`) — run the script again. |

More details in [`backend/psacc/psa/NOTES.md`](backend/psacc/psa/NOTES.md).

## Development

Backend (Python 3.12, FastAPI, SQLModel/SQLite):

```bash
cd backend
python -m venv .venv
.venv/Scripts/pip install -e '.[dev]'
.venv/Scripts/python -m pytest -q
.venv/Scripts/python -m ruff check psacc tests
PSACC_FAKE=1 .venv/Scripts/python -m uvicorn psacc.main:app --port 8000
```

`PSACC_FAKE=1` runs two simulated in-memory cars (demo mode, with a visible banner in the UI). Never use it in
production.

Frontend (Node 22, Vite + React + TypeScript + Material UI):

```bash
cd frontend
npm ci
npm run dev     # http://localhost:5173, /api proxied to http://127.0.0.1:8000
npm test
npm run lint
npm run build
```

Translations live in `frontend/src/i18n` (interface) and `backend/psacc/i18n.py` (server messages); both
languages must have the same keys. Architecture and developer commands are in [`CLAUDE.md`](CLAUDE.md); the
original design is in [`docs/superpowers/specs/`](docs/superpowers/specs/).

## Credits and license

- Original project: [flobz/psa_car_controller](https://github.com/flobz/psa_car_controller), by
  [flobz](https://github.com/flobz) and contributors.
- Tariff hours: "Ciclo Semanal" leaflet from [EDA — Electricidade dos Açores](https://www.eda.pt); prices from
  the EDA "Preçário 2026".

Licensed under **GPL-3.0**, like the original project — see [`LICENSE`](LICENSE).
