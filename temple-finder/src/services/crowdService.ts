export type CrowdHour = {
  hour: number
  label: string
  busyness: number
  intensity: string
}

export type CrowdDay = {
  dayInt: number
  dayText: string
  dayMean: number
  dayMax: number
  dayRankMean: number
  quietHours: number[]
  busyHours: number[]
  hours: CrowdHour[]
}

export type CrowdForecast = {
  venueId: string
  venueName: string
  venueAddress: string
  timezone: string
  dwellMinutes: number | null
  days: CrowdDay[]
}

export type CrowdLive = {
  venueId: string
  venueOpen: string
  liveAvailable: boolean
  liveBusyness: number | null
  forecastedBusyness: number | null
  delta: number | null
  hourStart: number | null
  hourEnd: number | null
}

export type CrowdResult =
  | { ok: true; forecast: CrowdForecast }
  | { ok: false; configured: boolean; reason: string; message: string }

export type CrowdLiveResult =
  | { ok: true; live: CrowdLive }
  | { ok: false; configured: boolean; reason: string; message: string }

const CACHE_TTL_MS = 12 * 60 * 60 * 1000

function storageKey(name: string, address: string) {
  return `temple-crowd:${name.trim().toLowerCase()}|${address.trim().toLowerCase()}`
}

function readCache(name: string, address: string): CrowdForecast | null {
  try {
    const raw = localStorage.getItem(storageKey(name, address))
    if (!raw) return null
    const parsed = JSON.parse(raw) as { expires: number; forecast: CrowdForecast }
    if (!parsed?.forecast || parsed.expires < Date.now()) return null
    return parsed.forecast
  } catch {
    return null
  }
}

function writeCache(name: string, address: string, forecast: CrowdForecast) {
  try {
    localStorage.setItem(
      storageKey(name, address),
      JSON.stringify({ expires: Date.now() + CACHE_TTL_MS, forecast })
    )
  } catch {
    // Ignore quota / private-mode failures.
  }
}

export async function fetchTempleCrowd(name: string, address: string): Promise<CrowdResult> {
  const cached = readCache(name, address)
  if (cached) return { ok: true, forecast: cached }

  const params = new URLSearchParams({ name, address })
  const storedVenueId = (() => {
    try {
      return localStorage.getItem(`${storageKey(name, address)}:venueId`) || ''
    } catch {
      return ''
    }
  })()
  if (storedVenueId) params.set('venueId', storedVenueId)

  const response = await fetch(`/api/crowd?${params}`)
  const contentType = response.headers.get('content-type') || ''
  if (!contentType.includes('application/json')) {
    return {
      ok: false,
      configured: true,
      reason: 'error',
      message: 'Crowd forecast is temporarily unavailable.',
    }
  }
  const data = (await response.json()) as CrowdResult & { configured?: boolean; forecast?: CrowdForecast }

  if (data.ok && data.forecast) {
    writeCache(name, address, data.forecast)
    try {
      localStorage.setItem(`${storageKey(name, address)}:venueId`, data.forecast.venueId)
    } catch {
      // Ignore storage failures.
    }
    return { ok: true, forecast: data.forecast }
  }

  return {
    ok: false,
    configured: data.configured !== false,
    reason: 'reason' in data ? String(data.reason || 'error') : 'error',
    message: 'message' in data ? String(data.message || 'Crowd data unavailable') : 'Crowd data unavailable',
  }
}

export function localNowParts(timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    weekday: 'short',
    hour: 'numeric',
    hourCycle: 'h23',
  }).formatToParts(new Date())

  const weekday = parts.find((part) => part.type === 'weekday')?.value || 'Mon'
  const hour = Number(parts.find((part) => part.type === 'hour')?.value || '0')
  const dayMap: Record<string, number> = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 }
  return { dayInt: dayMap[weekday] ?? 0, hour }
}

export function hourLabel(hour: number) {
  const suffix = hour >= 12 ? 'PM' : 'AM'
  const twelve = hour % 12 === 0 ? 12 : hour % 12
  return `${twelve} ${suffix}`
}

export function crowdLevel(busyness: number, intensity: string) {
  if (intensity === 'Closed') return { label: 'Usually closed', tone: 'closed' as const }
  if (busyness <= 25) return { label: 'Usually quiet', tone: 'quiet' as const }
  if (busyness <= 50) return { label: 'Usually moderate', tone: 'moderate' as const }
  if (busyness <= 75) return { label: 'Usually busy', tone: 'busy' as const }
  return { label: 'Usually very busy', tone: 'peak' as const }
}

export function liveCrowdLevel(busyness: number) {
  if (busyness <= 25) return { label: 'Quiet', tone: 'quiet' as const }
  if (busyness <= 50) return { label: 'Moderate crowd', tone: 'moderate' as const }
  if (busyness <= 75) return { label: 'Busy', tone: 'busy' as const }
  return { label: 'Very busy', tone: 'peak' as const }
}

