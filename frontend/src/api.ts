// Types mirror backend/psacc/api/*.py (datetimes are ISO-8601 strings with offset).
import { translate } from './i18n/core'
import type { Language } from './i18n/types'
import { selectedVin } from './lib/car'

export type PeriodType = 'vazio' | 'cheias' | 'ponta'
export type Action = 'charge' | 'defer'
export type DayType = 'weekday' | 'saturday' | 'sunday'

export interface CarSnapshot {
  vin: string
  at: string
  soc: number | null
  range_km: number | null
  plugged: boolean | null
  charging: boolean | null
  charge_status: string | null
  charge_rate_kmh: number | null
  next_delayed_time: string | null
  latitude: number | null
  longitude: number | null
  locked: boolean | null
  precond_on: boolean | null
  mileage_km: number | null
  battery_health: number | null // % reported by PSA
}

export interface ScheduleEvent {
  at: string
  action: Action
}

export interface Override {
  started_at: string
  reason: string
}

export interface LastCommand {
  mode: Action
  at: string
  verified: boolean
  attempts: number
  reason: string
  alerted: boolean
  program_hour: [number, number] | null
}

export type Where = 'home' | 'work' | 'other' | 'unknown' | 'unset'

export interface Place {
  id: number | null
  name: string
  kind: 'home' | 'work' | 'other'
  lat: number
  lon: number
  radius_m: number
  price_eur_kwh: number | null
}

export interface Status {
  car: CarSnapshot | null // null while the PSA account is not configured or awaiting first poll
  car_name: string | null // "Peugeot e-208" as the PSA account lists it
  where: Where
  place_name: string | null
  paused_reason: string | null // why the automation is idle (null at Casa)
  mileage_km: number | null
  position_age_min: number | null
  period: PeriodType
  next_event: ScheduleEvent | null
  automation: { enabled: boolean; battery_limit_enabled: boolean; offset_min: number; battery_limit: number }
  override: Override | null
  last_command: LastCommand | null
  mqtt_connected: boolean
  psa_connected: boolean
  updated_at: string
}

export interface Slot {
  start: number // minutes of the local day, 0..1440
  end: number
  period: PeriodType
}

export interface Season {
  name: string
  months: number[]
  days: Record<DayType, Slot[]>
}

export interface Price {
  period: PeriodType
  eur_kwh: number
  valid_from: string
}

export interface Tariff {
  name: string
  seasons: Season[]
  prices: Price[] // EUR/kWh without IVA
  vat_pct: number // IVA added to the prices
}

export interface Activity {
  at: string
  kind: 'info' | 'action' | 'error'
  message: string
  source: 'automation' | 'control' // 'control': a command sent from the Controlo page
}

export interface BatterySample {
  at: string
  soc: number
  charging: boolean
}

export interface CarSummary {
  vin: string
  name: string | null
  soc: number | null
  plugged: boolean | null
  charging: boolean | null
  default: boolean
}

export interface AuthState {
  configured: boolean
  logged_in: boolean
  language?: Language // stored UI language, so the login screen speaks it
}

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {}
  if (method !== 'GET') headers['X-PSACC'] = '1' // CSRF guard: required on every non-GET request
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  const vin = selectedVin()
  if (vin) headers['X-PSACC-VIN'] = vin // which car; the backend uses the default car without it
  const res = await fetch(path, {
    method,
    headers,
    credentials: 'same-origin',
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (res.status === 401 && !path.startsWith('/api/auth/') && window.location.pathname !== '/login') {
    window.location.assign('/login')
  }
  if (!res.ok) {
    let detail = translate('common.httpError', { status: String(res.status) })
    try {
      const data = await res.json()
      if (typeof data?.detail === 'string') detail = data.detail
    } catch {
      /* body is not JSON */
    }
    throw new ApiError(res.status, detail)
  }
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T)
}

export const apiGet = <T,>(path: string) => request<T>('GET', path)
export const apiSend = <T,>(method: 'POST' | 'PUT' | 'DELETE' | 'PATCH', path: string, body?: unknown) =>
  request<T>(method, path, body)

export interface ChargeSession {
  id: number
  started_at: string
  ended_at: string | null
  place_kind: Where
  place_name: string | null
  soc_start: number
  soc_end: number | null
  kwh: number | null
  cost_eur: number | null // null = unknown price
  price_override_eur_kwh: number | null
  partial: boolean // session seen only in part: kWh and cost are approximate
}

export interface ChargeSample {
  at: string
  soc: number
  rate_kmh: number | null
}

export interface ChargeSummary {
  kwh: number
  cost_eur: number // unknown-cost sessions count as 0
  unpriced: number // sessions of the month without a known cost
  partial: number // sessions seen only in part
  work_pct: number
  home_pct: number
  avg_home_eur_kwh: number | null
}

export interface Trip {
  id: number
  departed_at: string
  arrived_at: string
  from_kind: Where
  from_name: string | null
  to_kind: Where
  to_name: string | null
  from_lat: number | null
  from_lon: number | null
  to_lat: number | null
  to_lon: number | null
  km: number
  soc_start: number | null
  soc_end: number | null
  kwh: number | null // null = unknown (no SoC at one end)
  kwh_100km: number | null
}

export interface ConsumptionPoint {
  key: string // YYYY-MM-DD (bucket "day") or YYYY-MM (bucket "month")
  km: number
  kwh: number
  kwh_100km: number | null
  charged_home: number // kWh of charge sessions started in the bucket (Azores days), per place kind
  charged_work: number
  charged_other: number
  cost_eur: number // cost of those sessions (unknown prices count as 0)
}

export interface Consumption {
  start: string
  end: string
  bucket: 'day' | 'month'
  trips: number
  unknown_trips: number
  km: number
  kwh: number // trips with known energy only
  kwh_100km: number | null
  charged_kwh: number
  charged_by_place: { home: number; work: number; other: number }
  cost_eur: number
  unpriced: number
  eur_100km: number | null
  series: ConsumptionPoint[]
}
