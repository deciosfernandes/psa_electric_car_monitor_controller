import * as automation from './messages/automation'
import * as common from './messages/common'
import * as history from './messages/history'
import * as settings from './messages/settings'
import * as shell from './messages/shell'

/** Area modules, in the order they are merged (key prefixes keep them apart; a test checks for collisions). */
export const areas = [common, shell, settings, automation, history]

/** European Portuguese: the reference dictionary (its keys are the MessageKey type). */
export const pt = {
  ...common.pt,
  ...shell.pt,
  ...settings.pt,
  ...automation.pt,
  ...history.pt,
}

export type MessageKey = keyof typeof pt
