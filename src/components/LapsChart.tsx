import {
  ComposedChart, Bar, Line, XAxis, YAxis, Tooltip, Cell, ResponsiveContainer,
} from 'recharts'
import type { Lap, Sport } from '../types/garmin'
import { useActivityStore } from '../stores/activityStore'
import { formatPace, formatDuration } from '../utils/formatters'
import { HR_ZONE_DEFS, getZoneBPM, hrZoneForBPM } from '../utils/calculations'
import { lapPoints, lapDrift } from '../utils/laps'
import type { LapPoint } from '../utils/laps'

const NO_HR = '#334155'
const HR_LINE = '#e2e8f0'

function zoneColor(hr: number | null, maxHR: number): string {
  if (hr == null || !(maxHR > 0)) return NO_HR
  return HR_ZONE_DEFS[hrZoneForBPM(hr, maxHR) - 1]?.color ?? NO_HR
}

function lapPace(p: LapPoint, sport: Sport): string {
  if (sport === 'cycling') return p.speed != null ? `${p.speed.toFixed(1)} km/h` : '–'
  return formatPace(p.avgPace)
}

interface LapTooltipProps {
  active?: boolean
  payload?: ReadonlyArray<{ payload?: LapPoint }>
  maxHR: number
  sport: Sport
}

function LapTooltip({ active, payload, maxHR, sport }: LapTooltipProps) {
  const p = active ? payload?.[0]?.payload : undefined
  if (!p) return null
  const zone = p.avgHR != null && maxHR > 0 ? HR_ZONE_DEFS[hrZoneForBPM(p.avgHR, maxHR) - 1] : undefined
  return (
    <div
      className="text-slate-200"
      style={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 8, fontSize: 11, padding: '6px 8px' }}
    >
      Vuelta {p.n} · {p.distance.toFixed(2)} km · {formatDuration(p.duration)} · {lapPace(p, sport)} ·{' '}
      {p.avgHR != null ? `${p.avgHR} bpm` : 'sin FC'}
      {zone && <span style={{ color: zone.color }}> · Z{zone.zone}</span>}
    </div>
  )
}

// Bars: lap speed (height) coloured by the zone of the lap's average HR. Line: average HR.
export default function LapsChart({ laps, sport }: { laps: Lap[]; sport: Sport }) {
  const maxHR = useActivityStore(s => s.settings.maxHR)
  const data = lapPoints(laps)
  const zones = getZoneBPM(maxHR)

  return (
    <div className="mb-4">
      <ResponsiveContainer width="100%" height={200}>
        <ComposedChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: 4 }}>
          <XAxis dataKey="n" tick={{ fill: '#64748b', fontSize: 10 }} interval="preserveStartEnd" tickLine={false} />
          <YAxis yAxisId="speed" hide />
          <YAxis yAxisId="hr" hide domain={['dataMin-5', 'dataMax+5']} />
          <Tooltip content={<LapTooltip maxHR={maxHR} sport={sport} />} cursor={{ fill: '#334155', fillOpacity: 0.3 }} />
          <Bar yAxisId="speed" dataKey="speed" isAnimationActive={false}>
            {data.map(p => (
              <Cell key={p.n} fill={zoneColor(p.avgHR, maxHR)} />
            ))}
          </Bar>
          <Line
            yAxisId="hr" type="monotone" dataKey="avgHR" stroke={HR_LINE} strokeWidth={1.5}
            dot={false} isAnimationActive={false} connectNulls
          />
        </ComposedChart>
      </ResponsiveContainer>
      <div className="flex flex-wrap gap-x-3 gap-y-1 mt-1 text-[11px] text-slate-400">
        {HR_ZONE_DEFS.map((def, i) => (
          <span key={def.zone} className="inline-flex items-center gap-1">
            <span className="inline-block w-2 h-2 rounded-sm" style={{ background: def.color }} />
            Z{def.zone} {i === 0 ? `<${zones[1].low}` : `${zones[i].low}-${zones[i].high}`}
          </span>
        ))}
        <span className="inline-flex items-center gap-1">
          <span className="inline-block w-3 h-px" style={{ background: HR_LINE }} />
          FC media
        </span>
      </div>
      <p className="text-xs text-slate-500 mt-1">
        Altura: velocidad de la vuelta. Color: zona de su FC media, según la FC máxima de Ajustes ({maxHR} bpm).
      </p>
    </div>
  )
}

// Aerobic decoupling from laps: how much efficiency (speed per heartbeat) dropped in the second half.
export function LapDrift({ laps }: { laps: Lap[] }) {
  const d = lapDrift(laps)
  if (!d) return null
  const half = (label: string, h: { km: number; seconds: number; hr: number }) =>
    `${label}: ${h.km.toFixed(2)} km a ${formatPace(h.seconds / h.km)} y ${Math.round(h.hr)} bpm`
  return (
    <div className="mb-4 bg-slate-800/40 border border-slate-700 rounded-lg px-3 py-2.5">
      <div className="text-sm text-slate-200">
        Deriva ritmo:FC entre mitades: <span className="font-mono">{d.pct.toFixed(1)} %</span>
      </div>
      <div className="text-xs text-slate-500 mt-0.5">
        {half('1.ª mitad', d.first)} · {half('2.ª mitad', d.second)}
      </div>
      <p className="text-xs text-slate-400 mt-2">
        Aproximada a partir de las vueltas. Positiva: la FC subió para el mismo ritmo. En un rodaje
        aeróbico a ritmo constante, por debajo de un 5 % suele indicar buena base para esa duración.
        No se calcula en sesiones de series ni con menos de 4 vueltas.
      </p>
    </div>
  )
}
