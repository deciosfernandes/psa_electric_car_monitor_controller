import { afterEach, describe, expect, it } from 'vitest'
import { applyLocale, DEFAULT_LOCALE, translate } from './core'
import { en } from './en'
import { areas, pt, type MessageKey } from './pt'
import type { Msg } from './types'

afterEach(() => applyLocale(DEFAULT_LOCALE))

const forms = (m: Msg): string[] => (typeof m === 'string' ? [m] : Object.values(m).filter((v): v is string => !!v))
const placeholders = (m: Msg) => new Set(forms(m).flatMap((s) => [...s.matchAll(/\{(\w+)\}/g)].map((x) => x[1])))

describe('dictionaries', () => {
  it('en has exactly the keys of pt', () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(pt).sort())
  })

  it('no key is defined by two areas', () => {
    const total = areas.reduce((n, a) => n + Object.keys(a.pt).length, 0)
    expect(Object.keys(pt).length).toBe(total)
  })

  it('every message uses the same placeholders in both languages', () => {
    const bad = (Object.keys(pt) as MessageKey[]).filter((k) => {
      const [a, b] = [placeholders(pt[k]), placeholders(en[k])]
      return a.size !== b.size || [...a].some((p) => !b.has(p))
    })
    expect(bad).toEqual([])
  })

  it('no message is empty', () => {
    const empty = (Object.keys(pt) as MessageKey[]).filter((k) => [...forms(pt[k]), ...forms(en[k])].some((s) => !s.trim()))
    expect(empty).toEqual([])
  })
})

describe('translate', () => {
  it('interpolates and switches language', () => {
    expect(translate('common.agoMin', { n: 5 })).toBe('há 5 min')
    applyLocale({ ...DEFAULT_LOCALE, language: 'en' })
    expect(translate('common.agoMin', { n: 5 })).toBe('5 min ago')
    expect(document.documentElement.lang).toBe('en-GB')
  })

  it('picks the plural form with Intl.PluralRules', () => {
    expect(translate('consumption.trips', { count: 1 })).toBe('1 viagem')
    expect(translate('consumption.trips', { count: 3 })).toBe('3 viagens')
    applyLocale({ ...DEFAULT_LOCALE, language: 'en' })
    expect(translate('consumption.trips', { count: 1 })).toBe('1 trip')
    expect(translate('consumption.trips', { count: 0 })).toBe('0 trips')
  })
})
