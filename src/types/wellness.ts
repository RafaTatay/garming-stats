// wellness.json, written by fetch/wellness.py. Each section is null when Garmin had nothing
// (a night without the watch); a day that is not there has not been downloaded yet.

export interface SleepNight {
  start?: string       // HH:MM, local
  end?: string
  totalMin?: number
  deepMin?: number
  lightMin?: number
  remMin?: number
  awakeMin?: number
  score?: number
  qualifier?: string   // EXCELLENT | GOOD | FAIR | POOR
}

export interface HrvNight {
  lastNight?: number   // ms, the night's average
  weeklyAvg?: number
  low?: number         // Garmin's balanced range, from the baseline
  upper?: number
  status?: string      // BALANCED | UNBALANCED | LOW | POOR | NONE
}

export interface DayStats {
  restingHr?: number
  restingHr7d?: number
  bbWake?: number      // Body Battery at wake
  bbHigh?: number
  bbLow?: number
  stress?: number
}

export interface WellnessDay {
  sleep: SleepNight | null   // the night that ENDS that day
  hrv: HrvNight | null
  day: DayStats | null
  partial?: boolean          // a request failed: the next sync asks again
}

export interface Wellness {
  syncedAt: string
  days: Record<string, WellnessDay>
}
