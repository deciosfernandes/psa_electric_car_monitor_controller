# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

psacc: single-user app that controls the cars of one PSA account (e.g. a Peugeot e-208) through PSA's reverse-engineered Connected Car v4 REST API
and MQTT remote broker, and automates charging around the EDA (Azores) tri-hourly tariff: start at the
beginning of the off-peak period (+offset), defer before it ends. `backend/` (Python package `psacc`, FastAPI) +
`frontend/` (Vite/React/TS). One Docker image; all state in `/data`. UI text is pt-PT by default or English (`frontend/src/i18n`, `backend/psacc/i18n.py`;
language, date format, units and currency symbol are user settings; 24 h times; amounts never converted);
scheduling timezone `Atlantic/Azores`, timestamps stored in UTC. The legacy Flask/Dash app was removed.

## Commands

Backend (from `backend/`, venv at `backend/.venv`; Windows paths shown, use `.venv/bin/` elsewhere):

```bash
.venv/Scripts/python -m pytest -q
.venv/Scripts/python -m pytest tests/test_decide.py::test_name -q     # single test
.venv/Scripts/python -m ruff check psacc tests
PSACC_FAKE=1 .venv/Scripts/python -m uvicorn psacc.main:app --port 8000   # demo mode, fake in-memory car
.venv/Scripts/python scripts/spike_deferred.py     # real-car diagnostic (stop the app first; car plugged in)
```

The spike has been run on the owner's car; settled facts are in `psa/NOTES.md` and must be respected:
defer stops an ongoing charge; `charging.nextDelayedTime` is the programmed time of day as an ISO-8601
duration (`PT10M` = 00:10), not a countdown; the car reads the program hour in **Azores local time** (no UTC
conversion); MQTT `charging_state.cable_detected` is unreliable (0 while plugged), so `plugged`/`charging`
come from REST only, while MQTT `soc_batt`/`autonomy_zev` are fine to merge.

Dependencies: `pyproject.toml` lists them unpinned; `backend/requirements.lock` pins the versions the image
installs (`pip install -c requirements.lock ./backend`). After changing dependencies, regenerate it from a
working venv: `.venv/Scripts/python -m pip freeze --exclude-editable > requirements.lock`, drop Windows-only
packages (`colorama`, `win32_setctime`) and re-add the two header comment lines.

Frontend (from `frontend/`):

```bash
npm ci
npm test            # vitest
npm run lint        # oxlint
npm run build       # tsc -b && vite build -> dist/
npm run dev         # vite; /api proxied to http://127.0.0.1:8000
```

Docker (repo root):

```bash
docker build -t psacc .
docker run -p 5000:5000 -v ./data:/data psacc      # GET /api/health -> {"ok": true, "fake": false}
docker compose up -d --build                        # compose publishes host port 3208 -> container 5000
```

Env: `PSACC_DATA_DIR` (default `./data`), `PSACC_STATIC_DIR` (built SPA, set in the image), `PSACC_FAKE=1`
(dev only, never in the image). Python line length 120, ruff lint.

Image runtime: the entrypoint (root) fixes `/data` ownership, sets it to 0700, `umask 077`, `HOME=/home/psacc`,
`cd /data`, then drops to `psacc` (uid 10001). Secrets under `/data` (`psa.json`, `otp.bin`, `psacc.db`,
`certs/`) are owner-only; the APK downloaded during setup goes to `/data/apk/`.

## Architecture (backend/psacc)

- `psa/`: PSA protocol layer. `rest.py` (one retry on 401 after token refresh, one on 5xx) + `models.py`:
  hand-written REST models (API v4.17, spec in `psa/api-b2c-v4.17.2.yaml`) that are deliberately lenient — a
  wrong-typed leaf becomes `None` instead of rejecting the whole status (the real API differs from the spec,
  e.g. `charging.schedule` arrives as a list). Downstream code must treat `None` as unknown, never as
  unplugged/not charging. `RemoteClient.py`/`mqtt_request.py` send remote commands over MQTT (paho-mqtt 1.x;
  `start()` waits up to 15 s for CONNACK; only the pending request is re-sent once after a 400, with a new
  correlation id). `oauth.py` (`ensure_access_token()` before first use of a stored client), `otp/`, `setup/`
  handle login, SMS OTP and app credential extraction (APK and client certificate under the data dir,
  `setup/paths.py`). `psa_client.PSAClient` auto-persists rotated OAuth/remote tokens to the store via
  refresh/update callbacks.
