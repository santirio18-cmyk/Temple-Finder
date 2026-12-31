import { useEffect, useMemo, useState } from 'react'
import { Users } from 'lucide-react'
import {
  busiestWindow,
  crowdLevel,
  expectedCrowdLabel,
  fetchTempleCrowd,
  fetchTempleLiveCrowd,
  liveCrowdLevel,
  liveVsUsual,
  localNowParts,
  nextOpenHour,
  quietWindow,
  type CrowdForecast,
  type CrowdLive,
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

const DAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

export default function TempleCrowd({ name, address }: TempleCrowdProps) {
  const [forecast, setForecast] = useState<CrowdForecast | null>(null)
  const [live, setLive] = useState<CrowdLive | null>(null)
  const [liveNote, setLiveNote] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [selectedDay, setSelectedDay] = useState<number | null>(null)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)
    setLive(null)
    setLiveNote(null)
    setSelectedDay(null)

    fetchTempleCrowd(name, address)
      .then(async (result) => {
        if (cancelled) return
        if (!result.ok) {
          if (!result.configured || result.reason === 'not_configured') {
            setError('Crowd timing is not available yet.')
          } else {
            setError('Crowd timing is not available for this temple yet.')
          }
          return
        }

        setForecast(result.forecast)
        const liveResult = await fetchTempleLiveCrowd(name, address, result.forecast.venueId)
        if (cancelled) return
        if (liveResult.ok) {
          setLive(liveResult.live)
          if (!liveResult.live.liveAvailable) {
            setLiveNote('Live crowd is not available right now. Showing the usual crowd for this hour.')
          }
        } else {
          setLiveNote('Live crowd is not available right now. Showing the usual crowd for this hour.')
        }
      })
      .catch(() => {
        if (!cancelled) setError('Could not load crowd timing.')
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
    const dayInt = selectedDay ?? now.dayInt
    const isToday = dayInt === now.dayInt
    const day = forecast.days.find((item) => item.dayInt === dayInt) || forecast.days[0]
    const current = day.hours.find((item) => item.hour === now.hour) || day.hours[0]
    const closedNow = isToday && (current.intensity === 'Closed' || current.busyness === 0)
    const remainingQuiet = quietWindow(day, isToday ? now.hour : 6)
    const morningQuiet = quietWindow(day, 6)
    const nextOpen = nextOpenHour(day, isToday ? now.hour + (closedNow ? 0 : 1) : 6)
    const busy = busiestWindow(day)
    const chartHours = day.hours.filter((item) => item.hour >= 6 && item.hour <= 21)
    const liveReady = Boolean(live?.liveAvailable && live.liveBusyness != null)
    const liveLevel = liveReady ? liveCrowdLevel(live!.liveBusyness as number) : null
    const usualNow = crowdLevel(current.busyness, current.intensity)
    const expectedBusyness =
      live?.forecastedBusyness != null ? live.forecastedBusyness : closedNow ? 0 : current.busyness
    const expectedClosed = closedNow || expectedBusyness <= 0
    const expectedLabel = expectedCrowdLabel(expectedBusyness, expectedClosed)
    const actualLabel = liveReady
      ? liveLevel?.label || 'Not available'
      : 'Not available'
    return {
      day,
      current,
      remainingQuiet,
      morningQuiet,
      nextOpen,
      busy,
      chartHours,
      now,
      closedNow,
      isToday,
      dayInt,
      liveReady,
      liveLevel,
      usualNow,
      expectedLabel,
      actualLabel,
    }
  }, [forecast, live, selectedDay])

  const liveHelp = (() => {
    if (!view) return ''
    if (live?.venueOpen && live.venueOpen.toLowerCase() === 'closed') {
      return view.nextOpen ? `Temple looks closed now. Opens again around ${view.nextOpen.label}.` : 'Temple looks closed now.'
    }
    if (view.liveReady) return liveVsUsual(live?.delta ?? null)
    if (view.closedNow) {
      return view.nextOpen ? `Usually closed now. Opens again around ${view.nextOpen.label}.` : 'Usually closed now.'
    }
    return `${view.usualNow.label} for this hour.`
  })()

  return (
    <div className="bg-white rounded-2xl shadow-sm p-6 mb-6">
      <div className="flex items-start gap-3 mb-4">
        <div className="w-10 h-10 rounded-full bg-orange-50 flex items-center justify-center flex-shrink-0">
          <Users className="w-5 h-5 text-darshanam-orange" />
        </div>
        <div>
          <h3 className="text-lg font-bold text-darshanam-brown">Crowd now and today</h3>
          <p className="text-sm text-darshanam-brown-light">
            Live crowd, plus the usual busy and quiet hours.
          </p>
        </div>
      </div>

      {loading && <p className="text-sm text-darshanam-brown-light">Checking crowd…</p>}

      {!loading && error && (
        <p className="text-sm text-darshanam-brown-light">{error}</p>
      )}

      {!loading && view && forecast && (
        <>
          <div
            className={`rounded-xl border px-4 py-3 mb-4 ${
              TONE_CLASS[view.liveLevel?.tone || (view.closedNow ? 'closed' : view.usualNow.tone)]
            }`}
          >
            <p className="text-xs uppercase tracking-wide opacity-80">This hour</p>
            <p className="font-semibold text-lg mt-0.5">{liveHelp}</p>
            <div className="grid grid-cols-2 gap-3 mt-3">
              <div className="rounded-lg bg-white/70 px-3 py-2">
                <p className="text-[11px] uppercase tracking-wide opacity-70">Expected</p>
                <p className="font-semibold mt-0.5">{view.expectedLabel}</p>
              </div>
              <div className="rounded-lg bg-white/70 px-3 py-2">
                <p className="text-[11px] uppercase tracking-wide opacity-70">Actual now</p>
                <p className="font-semibold mt-0.5">{view.actualLabel}</p>
              </div>
            </div>
            {liveNote && <p className="text-xs mt-2 opacity-80">{liveNote}</p>}
          </div>

          <p className="text-sm font-medium text-darshanam-brown mb-2">Choose a day</p>
          <div className="flex gap-1.5 overflow-x-auto pb-1 mb-4">
            {forecast.days.map((day) => {
              const active = day.dayInt === view.dayInt
              const today = day.dayInt === view.now.dayInt
              return (
                <button
                  key={day.dayInt}
                  type="button"
                  onClick={() => setSelectedDay(day.dayInt)}
                  className={`min-w-[3rem] px-2.5 py-2 rounded-xl text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-darshanam-orange text-white'
                      : 'bg-darshanam-cream text-darshanam-brown hover:bg-orange-50'
                  }`}
                >
                  {today ? 'Today' : DAY_SHORT[day.dayInt]}
                </button>
              )
            })}
          </div>

          <div className="grid grid-cols-2 gap-3 mb-4">
            <div className="rounded-xl bg-darshanam-cream/70 p-3">
              <p className="text-xs uppercase tracking-wide text-darshanam-brown-light">
                {view.isToday ? 'Best time left today' : 'Best time this day'}
              </p>
              <p className="font-semibold text-darshanam-brown mt-1">
                {view.remainingQuiet || (view.isToday ? 'No quieter hour left today' : 'Not enough data')}
              </p>
            </div>
            <div className="rounded-xl bg-darshanam-cream/70 p-3">
              <p className="text-xs uppercase tracking-wide text-darshanam-brown-light">Usually busiest</p>
              <p className="font-semibold text-darshanam-brown mt-1">{view.busy || 'Evening'}</p>
            </div>
          </div>

          <p className="text-sm font-medium text-darshanam-brown mb-2">
            {view.isToday ? 'Today’s crowd trend' : `${view.day.dayText} crowd trend`}
          </p>
          <div className="flex items-end gap-1 h-24 mb-2">
            {view.chartHours.map((item) => {
              const closed = item.intensity === 'Closed' || item.busyness === 0
              const tone = closed ? 'closed' : crowdLevel(item.busyness, item.intensity).tone
              const height = closed ? 10 : Math.max(16, item.busyness)
              const isNow = view.isToday && item.hour === view.now.hour
              return (
                <div key={item.hour} className="flex-1 flex flex-col items-center justify-end h-full">
                  <div
                    title={closed ? `${item.label}: usually closed` : `${item.label}: ${crowdLevel(item.busyness, item.intensity).label}`}
                    className={`w-full rounded-t ${BAR_CLASS[tone]} ${isNow ? 'ring-2 ring-darshanam-brown/40' : ''}`}
                    style={{ height: `${height}%` }}
                  />
                </div>
              )
            })}
          </div>
          <div className="flex justify-between text-[10px] text-darshanam-brown-light mb-2">
            <span>6 AM</span>
            <span>12 PM</span>
            <span>9 PM</span>
          </div>
          <div className="flex flex-wrap gap-3 text-[11px] text-darshanam-brown-light mb-3">
            <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-emerald-400" /> Less crowd</span>
            <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-orange-500" /> More crowd</span>
            <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-neutral-300" /> Closed</span>
          </div>

          <p className="text-xs text-darshanam-brown-light">
            Expected is the usual crowd for this hour. Actual is the live crowd now. The chart shows the usual trend for the day.
            {view.morningQuiet ? ` Morning is usually quieter, around ${view.morningQuiet}.` : ''}
            {' '}Festival days can be busier than this. This is not a person count.
          </p>
        </>
      )}
    </div>
  )
}
