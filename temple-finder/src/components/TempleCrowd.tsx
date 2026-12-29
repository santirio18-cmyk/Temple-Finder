import { useEffect, useMemo, useState } from 'react'
import { Users } from 'lucide-react'
import {
  crowdLevel,
  fetchTempleCrowd,
  localNowParts,
  quietWindow,
  type CrowdForecast,
} from '../services/crowdService'

type TempleCrowdProps = {
  name: string
  address: string
}

const TONE_CLASS = {
  quiet: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  moderate: 'bg-amber-50 text-amber-800 border-amber-200',
  busy: 'bg-orange-50 text-orange-800 border-orange-200',
  peak: 'bg-red-50 text-red-800 border-red-200',
  closed: 'bg-neutral-50 text-neutral-600 border-neutral-200',
}

const BAR_CLASS = {
  quiet: 'bg-emerald-400',
  moderate: 'bg-amber-400',
  busy: 'bg-orange-500',
  peak: 'bg-red-500',
  closed: 'bg-neutral-300',
}

export default function TempleCrowd({ name, address }: TempleCrowdProps) {
  const [forecast, setForecast] = useState<CrowdForecast | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)
    fetchTempleCrowd(name, address)
      .then((result) => {
        if (cancelled) return
        if (result.ok) {
          setForecast(result.forecast)
        } else if (!result.configured || result.reason === 'not_configured') {
          setError('Usual crowd hours will show here shortly.')
        } else {
          setError(result.message)
        }
      })
      .catch(() => {
        if (!cancelled) setError('Could not load crowd forecast.')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [name, address])

  const view = useMemo(() => {
    if (!forecast) return null
    const now = localNowParts(forecast.timezone || 'Asia/Kolkata')
    const today = forecast.days.find((day) => day.dayInt === now.dayInt) || forecast.days[0]
    const current = today.hours.find((item) => item.hour === now.hour) || today.hours[0]
    const level = crowdLevel(current.busyness, current.intensity)
    const window = quietWindow(today)
    const quietest = [...forecast.days].sort((a, b) => b.dayRankMean - a.dayRankMean)[0]
    const chartHours = today.hours.filter((item) => item.hour >= 6 && item.hour <= 21)
    return { today, current, level, window, quietest, chartHours, now }
  }, [forecast])

  return (
    <div className="bg-white rounded-2xl shadow-sm p-6 mb-6">
      <div className="flex items-start gap-3 mb-4">
        <div className="w-10 h-10 rounded-full bg-orange-50 flex items-center justify-center flex-shrink-0">
          <Users className="w-5 h-5 text-darshanam-orange" />
        </div>
        <div>
          <h3 className="text-lg font-bold text-darshanam-brown">Crowd & best time to visit</h3>
          <p className="text-sm text-darshanam-brown-light">
            Plan darshan around quieter hours. This is a usual pattern, not a live headcount.
          </p>
        </div>
      </div>

      {loading && <p className="text-sm text-darshanam-brown-light">Checking usual crowd pattern…</p>}

      {!loading && error && (
        <p className="text-sm text-darshanam-brown-light">{error}</p>
      )}

      {!loading && view && (
        <>
          <div className={`rounded-xl border px-4 py-3 mb-4 ${TONE_CLASS[view.level.tone]}`}>
            <p className="font-semibold">{view.level.label} right now</p>
            <p className="text-sm mt-1">
              {view.level.tone === 'quiet' || view.level.tone === 'moderate'
                ? 'A calmer window for darshan.'
                : view.window
                  ? `Quieter later today around ${view.window}.`
                  : 'Peak hours are usually shorter if you can wait.'}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3 mb-4">
            <div className="rounded-xl bg-darshanam-cream/70 p-3">
              <p className="text-xs uppercase tracking-wide text-darshanam-brown-light">Quietest today</p>
              <p className="font-semibold text-darshanam-brown mt-1">{view.window || 'Not enough data'}</p>
            </div>
            <div className="rounded-xl bg-darshanam-cream/70 p-3">
              <p className="text-xs uppercase tracking-wide text-darshanam-brown-light">Quietest day</p>
              <p className="font-semibold text-darshanam-brown mt-1">{view.quietest?.dayText || '—'}</p>
            </div>
          </div>

          <p className="text-sm font-medium text-darshanam-brown mb-2">Today’s usual pattern</p>
          <div className="flex items-end gap-1 h-24 mb-2">
            {view.chartHours.map((item) => {
              const tone = crowdLevel(item.busyness, item.intensity).tone
              const height = Math.max(8, item.busyness)
              const isNow = item.hour === view.now.hour
              return (
                <div key={item.hour} className="flex-1 flex flex-col items-center justify-end h-full">
                  <div
                    title={`${item.label}: ${item.busyness}`}
                    className={`w-full rounded-t ${BAR_CLASS[tone]} ${isNow ? 'ring-2 ring-darshanam-brown/40' : ''}`}
                    style={{ height: `${height}%` }}
                  />
                </div>
              )
            })}
          </div>
          <div className="flex justify-between text-[10px] text-darshanam-brown-light mb-3">
            <span>6 AM</span>
            <span>12 PM</span>
            <span>9 PM</span>
          </div>

          {forecast?.dwellMinutes ? (
            <p className="text-sm text-darshanam-brown-light mb-2">
              Typical visit lasts about {forecast.dwellMinutes} minutes.
            </p>
          ) : null}

          <p className="text-xs text-darshanam-brown-light">
            100 means this temple’s usual weekly peak, not 100 people. Festival days can be busier than this forecast.
          </p>
        </>
      )}
    </div>
  )
}
