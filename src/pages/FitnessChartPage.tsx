import { useMemo, useState } from 'react'
import { useActivityStore } from '../stores/activityStore'
import { calculateFitnessHistory } from '../utils/calculations'
import { formatShortDate } from '../utils/formatters'
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, ReferenceLine, ReferenceArea, Legend
} from 'recharts'

const RANGES = [
  { label: '3 meses', days: 90 },
  { label: '6 meses', days: 180 },
  { label: '1 año', days: 365 },
  { label: 'Todo', days: Infinity },
]

type FitnessPoint = {
  date: string
  ctl: number
  atl: number
  tsb: number
}

const round1 = (value: number) => Math.round(value * 10) / 10

const signed = (value: number, decimals = 0) => {
  const rounded = decimals === 0 ? Math.round(value) : round1(value)
  return `${rounded > 0 ? '+' : ''}${rounded}`
}

const getPointDaysAgo = (history: FitnessPoint[], days: number) => {
  if (history.length === 0) return undefined

  const target = new Date(`${history[history.length - 1].date}T12:00:00`)
  target.setDate(target.getDate() - days)
  const targetDate = target.toISOString().slice(0, 10)

  for (let index = history.length - 1; index >= 0; index -= 1) {
    if (history[index].date <= targetDate) return history[index]
  }

  return history[0]
}

const getFormStatus = (tsb: number) => {
  if (tsb > 10) return { label: '😴 Muy descansado', color: '#38bdf8' }
  if (tsb > 5) return { label: '😊 Descansado', color: '#22c55e' }
  if (tsb >= -5) return { label: '✅ Equilibrado', color: '#84cc16' }
  if (tsb >= -15) return { label: '💪 Carga productiva', color: '#eab308' }
  if (tsb >= -25) return { label: '😓 Fatiga alta', color: '#f97316' }
  return { label: '🔴 Riesgo de sobrecarga', color: '#ef4444' }
}

const getTrainingMessage = (tsb: number, ctl7Change: number, ctl28Change: number) => {
  if (tsb < -25) {
    return 'La fatiga es muy alta. Prioriza recuperación y evita encadenar otra sesión exigente.'
  }
  if (tsb < -15) {
    return 'Estás acumulando bastante fatiga. Conviene introducir una sesión suave o descanso antes de otra carga intensa.'
  }
  if (tsb <= -5 && ctl28Change > 0) {
    return 'La carga está siendo productiva: el fitness sube y la fatiga sigue dentro de una zona razonable.'
  }
  if (tsb > 10 && ctl7Change < 0) {
    return 'Estás muy fresco, pero el fitness reciente está bajando. Puede ser una descarga planificada o falta de continuidad.'
  }
  if (tsb > 5) {
    return 'Estás descansado. Es una buena situación para competir o realizar una sesión de calidad.'
  }
  if (ctl28Change > 0) {
    return 'Tu carga está equilibrada y el fitness mantiene una evolución positiva.'
  }
  if (ctl28Change < -1) {
    return 'El fitness lleva varias semanas descendiendo. Revisa si la reducción de carga es intencionada.'
  }
  return 'Tu estado es estable. Valora las sensaciones, el sueño y la recuperación junto con estos datos.'
}

