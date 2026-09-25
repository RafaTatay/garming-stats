import type { Wellness, WellnessDay } from '../types/wellness'
import { addDaysIso } from './date'

export interface Night {
  date: string                // YYYY-MM-DD: the night that ends that day
  fetched: boolean            // false: not downloaded yet (the history fills in over a few syncs)
  w: WellnessDay | null
}

// The last `days` days up to today, oldest first. A day without data stays in the series as a
// gap: a night without the watch is missing data, never a zero.
export function nightSeries(wellness: Wellness | null, days: number, today: string): Night[] {
  return Array.from({ length: days }, (_, i) => {
    const date = addDaysIso(today, i - days + 1)
    const w = wellness?.days[date] ?? null
    return { date, fetched: w !== null, w }
  })
}

// The most recent day up to today with that section; `has` narrows it to the days with a given
// figure (a night without the watch still has the HRV 7-day average, but not the night's).
export function latestWith<K extends 'sleep' | 'hrv' | 'day'>(
  wellness: Wellness | null,
  key: K,
  today: string,
  has: (v: NonNullable<WellnessDay[K]>) => boolean = () => true,
): { date: string; value: NonNullable<WellnessDay[K]> } | null {
  if (!wellness) return null
  const dates = Object.keys(wellness.days).filter(d => d <= today).sort().reverse()
  for (const date of dates) {
    const value = wellness.days[date]?.[key] as NonNullable<WellnessDay[K]> | null | undefined
    if (value && has(value)) return { date, value }
  }
  return null
}

// Garmin's labels, as its app in Spanish names them. An unknown key is shown as it comes.
const HRV_STATUS: Record<string, { label: string; color: string }> = {
  BALANCED: { label: 'Equilibrado', color: '#22c55e' },
  UNBALANCED: { label: 'Desequilibrado', color: '#eab308' },
  LOW: { label: 'Bajo', color: '#f97316' },
  POOR: { label: 'Deficiente', color: '#ef4444' },
  NONE: { label: 'Sin línea base aún', color: '#94a3b8' },
}

export function hrvStatus(status: string | undefined): { label: string; color?: string } | null {
  if (!status) return null
  return HRV_STATUS[status] ?? { label: status }
}

const SLEEP_QUALITY: Record<string, string> = {
  EXCELLENT: 'Excelente',
  GOOD: 'Bueno',
  FAIR: 'Aceptable',
  POOR: 'Deficiente',
}

export function sleepQuality(qualifier: string | undefined): string | null {
  return qualifier ? SLEEP_QUALITY[qualifier] ?? qualifier : null
}

// 450 → '7h 30m'; 20 → '20m'
export function formatMinutes(min: number): string {
  const h = Math.floor(min / 60)
  const m = Math.round(min % 60)
  return h > 0 ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`
}

// Sleep phases in stacking order: neighbours never share a hue.
export const SLEEP_PHASES = [
  { key: 'deepMin', label: 'Profundo', color: '#3b82f6' },
  { key: 'lightMin', label: 'Ligero', color: '#22c55e' },
  { key: 'remMin', label: 'REM', color: '#a78bfa' },
  { key: 'awakeMin', label: 'Despierto', color: '#f97316' },
] as const
