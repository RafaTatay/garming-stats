import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useActivityStore } from '../stores/activityStore'
import { formatPace, formatShortDate } from '../utils/formatters'
import { SHOE_RECENT_DAYS, findDoubleAssignments, sortShoes, summarizeShoe } from '../utils/calculations'
import type { DoubleAssignment, ShoeSummary } from '../utils/calculations'
import type { GearData } from '../types/garmin'

const GARMIN_ACTIVITY_URL = 'https://connect.garmin.com/modern/activity/'

const km = (n: number, decimals = 1) => `${n.toFixed(decimals)} km`
// The limit with the same precision as the comparison: 643.7 shown as 644 would look not reached
const limitKm = (n: number) => km(n, Number.isInteger(n) ? 0 : 1)

function longDate(isoDate: string): string {
  return new Date(isoDate.slice(0, 10) + 'T00:00:00').toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' })
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-xs text-slate-500 uppercase tracking-wider">{label}</div>
      <div className="text-sm font-medium text-slate-200 tabular-nums mt-0.5">{value}</div>
    </div>
  )
}

function WearBar({ total, max, over }: { total: number; max: number; over: boolean }) {
  const pct = Math.min(100, (total / max) * 100)
  return (
    <div className="mt-2">
      <div className="h-2 rounded-full bg-slate-700/60 overflow-hidden">
        <div className="h-full rounded-full" style={{ width: `${pct}%`, background: over ? '#f59e0b' : '#3b82f6' }} />
      </div>
      {over && <p className="mt-1.5 text-xs text-amber-300">Supera el límite que tienes puesto en Garmin Connect</p>}
    </div>
  )
}

