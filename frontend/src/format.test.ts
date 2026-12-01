import { afterEach, describe, expect, it } from 'vitest'
import {
  ageText,
  currencySymbol,
  distanceValue,
  fmtConsumption,
  fmtCostPer100,
  fmtDate,
  fmtDistance,
  fmtHour,
  fmtMinutes,
  fmtMoney,
  fmtNum,
  fmtPct,
  fmtShortDate,
  fmtSpeed,
} from './format'
import { applyLocale, DEFAULT_LOCALE } from './i18n/core'
import type { Locale } from './i18n/types'
import { monthLabel, shortDay } from './lib/period'

const use = (l: Partial<Locale>) => applyLocale({ ...DEFAULT_LOCALE, ...l })
afterEach(() => applyLocale(DEFAULT_LOCALE))

describe('format (pt-PT, Atlantic/Azores)', () => {
  it('formats the hour in Azores time', () => {
    expect(fmtHour('2026-11-12T07:50:00Z')).toBe('06h50')
    expect(fmtHour(new Date('2026-07-12T07:05:00Z'))).toBe('07h05') // summer: UTC+0
  })
  it('formats the date as DD/MM/AAAA', () => {
    expect(fmtDate('2026-11-12T12:00:00Z')).toBe('12/11/2026')
    expect(fmtDate('2026-11-12T00:30:00Z')).toBe('11/11/2026') // still the 11th in Azores
  })
  it('formats percent, km and EUR', () => {
    expect(fmtPct(78)).toBe('78 %')
    expect(fmtDistance(312.4)).toBe('312 km')
    expect(fmtMoney(0.1234)).toBe('0,12 €')
    expect(fmtNum(15.24)).toBe('15,2')
    expect(fmtConsumption(15.24)).toBe('15,2 kWh/100 km')
    expect(ageText(12)).toBe('há 12 min')
  })
})

describe('format: date formats', () => {
  const at = '2026-11-12T12:00:00Z'
  it('dmy', () => {
    expect(fmtDate(at)).toBe('12/11/2026')
    expect(fmtShortDate(at)).toBe('12/11')
    expect(shortDay('2026-11-12')).toBe('12/11')
  })
  it('ymd', () => {
    use({ date_format: 'ymd' })
    expect(fmtDate(at)).toBe('2026-11-12')
    expect(fmtShortDate(at)).toBe('11-12')
  })
  it('mdy', () => {
    use({ date_format: 'mdy' })
    expect(fmtDate(at)).toBe('11/12/2026')
    expect(shortDay('2026-11-12')).toBe('11/12')
  })
})

describe('format: English', () => {
  it('uses a decimal point, 24 h colon times and English month names', () => {
    use({ language: 'en' })
    expect(fmtNum(15.24)).toBe('15.2')
    expect(fmtHour('2026-11-12T19:05:00Z')).toBe('18:05')
    expect(fmtMinutes(18 * 60)).toBe('18:00')
    expect(fmtPct(78)).toBe('78%')
    expect(monthLabel('2026-11')).toBe('November 2026')
    expect(ageText(12)).toBe('12 min ago')
  })
})

describe('format: imperial units', () => {
  it('converts km to miles for display only', () => {
    use({ units: 'imperial' })
    expect(fmtDistance(160.9344)).toBe('100 mi')
    expect(distanceValue(1.609344)).toBeCloseTo(1)
    expect(fmtSpeed(16.09344)).toBe('10 mph')
    expect(fmtConsumption(10)).toBe('16,1 kWh/100 mi') // 10 kWh/100 km = 16.09 kWh/100 mi
    expect(fmtCostPer100(1)).toBe('1,61 €/100 mi')
  })
})

describe('format: currency (symbol only, never converted)', () => {
  it('GBP and USD', () => {
    use({ language: 'en', currency: 'GBP' })
    expect(fmtMoney(1.5)).toBe('£1.50')
    expect(currencySymbol()).toBe('£')
    use({ language: 'en', currency: 'USD' })
    expect(fmtMoney(1.5)).toBe('$1.50')
    use({ language: 'pt', currency: 'USD' })
    expect(fmtMoney(1.5)).toBe('1,50 $')
    expect(currencySymbol()).toBe('$')
  })
  it('EUR in English', () => {
    use({ language: 'en' })
    expect(fmtMoney(0.1234)).toBe('€0.12')
  })
})
