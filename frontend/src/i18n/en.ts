import * as automation from './messages/automation'
import * as common from './messages/common'
import * as history from './messages/history'
import * as settings from './messages/settings'
import * as shell from './messages/shell'
import type { MessageKey } from './pt'
import type { Msg } from './types'

/** British English. Each area's `en` is typed Dict<typeof pt> (no missing or extra keys); this type checks the merge. */
export const en: Record<MessageKey, Msg> = {
  ...common.en,
  ...shell.en,
  ...settings.en,
  ...automation.en,
  ...history.en,
}