function ShoeCard({ s }: { s: ShoeSummary }) {
  const shoe = s.shoe
  const total = shoe.totalKm
  const max = shoe.maximumKm

  return (
    <div className="bg-slate-800/60 border border-slate-700/50 rounded-xl p-4">
      <div className="flex items-baseline gap-2">
        <h2 className="flex-1 min-w-0 text-sm font-medium text-slate-200 truncate">{shoe.name}</h2>
        {s.retired && <span className="shrink-0 text-xs text-slate-500 uppercase tracking-wider">Retirada</span>}
      </div>
      <div className="text-xs text-slate-500 mt-0.5">
        {shoe.dateBegin ? `Desde el ${longDate(shoe.dateBegin)}` : 'Sin fecha de alta'}
        {shoe.dateEnd && ` · retirada el ${longDate(shoe.dateEnd)}`}
      </div>

      <div className="mt-4 flex items-baseline gap-1.5">
        <span className="text-2xl font-bold text-slate-100 tabular-nums">{total !== null ? total.toFixed(1) : '–'}</span>
        <span className="text-sm text-slate-400">km</span>
        {max ? <span className="text-sm text-slate-500">/ {limitKm(max)}</span> : null}
        {max && total !== null ? (
          <span className="ml-auto text-xs text-slate-500 tabular-nums">{Math.round((total / max) * 100)}%</span>
        ) : null}
      </div>
      {max && total !== null ? <WearBar total={total} max={max} over={s.overLimit} /> : null}

      <div className="mt-4 grid grid-cols-3 gap-3">
        <Stat label="Actividades" value={shoe.totalActivities !== null ? String(shoe.totalActivities) : '–'} />
        <Stat label="Últimas 4 sem." value={s.recentKm !== null ? km(s.recentKm) : '–'} />
        <Stat label="Último uso" value={s.lastUsed ? longDate(s.lastUsed) : '–'} />
      </div>

      {!s.hasActivityList ? (
        <p className="mt-4 text-xs text-slate-500">
          Garmin no ha dado la lista de actividades de esta zapatilla: sin km recientes, último uso ni carreras.
        </p>
      ) : s.lastRuns.length > 0 ? (
        <div className="mt-4">
          <div className="text-xs text-slate-500 uppercase tracking-wider mb-1">Últimas carreras</div>
          <table className="w-full text-sm">
            <tbody>
              {s.lastRuns.map(a => (
                <tr key={a.id} className="border-b border-slate-700/40 last:border-0 hover:bg-slate-800/40">
                  <td className="py-2 pr-3 text-xs text-slate-500 whitespace-nowrap">{formatShortDate(a.startTime)}</td>
                  <td className="py-2 pr-3 max-w-0 w-full truncate">
                    <Link to={`/activity/${a.id}`} className="text-blue-400 hover:text-blue-300">{a.title}</Link>
                  </td>
                  <td className="py-2 pr-3 font-mono text-slate-200 text-right whitespace-nowrap">{km(a.distance, 2)}</td>
                  <td className="py-2 font-mono text-slate-400 text-right whitespace-nowrap">{formatPace(a.avgPace)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="mt-4 text-xs text-slate-500">
          {shoe.activityIds.length === 0 ? 'Todavía sin actividades en Garmin Connect.' : 'Ninguna carrera suya en las actividades descargadas.'}
        </p>
      )}

      {s.hasActivityList && s.inHistory < shoe.activityIds.length && (
        <p className="mt-2 text-xs text-slate-600">
          {shoe.activityIds.length - s.inHistory} de sus {shoe.activityIds.length} actividades no están descargadas.
        </p>
      )}
    </div>
  )
}

function DoubleAssignmentWarning({ items }: { items: DoubleAssignment[] }) {
  const n = items.length
  return (
    <div className="bg-amber-950/40 border border-amber-800/50 rounded-xl p-4 mb-4">
      <h2 className="text-amber-300 font-medium text-sm">
        {n === 1
          ? '1 actividad tiene dos zapatillas asignadas a la vez'
          : `${n} actividades tienen dos zapatillas asignadas a la vez`}
      </h2>
      <p className="text-xs text-slate-400 mt-1">
        Sus km cuentan en las dos. Se corrige en Garmin Connect, dejando una sola zapatilla en la actividad.
      </p>
      <ul className="mt-3 space-y-1.5">
        {items.map(d => (
          <li key={d.id} className="flex items-baseline gap-2 text-xs">
            <span className="shrink-0 w-14 text-slate-500">{d.activity ? formatShortDate(d.activity.startTime) : '–'}</span>
            {d.activity ? (
              <Link to={`/activity/${d.id}`} className="min-w-0 truncate text-blue-400 hover:text-blue-300">{d.activity.title}</Link>
            ) : (
              <span className="text-slate-300">Actividad {d.id}</span>
            )}
            <span className="min-w-0 truncate text-slate-400">· {d.shoes.join(' y ')}</span>
            <a
              href={`${GARMIN_ACTIVITY_URL}${d.id}`}
              target="_blank"
              rel="noopener noreferrer"
              className="ml-auto shrink-0 text-amber-300 hover:text-amber-200"
            >
              Garmin Connect ↗
            </a>
          </li>
        ))}
      </ul>
    </div>
  )
}

export default function Shoes() {
  const activities = useActivityStore(s => s.activities)
  const activitiesLoading = useActivityStore(s => s.loading)
  const loadGear = useActivityStore(s => s.loadGear)
  const [gear, setGear] = useState<GearData | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    loadGear().then(g => {
      setGear(g)
      setLoading(false)
    })
  }, [loadGear])

  const byId = useMemo(() => new Map(activities.map(a => [a.id, a])), [activities])
  const shoes = useMemo(() => gear?.gear ?? [], [gear])
  const { active, retired } = useMemo(() => sortShoes(shoes.map(s => summarizeShoe(s, byId))), [shoes, byId])
  const doubles = useMemo(() => findDoubleAssignments(shoes, byId), [shoes, byId])

  if (loading || activitiesLoading) {
    return (
      <div className="flex-1 flex items-center justify-center text-slate-400 text-sm">
        Cargando zapatillas...
      </div>
    )
  }

  return (
    <div className="flex-1 p-6 overflow-y-auto">
      <h1 className="text-xl font-bold text-slate-100 mb-1">Zapatillas</h1>
      <p className="text-sm text-slate-500 mb-6">Km de cada par dado de alta en Garmin Connect</p>

      {!gear ? (
        <div className="max-w-2xl bg-slate-800/60 border border-slate-700/50 rounded-xl p-6">
          <h2 className="text-slate-200 font-medium mb-2">Aún no hay datos de zapatillas</h2>
          <p className="text-sm text-slate-400">
            Se descargan al sincronizar. Vuelve a ejecutar la sincronización para verlas aquí:
          </p>
          <div className="bg-slate-900 rounded-lg p-4 font-mono text-sm text-slate-300 mt-3">
            python3 fetch/sync.py
          </div>
        </div>
      ) : shoes.length === 0 ? (
        <div className="text-center py-16 text-slate-500 text-sm">
          No tienes zapatillas dadas de alta en Garmin Connect.
        </div>
      ) : (
        <>
          {doubles.length > 0 && <DoubleAssignmentWarning items={doubles} />}

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            {active.map(s => <ShoeCard key={s.shoe.uuid} s={s} />)}
          </div>

          {retired.length > 0 && (
            <details className="mt-6">
              <summary className="text-sm text-slate-400 cursor-pointer hover:text-slate-200">
                Retiradas ({retired.length})
              </summary>
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 mt-3">
                {retired.map(s => <ShoeCard key={s.shoe.uuid} s={s} />)}
              </div>
            </details>
          )}

          <p className="mt-6 text-xs text-slate-500">
            Km totales, límite y número de actividades: los de Garmin Connect. Últimas 4 semanas: los últimos {SHOE_RECENT_DAYS} días,
            hoy incluido, de cualquier actividad descargada con esa zapatilla. Datos del {longDate(gear.syncedAt)}.
          </p>
        </>
      )}
    </div>
  )
}