export default function FitnessChartPage() {
  const activities = useActivityStore(s => s.activities)
  const settings = useActivityStore(s => s.settings)
  const [range, setRange] = useState(180)

  const fitnessHistory = useMemo(
    () => calculateFitnessHistory(activities, settings) as FitnessPoint[],
    [activities, settings]
  )

  const data = useMemo(() => {
    if (range === Infinity) return fitnessHistory
    const cutoff = new Date()
    cutoff.setDate(cutoff.getDate() - range)
    const cutStr = cutoff.toISOString().slice(0, 10)
    return fitnessHistory.filter(p => p.date >= cutStr)
  }, [fitnessHistory, range])

  const current = fitnessHistory[fitnessHistory.length - 1]

  const evolution = useMemo(() => {
    if (!current) return undefined

    const sevenDaysAgo = getPointDaysAgo(fitnessHistory, 7)
    const twentyEightDaysAgo = getPointDaysAgo(fitnessHistory, 28)
    const recent28 = fitnessHistory.slice(-28)
    const recent7 = fitnessHistory.slice(-7)

    const ctl7Change = current.ctl - (sevenDaysAgo?.ctl ?? current.ctl)
    const ctl28Change = current.ctl - (twentyEightDaysAgo?.ctl ?? current.ctl)
    const averageTsb7 = recent7.length
      ? recent7.reduce((sum, point) => sum + point.tsb, 0) / recent7.length
      : current.tsb
    const minimumTsb28 = recent28.length
      ? Math.min(...recent28.map(point => point.tsb))
      : current.tsb

    const trend = ctl28Change > 3
      ? 'Subiendo con claridad'
      : ctl28Change > 0.5
      ? 'Subiendo gradualmente'
      : ctl28Change < -3
      ? 'Bajando con claridad'
      : ctl28Change < -0.5
      ? 'Bajando gradualmente'
      : 'Estable'

    return {
      ctl7Change,
      ctl28Change,
      averageTsb7,
      minimumTsb28,
      trend,
      message: getTrainingMessage(current.tsb, ctl7Change, ctl28Change),
    }
  }, [current, fitnessHistory])

  const formStatus = current ? getFormStatus(current.tsb) : undefined

  return (
    <div className="flex-1 p-6 overflow-y-auto">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between mb-6">
        <div>
          <h1 className="text-xl font-bold text-slate-100">Fitness & Forma</h1>
          <p className="text-sm text-slate-500 mt-0.5">Evolución de carga CTL/ATL/TSB para ciclismo</p>
        </div>
        <div className="flex bg-slate-800 rounded-lg p-0.5 gap-0.5 self-start">
          {RANGES.map(r => (
            <button
              key={r.days}
              onClick={() => setRange(r.days)}
              className={`px-3 py-1.5 rounded-md text-sm transition-colors ${
                range === r.days ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>

      {current && evolution && formStatus && (
        <>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-3">
            <div className="bg-slate-800/60 border border-blue-500/20 rounded-xl p-4">
              <div className="text-xs text-slate-500 uppercase tracking-wider">Fitness (CTL)</div>
              <div className="text-3xl font-bold text-blue-400 mt-1">{Math.round(current.ctl)}</div>
              <div className="text-xs text-slate-500 mt-1">
                7 días: <span className={evolution.ctl7Change >= 0 ? 'text-emerald-400' : 'text-rose-400'}>{signed(evolution.ctl7Change, 1)}</span>
              </div>
            </div>
            <div className="bg-slate-800/60 border border-orange-500/20 rounded-xl p-4">
              <div className="text-xs text-slate-500 uppercase tracking-wider">Fatiga (ATL)</div>
              <div className="text-3xl font-bold text-orange-400 mt-1">{Math.round(current.atl)}</div>
              <div className="text-xs text-slate-500 mt-1">Carga aguda de los últimos 7 días</div>
            </div>
            <div className="bg-slate-800/60 border border-green-500/20 rounded-xl p-4">
              <div className="text-xs text-slate-500 uppercase tracking-wider">Forma (TSB)</div>
              <div className="text-3xl font-bold mt-1" style={{ color: formStatus.color }}>
                {signed(current.tsb)}
              </div>
              <div className="text-xs text-slate-400 mt-1">{formStatus.label}</div>
            </div>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
            <div className="bg-slate-900/40 border border-slate-700/50 rounded-xl p-3">
              <div className="text-[11px] uppercase tracking-wider text-slate-500">Fitness 4 semanas</div>
              <div className={`text-lg font-semibold mt-1 ${evolution.ctl28Change >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                {signed(evolution.ctl28Change, 1)} CTL
              </div>
            </div>
            <div className="bg-slate-900/40 border border-slate-700/50 rounded-xl p-3">
              <div className="text-[11px] uppercase tracking-wider text-slate-500">Tendencia</div>
              <div className="text-lg font-semibold text-slate-200 mt-1">{evolution.trend}</div>
            </div>
            <div className="bg-slate-900/40 border border-slate-700/50 rounded-xl p-3">
              <div className="text-[11px] uppercase tracking-wider text-slate-500">TSB medio 7 días</div>
              <div className="text-lg font-semibold text-slate-200 mt-1">{signed(evolution.averageTsb7, 1)}</div>
            </div>
            <div className="bg-slate-900/40 border border-slate-700/50 rounded-xl p-3">
              <div className="text-[11px] uppercase tracking-wider text-slate-500">Mayor fatiga 4 semanas</div>
              <div className={`text-lg font-semibold mt-1 ${evolution.minimumTsb28 < -25 ? 'text-red-400' : evolution.minimumTsb28 < -15 ? 'text-orange-400' : 'text-slate-200'}`}>
                {signed(evolution.minimumTsb28, 1)} TSB
              </div>
            </div>
          </div>

          <div className="mb-6 rounded-xl border border-cyan-500/20 bg-cyan-500/5 p-4">
            <div className="text-xs uppercase tracking-wider text-cyan-400">Lectura actual</div>
            <p className="mt-1 text-sm leading-6 text-slate-300">{evolution.message}</p>
          </div>
        </>
      )}

      {data.length > 0 ? (
        <div className="bg-slate-800/60 border border-slate-700/50 rounded-xl p-4">
          <ResponsiveContainer width="100%" height={390}>
            <LineChart data={data} margin={{ top: 5, right: 20, bottom: 5, left: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
              <XAxis
                dataKey="date"
                tick={{ fill: '#64748b', fontSize: 11 }}
                tickFormatter={d => formatShortDate(d)}
                interval={Math.max(0, Math.floor(data.length / 8))}
              />
              <YAxis tick={{ fill: '#64748b', fontSize: 11 }} />
              <Tooltip
                contentStyle={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 8, fontSize: 12 }}
                labelStyle={{ color: '#94a3b8' }}
                labelFormatter={label => formatShortDate(String(label))}
                formatter={(value: unknown, name: unknown) => [round1(Number(value)), String(name)]}
              />
              <Legend wrapperStyle={{ fontSize: 12, color: '#94a3b8' }} />
              <ReferenceArea y1={-15} y2={5} fill="#22c55e" fillOpacity={0.04} />
              <ReferenceLine y={5} stroke="#22c55e" strokeOpacity={0.35} strokeDasharray="4 4" />
              <ReferenceLine y={-15} stroke="#f59e0b" strokeOpacity={0.45} strokeDasharray="4 4" />
              <ReferenceLine y={-25} stroke="#ef4444" strokeOpacity={0.45} strokeDasharray="4 4" />
              <ReferenceLine y={0} stroke="#64748b" strokeDasharray="4 4" />
              <Line type="monotone" dataKey="ctl" name="Fitness (CTL)" stroke="#3b82f6" dot={false} strokeWidth={2} />
              <Line type="monotone" dataKey="atl" name="Fatiga (ATL)" stroke="#f97316" dot={false} strokeWidth={2} />
              <Line type="monotone" dataKey="tsb" name="Forma (TSB)" stroke="#22c55e" dot={false} strokeWidth={1.5} strokeDasharray="4 2" />
            </LineChart>
          </ResponsiveContainer>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-500">
            <span><span className="text-green-400">−15 a +5</span>: carga útil / equilibrio</span>
            <span><span className="text-orange-400">menos de −15</span>: fatiga alta</span>
            <span><span className="text-red-400">menos de −25</span>: sobrecarga potencial</span>
          </div>
        </div>
      ) : (
        <div className="text-center py-16 text-slate-500 text-sm">
          No hay suficientes datos para calcular el modelo de carga.
        </div>
      )}

      <div className="mt-6 bg-slate-800/40 border border-slate-700/50 rounded-xl p-4 text-xs text-slate-500 space-y-1">
        <p><span className="text-blue-400">Fitness (CTL)</span> — Media exponencial de 42 días del TSS diario. Su cambio indica si tu base está creciendo o cayendo.</p>
        <p><span className="text-orange-400">Fatiga (ATL)</span> — Media exponencial de 7 días. Reacciona rápido a las semanas exigentes.</p>
        <p><span className="text-green-400">Forma (TSB)</span> = CTL − ATL. Un valor negativo moderado suele representar carga productiva; uno muy negativo exige vigilar la recuperación.</p>
        <p className="pt-1 text-slate-600">Estos indicadores no sustituyen tus sensaciones, sueño, pulso en reposo ni signos de enfermedad o lesión.</p>
      </div>
    </div>
  )
}