export function liveVsUsual(delta: number | null) {
  if (delta == null) return 'Compared with the expected crowd for this hour.'
  if (delta >= 10) return 'More than expected for this hour.'
  if (delta <= -10) return 'Less than expected for this hour.'
  return 'About the same as expected for this hour.'
}

export function expectedCrowdLabel(busyness: number | null, closed = false) {
  if (closed || busyness == null || busyness <= 0) return 'Closed'
  return liveCrowdLevel(busyness).label
}

function liveStorageKey(name: string, address: string) {
  return `${storageKey(name, address)}:live`
}

function readLiveCache(name: string, address: string): CrowdLive | null {
  try {
    const raw = localStorage.getItem(liveStorageKey(name, address))
    if (!raw) return null
    const parsed = JSON.parse(raw) as { expires: number; live: CrowdLive }
    if (!parsed?.live || parsed.expires < Date.now()) return null
    return parsed.live
  } catch {
    return null
  }
}

function writeLiveCache(name: string, address: string, live: CrowdLive) {
  try {
    const now = new Date()
    const expires = Date.now() + Math.max(60_000, (60 - now.getMinutes()) * 60_000 - now.getSeconds() * 1000)
    localStorage.setItem(liveStorageKey(name, address), JSON.stringify({ expires, live }))
  } catch {
    // Ignore quota / private-mode failures.
  }
}

export async function fetchTempleLiveCrowd(
  name: string,
  address: string,
  venueId?: string
): Promise<CrowdLiveResult> {
  const cached = readLiveCache(name, address)
  if (cached) return { ok: true, live: cached }

  const params = new URLSearchParams({ name, address, live: '1' })
  const storedVenueId =
    venueId ||
    (() => {
      try {
        return localStorage.getItem(`${storageKey(name, address)}:venueId`) || ''
      } catch {
        return ''
      }
    })()
  if (storedVenueId) params.set('venueId', storedVenueId)

  const response = await fetch(`/api/crowd?${params}`)
  const contentType = response.headers.get('content-type') || ''
  if (!contentType.includes('application/json')) {
    return {
      ok: false,
      configured: true,
      reason: 'error',
      message: 'Live crowd is temporarily unavailable.',
    }
  }
  const data = (await response.json()) as CrowdLiveResult & { configured?: boolean; live?: CrowdLive }

  if (data.ok && data.live) {
    writeLiveCache(name, address, data.live)
    return { ok: true, live: data.live }
  }

  return {
    ok: false,
    configured: data.configured !== false,
    reason: 'reason' in data ? String(data.reason || 'error') : 'error',
    message: 'message' in data ? String(data.message || 'Live crowd unavailable') : 'Live crowd unavailable',
  }
}

function openHours(day: CrowdDay, fromHour = 6) {
  return day.hours.filter(
    (item) => item.hour >= fromHour && item.hour <= 21 && item.intensity !== 'Closed' && item.busyness > 0
  )
}

function windowLabel(start: number, endHour: number) {
  if (start === endHour) return hourLabel(start)
  return `${hourLabel(start)} – ${hourLabel(endHour)}`
}

export function quietWindow(day: CrowdDay, fromHour = 6) {
  const hours = openHours(day, fromHour)
  if (hours.length === 0) return null

  let bestStart = hours[0].hour
  let bestEnd = hours[0].hour
  let bestLen = 1
  let runStart = hours[0].hour
  let runLen = 1

  for (let i = 1; i < hours.length; i += 1) {
    const quiet = hours[i].busyness <= 40
    const prevQuiet = hours[i - 1].busyness <= 40
    if (quiet && prevQuiet && hours[i].hour === hours[i - 1].hour + 1) {
      runLen += 1
    } else {
      if (hours[i - 1].busyness <= 40 && runLen > bestLen) {
        bestStart = runStart
        bestEnd = hours[i - 1].hour
        bestLen = runLen
      }
      runStart = hours[i].hour
      runLen = 1
    }
  }
  if (hours[hours.length - 1].busyness <= 40 && runLen > bestLen) {
    bestStart = runStart
    bestEnd = hours[hours.length - 1].hour
    bestLen = runLen
  }

  if (bestLen >= 2) return windowLabel(bestStart, bestEnd)

  let lowest = hours[0]
  for (const item of hours) {
    if (item.busyness < lowest.busyness) lowest = item
  }
  return lowest.label
}

export function nextOpenHour(day: CrowdDay, fromHour: number) {
  return openHours(day, fromHour)[0] || null
}

export function busiestWindow(day: CrowdDay) {
  const hours = openHours(day).filter((item) => item.busyness >= 70)
  if (hours.length === 0) return null
  return windowLabel(hours[0].hour, hours[hours.length - 1].hour)
}
