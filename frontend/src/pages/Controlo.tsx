import { useQuery } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { apiGet, type Activity, type CarSnapshot } from '../api'
import { ActivityList } from '../components/ActivityList'
import { ageText } from '../components/PainelCards'
import { useControl } from '../components/useControl'
import { fmtDateTime, fmtHour, fmtKm } from '../format'
import { useStatus } from '../useStatus'

type Last = { key: string; ok: boolean; message: string } | null
type Tone = 'ok' | 'warn' | 'muted' | 'primary'

const DOT: Record<Tone, string> = { ok: 'bg-ok-ink', warn: 'bg-warn-ink', primary: 'bg-primary', muted: 'bg-muted' }

function Result({ last, ids }: { last: Last; ids: string[] }) {
  if (!last || !ids.includes(last.key)) return null
  return (
    <div role="status" className={`mt-3 text-xs font-semibold ${last.ok ? 'text-ok-ink' : 'text-danger-ink'}`}>
      {last.ok ? `Confirmado · ${last.message}` : `Falhou: ${last.message}`}
    </div>
  )
}

/** One car function: current state up front (big), what it means below, then the action(s) that change it. */
function ControlCard(props: { title: string; state: string; tone?: Tone; detail?: ReactNode; children: ReactNode; last: Last; ids: string[] }) {
  return (
    <div className="card flex flex-col">
      <div className="label">{props.title}</div>
      <div className="mt-1 flex items-center gap-2">
        {props.tone && <span className={`h-2.5 w-2.5 rounded-full ${DOT[props.tone]}`} aria-hidden="true" />}
        <span className="text-lg font-bold">{props.state}</span>
      </div>
      {props.detail && <div className="mt-0.5 text-xs text-muted">{props.detail}</div>}
      <div className="mt-auto flex flex-wrap gap-2 pt-4">{props.children}</div>
      <Result last={props.last} ids={props.ids} />
    </div>
  )
}

function chargeState(car: CarSnapshot | null): { state: string; tone: Tone; detail?: string } {
  if (!car || car.plugged == null) return { state: 'Desconhecido', tone: 'muted' }
  if (car.charging) return { state: 'A carregar', tone: 'ok', detail: car.charge_rate_kmh ? `${car.charge_rate_kmh} km/h` : undefined }
  if (car.plugged) return { state: 'Ligado, em espera', tone: 'primary' }
  return { state: 'Desligado', tone: 'muted', detail: 'Cabo não ligado' }
}

