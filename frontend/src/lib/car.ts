// The car the UI shows. Sent on every API call as X-PSACC-VIN; the backend falls back to the default car when the
// header is missing or the vin is unknown. Remembered per browser (a convenience, so storage errors are ignored).
const KEY = 'psacc.vin'

let selected: string | null = (() => {
  try {
    return localStorage.getItem(KEY)
  } catch {
    return null
  }
})()

export const selectedVin = (): string | null => selected

export function selectVin(vin: string): void {
  selected = vin
  try {
    localStorage.setItem(KEY, vin)
  } catch {
    /* private mode / blocked storage: keep it for this session only */
  }
}