- Multi-car: all cars come from the same PSA account (one OAuth/OTP session, one `PSAClient`, one MQTT client).
  `AppConfig.vins` lists them (default car first, `AppConfig.vin` = default); tariff, places and global settings
  (refresh, Discord, password) are shared. Per car: `CarConfig` (automation, offset, battery limit, capacity) in
  `StateRow` `car:<vin>`, seeded on first read from the legacy `AppConfig` fields for the default car (defaults for
  others); state keys `override|last_command|position_fix|work_episode:<vin>` (the default car falls back to the
  legacy un-suffixed key, which is deleted on the first per-car write); history rows carry `vin` (activity: NULL =
  global), backfilled to the default vin at `init_db`/after login (health samples keyed by (vin, day), old rows
  `""` until backfilled). `store.for_car(vin)` returns a `CarStore` with the per-car functions bound to that car.
- `gateway.py`: `PsaGateway(client, vin)`, the facade the rest of the app uses to read one car's state and send
  commands; one per car, sharing the client (`fake_gateway.py` is the in-memory stand-in; `PSACC_FAKE=1` gives two
  fake cars `FAKEVIN1`/`FAKEVIN2`). `CarSnapshot.energy_at` is the electric
  block timestamp (freshness of `charging`), `at` the status timestamp; `merge_mqtt_event` only merges
  `soc_batt`/`autonomy_zev`. `setup_flow.py` is the shared login/OTP flow (saves tokens after SMS request and
  gateway start).
- `tariff/`: `model.py` (seasons by month, Winter Nov-May / Summer Jun-Oct, day types, period slots, dated
  prices without IVA plus `vat_pct` (default 16 %) that `price_at` adds, validation), `presets.py` (built-in "EDA
  tri-horario semanal" with the EDA 2026 BTN tri-horaria prices; "Repor" keeps the user's prices and IVA and only adds
  missing preset ones), `schedule.py` (period at a time,
  desired mode, next vazio start, planned charge/defer events).
- `places.py`: places (kind home/work/other, radius 25–2000 m, default 150 m; price only for other), pure helpers.
  `update_fix()` stores a newer position fix; `locate()` returns home/work/other/unknown/unset. A fix older than
  60 min counts only if both odometers are known and unchanged, else "unknown".