export default function Controlo() {
  const { data } = useStatus()
  const { run, pending, last, toast } = useControl()
  const [confirming, setConfirming] = useState<string | null>(null)
  const activity = useQuery({ queryKey: ['activity', 'control'], queryFn: () => apiGet<Activity[]>('/api/activity?limit=100'), refetchInterval: 30_000 })
  const commands = (activity.data ?? []).filter((a) => a.source === 'control').slice(0, 10)
  const car = data?.car ?? null
  const off = !car || pending !== null

  const btn = (id: string, label: string, path: string, body?: unknown, opts?: { primary?: boolean; confirm?: string }) =>
    confirming === id ? (
      <span key={id} className="inline-flex items-center gap-2 rounded-[9px] bg-warn-soft px-3 py-[6px] text-xs font-semibold text-warn-ink">
        {opts?.confirm}
        <button
          className="btn btn-primary !px-3 !py-1"
          disabled={off}
          onClick={() => {
            setConfirming(null)
            void run(id, path, body)
          }}
        >
          Sim
        </button>
        <button className="btn !px-3 !py-1" onClick={() => setConfirming(null)}>
          Não
        </button>
      </span>
    ) : (
      <button key={id} className={`btn ${opts?.primary ? 'btn-primary' : ''}`} disabled={off} onClick={() => (opts?.confirm ? setConfirming(id) : void run(id, path, body))}>
        {pending === id && <span className="spinner" aria-hidden="true" />}
        {label}
      </button>
    )

  const charge = chargeState(car)
  const locked = car?.locked
  const precond = car?.precond_on
  // Age of the car data as of the server's status time (pure: no Date.now during render).
  const ageMin = car && data ? Math.max(0, Math.round((new Date(data.updated_at).getTime() - new Date(car.at).getTime()) / 60000)) : null

  return (
    <section className="grid gap-[14px]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold">Controlo</h1>
        {car && (
          <div className="flex flex-wrap items-center gap-3 text-[13px]">
            <span className="text-muted" title={fmtDateTime(car.at)}>
              {car.soc != null && <b className="text-ink">{Math.round(car.soc)} %</b>}
              {car.range_km != null && ` · ${fmtKm(car.range_km)}`} · dados {ageText(ageMin)}
            </span>
            {btn('wakeup', 'Atualizar (acordar carro)', '/api/control/wakeup')}
          </div>
        )}
      </div>
      {!car && <div className="card text-muted">Sem ligação ao carro: configure a conta PSA em Definições.</div>}
      {last?.key === 'wakeup' && <Result last={last} ids={['wakeup']} />}

      <div className="grid gap-[14px] sm:grid-cols-2 xl:grid-cols-4">
        <ControlCard
          title="Carga"
          state={data?.override ? 'Carga manual' : charge.state}
          tone={data?.override ? 'warn' : charge.tone}
          detail={
            <>
              {data?.override ? `Desde ${fmtHour(data.override.started_at)}; a automação retoma ao desligar o cabo` : charge.detail}
              {car?.soc != null && (
                <div className="mt-2">
                  <div className="relative h-[6px] overflow-hidden rounded bg-line">
                    <div className="h-full bg-ok-ink" style={{ width: `${car.soc}%` }} />
                    {data?.automation?.battery_limit_enabled && <div className="absolute inset-y-0 w-[2px] bg-ink" style={{ left: `${data.automation.battery_limit}%` }} title="Limite da bateria" />}
                  </div>
                  <div className="mt-1">
                    {Math.round(car.soc)} %{data?.automation?.battery_limit_enabled && ` · limite ${data.automation.battery_limit} %`}
                  </div>
                </div>
              )}
            </>
          }
          last={last}
          ids={['charge', 'cancel']}
        >
          {data?.override
            ? btn('cancel', 'Cancelar carga manual', '/api/control/cancel-override', undefined, { primary: true })
            : btn('charge', 'Carregar agora', '/api/control/charge-now', undefined, { primary: true })}
        </ControlCard>

        <ControlCard
          title="Climatização"
          state={precond == null ? 'Desconhecido' : precond ? 'Ligada' : 'Desligada'}
          tone={precond ? 'ok' : 'muted'}
          last={last}
          ids={['precond-on', 'precond-off']}
        >
          {precond !== true && btn('precond-on', 'Ligar', '/api/control/precondition', { on: true }, { primary: precond === false })}
          {precond !== false && btn('precond-off', 'Desligar', '/api/control/precondition', { on: false })}
        </ControlCard>

        <ControlCard
          title="Fechaduras"
          state={locked == null ? 'Desconhecido' : locked ? 'Trancado' : 'Destrancado'}
          tone={locked == null ? 'muted' : locked ? 'ok' : 'warn'}
          last={last}
          ids={['lock', 'unlock']}
        >
          {locked !== true && btn('lock', 'Trancar', '/api/control/lock', { locked: true }, { primary: locked === false })}
          {locked !== false && btn('unlock', 'Destrancar', '/api/control/lock', { locked: false }, { confirm: 'Destrancar o carro?' })}
        </ControlCard>

        <ControlCard title="Sinalizar" state="Buzina e luzes" detail="Para encontrar o carro" last={last} ids={['horn', 'lights']}>
          {btn('lights', 'Piscar luzes', '/api/control/lights')}
          {btn('horn', 'Buzina', '/api/control/horn', undefined, { confirm: 'Tocar a buzina?' })}
        </ControlCard>
      </div>
      <div className="card">
        <div className="label">Comandos recentes</div>
        <ActivityList items={commands} />
      </div>
      {toast}
    </section>
  )
}
