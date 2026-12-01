import Box from '@mui/material/Box'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { useEffect, useRef } from 'react'
import { useT } from '../i18n'

export interface LatLon {
  lat: number
  lon: number
}

interface Props {
  markers: LatLon[]
  radiusM?: number // circle around the first marker
  onPick?: (lat: number, lon: number) => void
}

/** Reads a palette colour from the CSS variables in styles.css (they follow the light/dark scheme). */
const cssColor = (name: string, fallback: string): string => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback

/** OSM map: markers, an optional radius circle around the first one, and click-to-pick. Plain leaflet (no wrapper).
 *  With exactly two markers and no radius (a trip) the first is the start (green), the second the end (red),
 *  joined by a dashed line. */
export function MiniMap({ markers, radiusM, onPick }: Props) {
  const t = useT()
  const el = useRef<HTMLDivElement>(null)
  const map = useRef<L.Map | null>(null)
  const layer = useRef<L.LayerGroup | null>(null)
  const pick = useRef(onPick)
  useEffect(() => {
    pick.current = onPick
  })

  useEffect(() => {
    const m = L.map(el.current!, { center: [37.75, -25.67], zoom: 10 })
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '&copy; OpenStreetMap' }).addTo(m)
    layer.current = L.layerGroup().addTo(m)
    m.on('click', (e: L.LeafletMouseEvent) => pick.current?.(e.latlng.lat, e.latlng.lng))
    map.current = m
    // The map may mount inside a container that is still being laid out (expanding row): re-measure once.
    const timer = window.setTimeout(() => m.invalidateSize(), 50)
    return () => {
      window.clearTimeout(timer)
      m.remove()
      map.current = null
      layer.current = null
    }
  }, [])

  const key = markers.map((p) => `${p.lat},${p.lon}`).join(';') // new array each render: depend on the values
  const latest = useRef(markers)
  useEffect(() => {
    latest.current = markers
  })

  useEffect(() => {
    const m = map.current
    const g = layer.current
    const list = latest.current
    if (!m || !g) return
    g.clearLayers()
    if (list.length === 0) {
      m.setView([37.75, -25.67], 10)
      return
    }
    const primary = cssColor('--primary', '#3b82f6')
    const points = list.map((p) => L.latLng(p.lat, p.lon))
    const trip = points.length === 2 && radiusM === undefined
    if (trip) {
      L.polyline(points, { color: primary, weight: 2.5, dashArray: '6 6', opacity: 0.9 }).addTo(g)
      const ends = [
        { p: points[0], color: cssColor('--ok', '#22c55e'), label: t('map.start') },
        { p: points[1], color: cssColor('--ponta', '#ef4444'), label: t('map.end') },
      ]
      ends.forEach(({ p, color, label }) =>
        L.circleMarker(p, { radius: 7, color: '#fff', weight: 2, fillColor: color, fillOpacity: 1 }).bindTooltip(label).addTo(g),
      )
    } else {
      points.forEach((p) => L.circleMarker(p, { radius: 6, color: '#fff', weight: 2, fillColor: primary, fillOpacity: 1 }).addTo(g))
    }
    if (radiusM !== undefined) {
      const circle = L.circle(points[0], { radius: radiusM, color: primary, weight: 1.5, fillOpacity: 0.12 }).addTo(g)
      m.fitBounds(circle.getBounds())
    } else if (points.length > 1) {
      m.fitBounds(L.latLngBounds(points).pad(0.2))
    } else {
      m.setView(points[0], 15)
    }
  }, [key, radiusM, t])

  return <Box ref={el} aria-label={t('map.label')} sx={{ height: { xs: 220, sm: 256 }, width: '100%', borderRadius: 2, overflow: 'hidden', zIndex: 0 }} />
}
