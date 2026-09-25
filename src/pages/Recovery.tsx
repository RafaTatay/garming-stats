import { useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { useActivityStore } from '../stores/activityStore'
import MetricCard from '../components/MetricCard'
import type { SleepNight } from '../types/wellness'
import { localIsoDate } from '../utils/date'
import { formatDate, formatShortDate } from '../utils/formatters'
import {
  SLEEP_PHASES, formatMinutes, hrvStatus, latestWith, nightSeries, sleepQuality,
} from '../utils/wellness'
import type { Night } from '../utils/wellness'
import {
  ComposedChart, LineChart, BarChart, Line, Area, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, Legend,
} from 'recharts'

const RANGES = [4, 8, 12, 26]   // weeks
const AXIS_TICK = { fill: '#64748b', fontSize: 11 }
const LEGEND_STYLE = { fontSize: 12, color: '#94a3b8' }

function Section({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) {
  return (
    <div className="bg-slate-800/60 border border-slate-700/50 rounded-xl p-5">
      <div className="mb-4">
        <div className="text-sm font-medium text-slate-200">{title}</div>
        {sub && <div className="text-xs text-slate-500 mt-0.5">{sub}</div>}
      </div>
      {children}
    </div>
  )
}

// Same look as the default recharts tooltip elsewhere in the app, with room for "no data"
function TooltipCard({ date, children }: { date: string; children: ReactNode }) {
  return (
    <div className="px-3 py-2 text-xs space-y-0.5" style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 8 }}>
      <div className="text-slate-400 mb-1">{formatDate(`${date}T12:00:00`)}</div>
      {children}
    </div>
  )
}

const noData = (n: Night) => (
  <div className="text-slate-500">{n.fetched ? 'Sin datos esa noche' : 'Aún sin descargar'}</div>
)

// ─── Last night ───────────────────────────────────────────────────────────────

function SleepPhasesBar({ sleep }: { sleep: SleepNight }) {
  const total = SLEEP_PHASES.reduce((t, p) => t + (sleep[p.key] ?? 0), 0)
  if (!total) return null
  return (
    <div>
      <div className="flex h-3 gap-0.5 rounded-full overflow-hidden">
        {SLEEP_PHASES.map(p => {
          const min = sleep[p.key]
          return min ? <div key={p.key} style={{ width: `${(min / total) * 100}%`, background: p.color }} /> : null
        })}
      </div>
      <div className="flex flex-wrap gap-x-5 gap-y-1 mt-2 text-xs text-slate-400">
        {SLEEP_PHASES.map(p => (
          <span key={p.key} className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm inline-block" style={{ background: p.color }} />
            {p.label} {sleep[p.key] !== undefined ? formatMinutes(sleep[p.key]!) : '–'}
          </span>
        ))}
      </div>
    </div>
  )
}

