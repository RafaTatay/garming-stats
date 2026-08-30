import { useMemo, useState } from 'react'
import { useActivityStore } from '../stores/activityStore'
import type { Sport } from '../types/garmin'
import { estimateZonesFromHR, HR_ZONE_DEFS } from '../utils/calculations'
import { formatDuration, formatElevation, formatDate } from '../utils/formatters'
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer
} from 'recharts'

export default function ZoneAnalysis() {
  const activities = useActivityStore(s => s.activities)
  const settings = useActivityStore(s => s.settings)
  const [sport, setSport] = useState<Sport | 'all'>('all')

  const filtered = useMemo(() =>
    activities.filter(a => sport === 'all' || a.sport === sport),
    [activities, sport]
  )

  const zoneSeconds = useMemo(() => {
    const totals: number[] = [0, 0, 0, 0, 0]
    for (const act of filtered) {
      const zones = estimateZonesFromHR(act.avgHR, act.duration, settings.maxHR)
      zones.forEach(z => { totals[z.zone - 1] += z.seconds })
    }
    return totals
  }, [filtered, settings.maxHR])

  const totalSeconds = zoneSeconds.reduce((a, b) => a + b, 0)

  const elevationStats = useMemo(() => {
    const withElevation = filtered.filter(a => a.elevationGain > 0)
    if (withElevation.length === 0) return null
    const total = withElevation.reduce((sum, a) => sum + a.elevationGain, 0)
    const avg = total / withElevation.length
    const max = withElevation.reduce((best, a) => a.elevationGain > best.elevationGain ? a : best)
    const top5 = [...withElevation].sort((a, b) => b.elevationGain - a.elevationGain).slice(0, 5)
    return { total, avg, max, top5 }
  }, [filtered])

  const weeklyElevationData = useMemo(() => {
    const weeks: Record<string, number> = {}
    for (const act of filtered) {
      if (!act.elevationGain) continue
      const d = new Date(act.startTime)
      const day = d.getDay()
      const diff = day === 0 ? -6 : 1 - day
      const monday = new Date(d)
      monday.setDate(d.getDate() + diff)
      const weekKey = monday.toISOString().slice(0, 10)
      weeks[weekKey] = (weeks[weekKey] ?? 0) + act.elevationGain
    }
    return Object.entries(weeks)
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-24)
      .map(([date, elevation]) => ({ date: date.slice(5), elevation: Math.round(elevation) }))
  }, [filtered])

  const weeklyZoneData = useMemo(() => {
    const weeks: Record<string, number[]> = {}
    for (const act of filtered) {
      const d = new Date(act.startTime)
      const day = d.getDay()
      const diff = day === 0 ? -6 : 1 - day
      const monday = new Date(d)
      monday.setDate(d.getDate() + diff)
      const weekKey = monday.toISOString().slice(0, 10)
      if (!weeks[weekKey]) weeks[weekKey] = [0, 0, 0, 0, 0]
      const zones = estimateZonesFromHR(act.avgHR, act.duration, settings.maxHR)
      zones.forEach(z => { weeks[weekKey][z.zone - 1] += z.seconds / 3600 })
    }
    return Object.entries(weeks)
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-24)
      .map(([date, zones]) => ({
        date: date.slice(5),
        z1: +zones[0].toFixed(2),
        z2: +zones[1].toFixed(2),
        z3: +zones[2].toFixed(2),
        z4: +zones[3].toFixed(2),
        z5: +zones[4].toFixed(2),
      }))
  }, [filtered, settings.maxHR])

  return (
    <div className="flex-1 p-6 overflow-y-auto">
      <div className="flex items-start justify-between mb-6">
        <div>
          <h1 className="text-xl font-bold text-slate-100">Análisis de Zonas</h1>
          <p className="text-sm text-slate-500 mt-0.5">Distribución del tiempo por zonas de FC</p>
        </div>
        <div className="flex bg-slate-800 rounded-lg p-0.5 gap-0.5">
          {(['all', 'running', 'cycling', 'swimming'] as const).map(s => (
            <button
              key={s}
              onClick={() => setSport(s)}
              className={`px-3 py-1.5 rounded-md text-sm transition-colors ${
                sport === s ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {s === 'all' ? 'Todos' : s === 'running' ? '🏃' : s === 'cycling' ? '🚴' : '🏊'}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-3 mb-8">
        {HR_ZONE_DEFS.map((def, i) => {
          const pct = totalSeconds > 0 ? (zoneSeconds[i] / totalSeconds) * 100 : 0
          return (
            <div key={def.zone} className="flex items-center gap-4">
              <div className="w-6 text-xs font-medium" style={{ color: def.color }}>Z{def.zone}</div>
              <div className="w-24 text-xs text-slate-400">{def.name}</div>
              <div className="flex-1 bg-slate-800 rounded-full h-3">
                <div
                  className="h-3 rounded-full transition-all"
                  style={{ width: `${pct}%`, background: def.color }}
                />
              </div>
              <div className="w-16 text-xs text-slate-300 text-right font-mono">{formatDuration(zoneSeconds[i])}</div>
              <div className="w-10 text-xs text-slate-500 text-right">{pct.toFixed(0)}%</div>
            </div>
          )
        })}
      </div>

      {weeklyZoneData.length > 0 && (
        <div className="bg-slate-800/60 border border-slate-700/50 rounded-xl p-4">
          <div className="text-xs text-slate-500 uppercase tracking-wider mb-4">Distribución semanal (últimas 24 semanas)</div>
          <ResponsiveContainer width="100%" height={280}>
            <BarChart data={weeklyZoneData} margin={{ top: 5, right: 10, bottom: 5, left: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
              <XAxis dataKey="date" tick={{ fill: '#64748b', fontSize: 10 }} />
              <YAxis tick={{ fill: '#64748b', fontSize: 10 }} unit="h" />
              <Tooltip
                contentStyle={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 8, fontSize: 12 }}
                labelStyle={{ color: '#94a3b8' }}
                formatter={(v: unknown) => [`${Number(v).toFixed(1)}h`]}
              />
              {HR_ZONE_DEFS.map(def => (
                <Bar key={def.zone} dataKey={`z${def.zone}`} name={def.name} stackId="a" fill={def.color} />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}

      {elevationStats && (
        <div className="mt-8 space-y-4">
          <h2 className="text-sm font-semibold text-slate-300 uppercase tracking-wider">Desnivel acumulado</h2>

          <div className="grid grid-cols-3 gap-3">
            <div className="bg-slate-800/60 border border-slate-700/50 rounded-xl p-4">
              <div className="text-xs text-slate-500 mb-1">Total</div>
              <div className="text-2xl font-bold text-emerald-400">{formatElevation(elevationStats.total)}</div>
            </div>
            <div className="bg-slate-800/60 border border-slate-700/50 rounded-xl p-4">
              <div className="text-xs text-slate-500 mb-1">Media por actividad</div>
              <div className="text-2xl font-bold text-slate-100">{formatElevation(elevationStats.avg)}</div>
            </div>
            <div className="bg-slate-800/60 border border-slate-700/50 rounded-xl p-4">
              <div className="text-xs text-slate-500 mb-1">Récord en una salida</div>
              <div className="text-2xl font-bold text-amber-400">{formatElevation(elevationStats.max.elevationGain)}</div>
              <div className="text-xs text-slate-500 mt-1 truncate">{elevationStats.max.title}</div>
            </div>
          </div>

          {weeklyElevationData.length > 0 && (
            <div className="bg-slate-800/60 border border-slate-700/50 rounded-xl p-4">
              <div className="text-xs text-slate-500 uppercase tracking-wider mb-4">Desnivel semanal (últimas 24 semanas)</div>
              <ResponsiveContainer width="100%" height={220}>
                <BarChart data={weeklyElevationData} margin={{ top: 5, right: 10, bottom: 5, left: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
                  <XAxis dataKey="date" tick={{ fill: '#64748b', fontSize: 10 }} />
                  <YAxis tick={{ fill: '#64748b', fontSize: 10 }} unit="m" />
                  <Tooltip
                    contentStyle={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 8, fontSize: 12 }}
                    labelStyle={{ color: '#94a3b8' }}
                    formatter={(v: unknown) => [`${Number(v).toLocaleString('es-ES')} m`, 'Desnivel']}
                  />
                  <Bar dataKey="elevation" fill="#10b981" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}

          <div className="bg-slate-800/60 border border-slate-700/50 rounded-xl p-4">
            <div className="text-xs text-slate-500 uppercase tracking-wider mb-3">Top 5 actividades por desnivel</div>
            <div className="space-y-2">
              {elevationStats.top5.map((act, i) => (
                <div key={act.id} className="flex items-center gap-3">
                  <div className="w-5 text-xs font-bold text-slate-500 text-right">{i + 1}</div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm text-slate-200 truncate">{act.title}</div>
                    <div className="text-xs text-slate-500">{formatDate(act.startTime)}</div>
                  </div>
                  <div className="text-sm font-mono font-semibold text-emerald-400">{formatElevation(act.elevationGain)}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      <p className="mt-4 text-xs text-slate-600">
        Zonas estimadas en base a FC media y FCmax configurada ({settings.maxHR} bpm).
      </p>
    </div>
  )
}