- `automation/decide.py`: pure policy (state in, command out; takes the car's `CarConfig`). `automation/engine.py`
  (one per car, using its `CarStore`) applies it, stores the
  program hour sent with each command (re-sends defer when the next vazio start changes), verifies the effect
  after a ~20 s settle following a wakeup, retries (60/180/600 s), alerts once per failure episode; manual
  "Carregar agora" override is persisted and cleared on unplug. `Engine.close()` is terminal. The battery limit
  (default 80%) applies everywhere while charging (independent of the tariff automation switch; controlled by its own
  limit switch); tariff rules apply only at Casa; at Trabalho "charge" is sent once per plug-in episode below the limit;
  outside Casa "defer" is sent only to enforce the battery limit; "Carregar agora" works everywhere. The engine locates
  the car once per snapshot (`engine.last_where`/`last_place`).
- `history/`: `charges.py` (ChargeDetector: sessions, `partial` when already charging on first sight), `cost.py`
  (home split per tariff period; work 0 €; other = place price; unknown = null), `trips.py` (TripDetector from
  the odometer; MQTT-only updates ignored; a trip ends 10 min after the last odometer rise or on a fresh plugged-in read (PSA can freeze the status for hours while charging); departure backed off from the first moving read at the speed of the rest of the trip, never before the last parked read; kWh from the SoC drop, approximate; saving a place fills unnamed "other" trip
  ends inside its radius via `store.label_trips`, never named or "unknown" ends). Fed from `Engine.on_status` with
  that evaluation's place; failures are logged only; its only wake-up is the poller's stop check. History is kept forever. Usable capacity
  `AppConfig.battery_capacity_kwh` defaults to 46 kWh. Charge kWh and cost are frozen when the session ends (capacity
  and the "other" place price in force then, stored on the row); reads never recompute, only a price override edit
  does; changing the capacity later does not rewrite history (like trips), except the explicit
  `POST /api/charges/recalculate {since}` (Cargas button), which re-runs `refresh_session_cost` on ended sessions since
  that Azores day (overrides kept). IVA applies to tariff prices only, not to "other" place prices or overrides.
- `poller.py`: background thread, one per car; only the default car's poller saves rotated tokens and raises the
  account-wide health alerts (PSA auth, MQTT). It reads state (REST + MQTT pushes, MQTT handled off the paho thread), feeds the
  engine at planned events, persists rotated tokens, raises health alerts. It wakes the car only when plugged
  in/unknown and near a planned event (plus one follow-up 3 min after each), while a verification is pending, once 10 min after the last odometer rise of an open trip (even unplugged),
  right after plug-in, or when the state is older than 60 min (a REST "unplugged" older than 60 min counts as
  unknown); while charging below an enabled battery limit, older than 15 min, and every poll within 8 % of it.
  `notify.py`: Discord webhook messages via a background queue; one entry point `send(kind, msg)` checks the
  per-type switch at send time (`NOTIFICATION_TYPES` catalog with defaults; global `AppConfig.notifications`; legacy
  `discord_info` only seeds `command_ok`). The engine sends charge start/end, cable, manual-end and battery-limit events.
- `store.py`: SQLModel/SQLite persistence under the data dir (config, events, last command, status history,
  places, position fix, charge sessions, trips).
- `i18n.py`: server texts in pt and en. Catalogue `{key: {"pt", "en"}}`; `t(key, **params)` reads the global
  `AppConfig.language` when called (no DB open: pt; `use_language()` overrides per context, used by first-run setup).
  Every human-readable server text goes through it: HTTP `detail`s, the validation mapper (`validation_detail`,
  `field.*` labels; `pt_detail` is an alias), tariff/place validation errors, activity lines, decision reasons,
  Discord messages and the notification catalogue (`NotificationType.label/description/group` are properties).
  Stored texts (activity, `LastCommand.reason`) keep the language they were written in. Locale settings are global
  (`AppConfig.language` pt|en, `date_format` dmy|ymd|mdy, `units` metric|imperial, `currency` EUR|GBP|USD; defaults
  pt/dmy/metric/EUR): helpers `fmt_num/fmt_pct/fmt_kwh/fmt_money/fmt_distance/fmt_date/fmt_time/fmt_duration` (decimal
  comma for pt; currency symbol only, never converted; miles for display only). `GET /api/auth/state` adds `language`
  (public), `POST /api/auth/setup` takes optional `language`, `GET/PUT /api/settings` has a partial `locale` object
  (unknown keys and bad values: 422). Keep pt texts unchanged where tests assert them; add both languages per key.
- `api/`: FastAPI routers (`auth`, `status`, `automation`, `control`, `setup`, `places`, `history`). `api/__init__`
  builds `app.state.cars` (vin -> `CarRuntime(gateway, engine, poller)`, default first; `app.state.gateway/engine/
  poller` = default car) and resolves the car of a request from the `X-PSACC-VIN` header (missing/unknown: default
  car; `selected_vin`, `require_car`, `require_gateway`, `require_engine`). Every car-specific endpoint (status,
  automation, settings capacity, control, places from-car, history, battery, activity = car + global rows) is about
  the selected car; another car's charge id gives 404. `GET /api/cars` -> `[{vin, name, soc, plugged, charging,
  default}]`; `/api/setup/state` adds `vins`. With several cars, the engine's Discord messages are prefixed with the
  car name (`CarNotifier`). `/api/status`
  adds `where`, `place_name`, `mileage_km`, `position_age_min` and reports `mqtt_connected` and `psa_connected`
  (gateway auth OK). `/api/places` (+ `from-car`), `/api/charges` and `/api/trips` (`limit`/`offset`, optional Azores `month=YYYY-MM`; `DELETE /api/trips/{id}` for wrong trips),
  `/api/consumption?start&end` (Azores days, default last 30; totals, charging/cost, day or month series),
  `/api/battery-health` (daily series; `car.battery_health` in status). `main.py` builds the app
  (`create_app`, lazy `psacc.main:app`), serves the SPA, and enforces CSRF: mutating `/api` requests need the
  `X-PSACC` header. `auth.py`: single password, signed session cookie carrying a session epoch; changing the
  password bumps the epoch and invalidates existing sessions.

## Architecture (frontend/src)

UI is Material UI (MUI v9, Emotion; no Tailwind): `theme.ts` (near-black dark / light schemes, `colorSchemeSelector:
'class'`, user picks auto/light/dark in the sidebar car card), `styles.css` only mirrors the palette as CSS vars for
recharts/leaflet. `main.tsx`/`App.tsx` (theme, router, react-query), `api.ts` (fetch wrapper adding `X-PSACC`),
`useStatus.ts`, `layout/` (Shell: top bar + temporary drawer below `md`, permanent drawer above; Sidebar with the car
card: name, SoC, range, data age, MQTT, wake-up, theme), `pages/` (Painel, Automacao and Definicoes with tabs kept in
`?tab=`, Controlo, Login, Cargas, Viagens, Consumo; Cargas/Viagens switch to card lists on phones), `components/`
(`ui.tsx` shared primitives: PageHeader, Section, StatCard, CardGrid, Segmented, ConfirmButton, Hint; TariffEditor,
SetupWizard, PlacesEditor, MiniMap, charts, lists), `lib/` (tariff, slots, period, paging, pill helpers), `format.ts`
(pt-PT formatting). MiniMap uses plain leaflet on purpose: react-leaflet is not used because its Hippocratic License
conflicts with this project's GPL-3.0. Tests are vitest + Testing Library next to the code.
