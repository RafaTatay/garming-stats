// Lap-based analysis: chart rows and an approximate pace:HR decoupling between halves.
import type { Lap } from '../types/garmin'

export interface LapPoint {
  n: number
  distance: number
  duration: number
  avgPace: number | null
  speed: number | null    // km/h, so a taller bar is a faster lap
  avgHR: number | null
}

const TAIL_KM = 0.1

// A trailing lap of a few metres is the gap between finishing and stopping the watch:
// it stays in the table but not in the chart.
function chartLaps(laps: Lap[]): Lap[] {
  const last = laps[laps.length - 1]
  return last && last.distance < TAIL_KM ? laps.slice(0, -1) : laps
}

function lapSpeed(lap: Lap): number | null {
  if (lap.avgPace != null && lap.avgPace > 0) return Math.round((3600 / lap.avgPace) * 100) / 100
  if (lap.avgSpeed != null && lap.avgSpeed > 0) return lap.avgSpeed
  return null
}

export function lapPoints(laps: Lap[]): LapPoint[] {
  return chartLaps(laps).map((lap, i) => ({
    n: i + 1,
    distance: lap.distance,
    duration: lap.duration,
    avgPace: lap.avgPace,
    speed: lapSpeed(lap),
    avgHR: lap.avgHR != null && lap.avgHR > 0 ? lap.avgHR : null,
  }))
}

export function lapsWithSpeed(laps: Lap[]): number {
  return lapPoints(laps).filter(p => p.speed != null).length
}

const MIN_KM = 0.5
const MIN_LAPS = 4
const MAX_SHORT = 1

export interface DriftHalf {
  km: number
  seconds: number
  hr: number   // duration-weighted mean HR
  ef: number   // km/s per bpm
}

export interface Drift {
  pct: number  // (EF1 - EF2) / EF1 * 100, 1 decimal; positive = HR rose for the same pace
  first: DriftHalf
  second: DriftHalf
}

function half(laps: Lap[]): DriftHalf {
  const km = laps.reduce((s, l) => s + l.distance, 0)
  const seconds = laps.reduce((s, l) => s + l.duration, 0)
  const hr = laps.reduce((s, l) => s + (l.avgHR ?? 0) * l.duration, 0) / seconds
  return { km, seconds, hr, ef: km / seconds / hr }
}

// The last lap is dropped when short (a trailing <0.5 km stub). Two or more short laps before it
// mean reps and recoveries: the halves would compare warm-up and reps against reps and cool-down,
// so interval sessions get no figure. A single short lap (a stray lap press) is kept. Laps without
// HR or duration can't be weighted and are left out. Needs 4+ laps of >=0.5 km with HR.
export function lapDrift(laps: Lap[]): Drift | null {
  if (laps.slice(0, -1).filter(l => l.distance < MIN_KM).length > MAX_SHORT) return null
  let used = laps.filter(l => l.duration > 0 && l.avgHR != null && l.avgHR > 0)
  const last = laps[laps.length - 1]
  if (last && last.distance < MIN_KM) used = used.filter(l => l !== last)
  if (used.filter(l => l.distance >= MIN_KM).length < MIN_LAPS) return null

  const total = used.reduce((s, l) => s + l.distance, 0)
  const mid = total / 2
  const first: Lap[] = []
  const second: Lap[] = []
  let acc = 0
  for (const l of used) {
    // The lap that crosses the midpoint belongs to the first half.
    if (acc < mid) first.push(l)
    else second.push(l)
    acc += l.distance
  }
  if (first.length === 0 || second.length === 0) return null

  const a = half(first)
  const b = half(second)
  if (!(a.ef > 0) || !(b.ef > 0)) return null
  return { pct: Math.round(((a.ef - b.ef) / a.ef) * 1000) / 10, first: a, second: b }
}
