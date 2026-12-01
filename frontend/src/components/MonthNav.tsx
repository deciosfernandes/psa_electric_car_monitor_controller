import { monthLabel, shiftMonth } from '../lib/period'

/** ‹ month › picker; no going past `current`, plus a shortcut back to it. */
export function MonthNav({ month, current, onChange }: { month: string; current: string; onChange: (m: string) => void }) {
  return (
    <div className="flex items-center gap-1">
      <button className="btn !px-3 !py-1" aria-label="Mês anterior" onClick={() => onChange(shiftMonth(month, -1))}>
        ‹
      </button>
      <span className="min-w-[10.5rem] text-center text-sm font-semibold first-letter:uppercase" aria-live="polite">
        {monthLabel(month)}
      </span>
      <button className="btn !px-3 !py-1" aria-label="Mês seguinte" disabled={month >= current} onClick={() => onChange(shiftMonth(month, 1))}>
        ›
      </button>
      {month !== current && (
        <button className="btn !px-2 !py-1 !text-xs" onClick={() => onChange(current)}>
          Mês atual
        </button>
      )}
    </div>
  )
}