function LastNight({ today }: { today: string }) {
  const wellness = useActivityStore(s => s.wellness)
  const sleep = latestWith(wellness, 'sleep', today)
  const hrv = latestWith(wellness, 'hrv', today, v => v.lastNight !== undefined)
  const day = latestWith(wellness, 'day', today, v => v.restingHr !== undefined || v.bbWake !== undefined)
  // The watch is not worn every night: a figure from an earlier day says which one
  const from = (date: string | undefined) => (date && date !== today ? `Del ${formatShortDate(date)}` : '')
  const join = (...parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join(' · ') || undefined

  const s = sleep?.value
  const h = hrv?.value
  const d = day?.value
  const status = hrvStatus(h?.status)

  return (
    <section className="mb-6">
      <div className="flex items-baseline justify-between mb-3">
        <div className="text-sm font-medium text-slate-200">Última noche</div>
        <div className="text-xs text-slate-500">
          {sleep ? formatDate(`${sleep.date}T12:00:00`) : 'Sin noches registradas'}
        </div>
      </div>
      <div className="grid grid-cols-4 gap-3">
        <MetricCard
          label="HRV nocturna"
          value={h?.lastNight ?? '–'}
          unit={h?.lastNight !== undefined ? 'ms' : undefined}
          color={status?.color}
          sub={join(from(hrv?.date), status?.label, h?.low !== undefined && h?.upper !== undefined && `rango ${h.low}-${h.upper} ms`)}
        />
        <MetricCard
          label="Sueño"
          value={s?.totalMin !== undefined ? formatMinutes(s.totalMin) : '–'}
          sub={join(
            from(sleep?.date),
            s?.score !== undefined && `${s.score} ${sleepQuality(s.qualifier) ?? ''}`.trim(),
            s?.start && s?.end && `${s.start}-${s.end}`,
          )}
        />
        <MetricCard
          label="Body Battery al despertar"
          value={d?.bbWake ?? '–'}
          sub={join(from(day?.date), d?.bbHigh !== undefined && d?.bbLow !== undefined && `día: ${d.bbLow}-${d.bbHigh}`)}
        />
        <MetricCard
          label="FC en reposo"
          value={d?.restingHr ?? '–'}
          unit={d?.restingHr !== undefined ? 'ppm' : undefined}
          sub={join(from(day?.date), d?.restingHr7d !== undefined && `media 7 días: ${d.restingHr7d} ppm`)}
        />
      </div>
      {s && (
        <div className="mt-3 bg-slate-800/60 border border-slate-700/50 rounded-xl p-4">
          <div className="text-xs text-slate-500 uppercase tracking-wider mb-3">Fases del sueño</div>
          <SleepPhasesBar sleep={s} />
        </div>
      )}
    </section>
  )
}

// ─── Series ───────────────────────────────────────────────────────────────────

function HrvChart({ data }: { data: Night[] }) {
  const rows = data.map(n => {
    const h = n.w?.hrv
    return {
      ...n,
      night: h?.lastNight ?? null,
      week: h?.weeklyAvg ?? null,
      band: h?.low !== undefined && h?.upper !== undefined ? [h.low, h.upper] : null,
    }
  })
  return (
    <ResponsiveContainer width="100%" height={240}>
      <ComposedChart data={rows} margin={{ top: 5, right: 20, bottom: 5, left: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
        <XAxis dataKey="date" tick={AXIS_TICK} tickFormatter={d => formatShortDate(d)} minTickGap={24} />
        <YAxis tick={AXIS_TICK} width={36} domain={['dataMin - 5', 'dataMax + 5']} allowDecimals={false} />
        <Tooltip
          content={({ active, payload }) => {
            const r = payload?.[0]?.payload as (typeof rows)[number] | undefined
            if (!active || !r) return null
            const h = r.w?.hrv
            return (
              <TooltipCard date={r.date}>
                {h ? (
                  <>
                    <div className="text-slate-200">Noche: {h.lastNight ?? '–'} ms{h.status && ` · ${hrvStatus(h.status)?.label}`}</div>
                    <div className="text-slate-400">Media 7 días: {h.weeklyAvg ?? '–'} ms</div>
                    {h.low !== undefined && h.upper !== undefined && (
                      <div className="text-slate-400">Rango equilibrado: {h.low}-{h.upper} ms</div>
                    )}
                  </>
                ) : noData(r)}
              </TooltipCard>
            )
          }}
        />
        <Legend wrapperStyle={LEGEND_STYLE} />
        <Area dataKey="band" name="Rango equilibrado (Garmin)" stroke="none" fill="#64748b" fillOpacity={0.3} isAnimationActive={false} activeDot={false} />
        <Line dataKey="week" name="Media 7 días" stroke="#94a3b8" strokeWidth={1.5} strokeDasharray="4 2" dot={false} activeDot={false} isAnimationActive={false} />
        <Line dataKey="night" name="HRV de la noche" stroke="#3b82f6" strokeWidth={2} dot={{ r: 2.5, fill: '#3b82f6', strokeWidth: 0 }} activeDot={{ r: 4 }} isAnimationActive={false} />
      </ComposedChart>
    </ResponsiveContainer>
  )
}

function SleepChart({ data }: { data: Night[] }) {
  const rows = data.map(n => {
    const s = n.w?.sleep
    return {
      ...n,
      ...Object.fromEntries(SLEEP_PHASES.map(p => [p.key, s?.[p.key] !== undefined ? +(s[p.key]! / 60).toFixed(2) : null])),
    }
  })
  return (
    <ResponsiveContainer width="100%" height={240}>
      <BarChart data={rows} margin={{ top: 5, right: 20, bottom: 5, left: 0 }} barCategoryGap={1}>
        <CartesianGrid strokeDasharray="3 3" stroke="#334155" vertical={false} />
        <XAxis dataKey="date" tick={AXIS_TICK} tickFormatter={d => formatShortDate(d)} minTickGap={24} />
        <YAxis tick={AXIS_TICK} width={36} allowDecimals={false} unit="h" />
        <Tooltip
          cursor={{ fill: '#33415560' }}
          content={({ active, payload }) => {
            const r = payload?.[0]?.payload as (typeof rows)[number] | undefined
            if (!active || !r) return null
            const s = r.w?.sleep
            return (
              <TooltipCard date={r.date}>
                {s ? (
                  <>
                    <div className="text-slate-200">
                      {s.totalMin !== undefined ? formatMinutes(s.totalMin) : '–'}
                      {s.score !== undefined && ` · ${s.score} ${sleepQuality(s.qualifier) ?? ''}`}
                    </div>
                    {s.start && s.end && <div className="text-slate-400">{s.start}-{s.end}</div>}
                    {SLEEP_PHASES.map(p => s[p.key] !== undefined && (
                      <div key={p.key} className="text-slate-400">
                        <span style={{ color: p.color }}>■</span> {p.label}: {formatMinutes(s[p.key]!)}
                      </div>
                    ))}
                  </>
                ) : noData(r)}
              </TooltipCard>
            )
          }}
        />
        <Legend wrapperStyle={LEGEND_STYLE} itemSorter={item => SLEEP_PHASES.findIndex(p => p.key === item.dataKey)} />
        {SLEEP_PHASES.map((p, i) => (
          <Bar
            key={p.key} dataKey={p.key} name={p.label} stackId="sleep" fill={p.color}
            stroke="#1e293b" strokeWidth={1} isAnimationActive={false}
            radius={i === SLEEP_PHASES.length - 1 ? [3, 3, 0, 0] : 0}
          />
        ))}
      </BarChart>
    </ResponsiveContainer>
  )
}

// One measure per chart: resting HR and Body Battery never share an axis
function DailyLine({ data, pick, name, unit, color, domain }: {
  data: Night[]
  pick: (n: Night) => number | undefined
  name: string
  unit: string
  color: string
  domain: [number | string, number | string]
}) {
  const rows = data.map(n => ({ ...n, v: pick(n) ?? null }))
  return (
    <ResponsiveContainer width="100%" height={180}>
      <LineChart data={rows} margin={{ top: 5, right: 20, bottom: 5, left: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
        <XAxis dataKey="date" tick={AXIS_TICK} tickFormatter={d => formatShortDate(d)} minTickGap={24} />
        <YAxis tick={AXIS_TICK} width={36} allowDecimals={false} domain={domain} />
        <Tooltip
          content={({ active, payload }) => {
            const r = payload?.[0]?.payload as (typeof rows)[number] | undefined
            if (!active || !r) return null
            return (
              <TooltipCard date={r.date}>
                {r.v !== null ? <div className="text-slate-200">{name}: {r.v}{unit}</div> : noData(r)}
              </TooltipCard>
            )
          }}
        />
        <Line dataKey="v" name={name} stroke={color} strokeWidth={2} dot={{ r: 2.5, fill: color, strokeWidth: 0 }} activeDot={{ r: 4 }} isAnimationActive={false} />
      </LineChart>
    </ResponsiveContainer>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function Recovery() {
  const wellness = useActivityStore(s => s.wellness)
  const loaded = useActivityStore(s => s.wellnessLoaded)
  const loadWellness = useActivityStore(s => s.loadWellness)
  const [weeks, setWeeks] = useState(8)
  const today = localIsoDate()

  useEffect(() => {
    loadWellness()
  }, [loadWellness])

  const data = useMemo(() => nightSeries(wellness, weeks * 7, today), [wellness, weeks, today])
  const pending = data.filter(n => !n.fetched).length

  return (
    <div className="flex-1 p-6 overflow-y-auto">
      <div className="flex items-start justify-between mb-6">
        <div>
          <h1 className="text-xl font-bold text-slate-100">Recuperación</h1>
          <p className="text-sm text-slate-500 mt-0.5">Sueño, HRV, Body Battery y FC en reposo, noche a noche</p>
        </div>
        {wellness && (
          <div className="flex bg-slate-800 rounded-lg p-0.5 gap-0.5">
            {RANGES.map(w => (
              <button
                key={w}
                onClick={() => setWeeks(w)}
                className={`px-3 py-1.5 rounded-md text-sm transition-colors ${
                  weeks === w ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {w} sem.
              </button>
            ))}
          </div>
        )}
      </div>

      {!wellness ? (
        loaded ? (
          <div className="text-center py-16 text-slate-500 text-sm space-y-2">
            <p>Aún no hay datos de sueño, HRV ni Body Battery.</p>
            <p className="text-xs text-slate-600">
              Se descargan al sincronizar: <code className="text-slate-500">python3 fetch/sync.py</code>
            </p>
          </div>
        ) : (
          <div className="text-center py-16 text-slate-500 text-sm">Cargando…</div>
        )
      ) : (
        <>
          <LastNight today={today} />

          <div className="space-y-4">
            <Section title="HRV nocturna" sub="Media de la noche frente a la línea base de Garmin · ms">
              <HrvChart data={data} />
            </Section>

            <Section title="Sueño" sub="Horas por fase">
              <SleepChart data={data} />
            </Section>

            <div className="grid grid-cols-2 gap-4">
              <Section title="FC en reposo" sub="ppm">
                <DailyLine data={data} pick={n => n.w?.day?.restingHr} name="FC en reposo" unit=" ppm" color="#ef4444" domain={['dataMin - 3', 'dataMax + 3']} />
              </Section>
              <Section title="Body Battery al despertar" sub="0-100">
                <DailyLine data={data} pick={n => n.w?.day?.bbWake} name="Body Battery" unit="" color="#22c55e" domain={[0, 100]} />
              </Section>
            </div>
          </div>

          <div className="mt-6 bg-slate-800/40 border border-slate-700/50 rounded-xl p-4 text-xs text-slate-500 space-y-1">
            <p>Los valores son los de Garmin Connect, sin recalcular. Una noche sin reloj es un hueco en la gráfica, no un cero.</p>
            {pending > 0 && (
              <p>
                Faltan {pending} {pending === 1 ? 'día' : 'días'} de este periodo por descargar: cada sincronización completa unas semanas más del histórico.
              </p>
            )}
            {wellness.syncedAt && (
              <p>Última descarga: {formatDate(wellness.syncedAt)}, {wellness.syncedAt.slice(11, 16)}</p>
            )}
          </div>
        </>
      )}
    </div>
  )
}
