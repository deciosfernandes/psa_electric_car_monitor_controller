import type { Activity, Status } from '../api'
import { translate, type TFunction } from '../i18n/core'

export type Tone = 'ok' | 'info' | 'neutral' | 'error'
export interface PillState {
  label: string
  tone: Tone
}

/**
 * Pill for the car's state; `activity` is newest-first. An automation error stays "unresolved" until a later
 * automation entry follows it; Controlo commands (source 'control') neither raise nor clear it. `t` translates the label.
 */
export function pillState(status: Status, activity: Activity[] | undefined, t: TFunction = translate): PillState | null {
  const car = status.car
  if (!car) return null
  const latestAutomation = activity?.find((a) => a.source !== 'control')
  if (latestAutomation?.kind === 'error') return { label: t('pill.automationError'), tone: 'error' }
  if (car.charging) return { label: t('pill.charging', { period: t(`period.${status.period}`) }), tone: 'ok' }
  if (car.plugged) {
    return status.last_command?.mode === 'defer' && !status.override
      ? { label: t('pill.deferred'), tone: 'info' }
      : { label: t('pill.pluggedIdle'), tone: 'neutral' }
  }
  return { label: t('pill.unplugged'), tone: 'neutral' }
}
