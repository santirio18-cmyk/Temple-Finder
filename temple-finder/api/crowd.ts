import type { VercelRequest, VercelResponse } from '@vercel/node'

const BESTTIME_BASE = 'https://besttime.app/api/v1'
const CACHE_TTL_MS = 12 * 60 * 60 * 1000

type CrowdHour = {
  hour: number
  label: string
  busyness: number
  intensity: string
}

type CrowdDay = {
  dayInt: number
  dayText: string
  dayMean: number
  dayMax: number
  dayRankMean: number
  quietHours: number[]
  busyHours: number[]
  hours: CrowdHour[]
}

type CrowdForecast = {
  venueId: string
  venueName: string
  venueAddress: string
  timezone: string
  dwellMinutes: number | null
  days: CrowdDay[]
}

type CrowdLive = {
  venueId: string
  venueOpen: string
  liveAvailable: boolean
  liveBusyness: number | null
  forecastedBusyness: number | null
  delta: number | null
  hourStart: number | null
  hourEnd: number | null
}

type CrowdApiResponse =
  | { ok: true; configured: true; forecast: CrowdForecast }
  | { ok: true; configured: true; live: CrowdLive }
  | { ok: false; configured: boolean; reason: 'not_configured' | 'missing_venue' | 'no_data' | 'upstream_error'; message: string }

type BestTimeHour = {
  hour?: number
  intensity_txt?: string
}

type BestTimeDay = {
  day_info?: {
    day_int?: number
    day_text?: string
    day_mean?: number
    day_max?: number
    day_rank_mean?: number
  }
  quiet_hours?: number[]
  busy_hours?: number[]
  hour_analysis?: BestTimeHour[]
  day_raw?: number[]
}

type BestTimeForecast = {
  status?: string
  message?: string
  venue_info?: {
    venue_id?: string
    venue_name?: string
    venue_address?: string
    venue_timezone?: string
    venue_dwell_time_avg?: number
    venue_open?: string
  }
  analysis?: BestTimeDay[] | BestTimeLiveAnalysis
}

type BestTimeLiveAnalysis = {
  venue_forecasted_busyness?: number
  venue_forecast_busyness_available?: boolean
  venue_live_busyness?: number
  venue_live_busyness_available?: boolean
  venue_live_forecasted_delta?: number
  hour_start?: number
  hour_end?: number
}

const memoryCache = new Map<string, { expires: number; payload: CrowdApiResponse }>()

function cacheKey(name: string, address: string, venueId?: string) {
  return `${venueId || ''}|${name.trim().toLowerCase()}|${address.trim().toLowerCase()}`
}

function hourLabel(hour: number) {
  const suffix = hour >= 12 ? 'PM' : 'AM'
  const twelve = hour % 12 === 0 ? 12 : hour % 12
  return `${twelve} ${suffix}`
}

function rawIndexForHour(hour: number) {
  return (hour + 18) % 24
}

function normalizeDays(analysis: BestTimeDay[] | BestTimeLiveAnalysis | undefined): CrowdDay[] {
  if (!Array.isArray(analysis)) return []
  return analysis.map((day, index) => {
    const dayInt = day.day_info?.day_int ?? index
    const hours: CrowdHour[] = []
    for (let hour = 0; hour < 24; hour += 1) {
      const analysisHour = day.hour_analysis?.find((item) => item.hour === hour)
      const raw = day.day_raw?.[rawIndexForHour(hour)]
      hours.push({
        hour,
        label: hourLabel(hour),
        busyness: typeof raw === 'number' ? raw : 0,
        intensity: analysisHour?.intensity_txt || (raw === 0 ? 'Closed' : 'Average'),
      })
    }
    return {
      dayInt,
      dayText: day.day_info?.day_text || ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'][dayInt] || 'Day',
      dayMean: day.day_info?.day_mean ?? 0,
      dayMax: day.day_info?.day_max ?? 0,
      dayRankMean: day.day_info?.day_rank_mean ?? 0,
      quietHours: Array.isArray(day.quiet_hours) ? day.quiet_hours : [],
      busyHours: Array.isArray(day.busy_hours) ? day.busy_hours : [],
      hours,
    }
  })
}

function toForecast(data: BestTimeForecast): CrowdForecast | null {
  const venueId = data.venue_info?.venue_id
  const days = normalizeDays(data.analysis)
  if (!venueId || days.length === 0) return null
  const dwell = data.venue_info?.venue_dwell_time_avg
  return {
    venueId,
    venueName: data.venue_info?.venue_name || '',
    venueAddress: data.venue_info?.venue_address || '',
    timezone: data.venue_info?.venue_timezone || 'Asia/Kolkata',
    dwellMinutes: typeof dwell === 'number' && dwell > 0 ? dwell : null,
    days,
  }
}

async function readJson(response: Response) {
  try {
    return (await response.json()) as BestTimeForecast
  } catch {
    return { status: 'Error', message: 'Invalid BestTime response' }
  }
}

async function getCrowdForecast(input: { name?: string; address?: string; venueId?: string }): Promise<CrowdApiResponse> {
  const privateKey = process.env.BESTTIME_PRIVATE_KEY || ''
  const publicKeyEnv = process.env.BESTTIME_PUBLIC_KEY || ''
  const name = (input.name || '').trim()
  const address = (input.address || '').trim()
  const venueId = (input.venueId || '').trim()

  if (!privateKey) {
    return {
      ok: false,
      configured: false,
      reason: 'not_configured',
      message: 'BestTime API key is not configured on the server.',
    }
  }

  if (!venueId && (!name || !address)) {
    return {
      ok: false,
      configured: true,
      reason: 'missing_venue',
      message: 'Temple name and address are required.',
    }
  }

  const key = cacheKey(name, address, venueId)
  const cached = memoryCache.get(key)
  if (cached && cached.expires > Date.now()) return cached.payload

  try {
    let publicKey = publicKeyEnv
    if (!publicKey) {
      const keyResponse = await fetch(`${BESTTIME_BASE}/keys/${privateKey}`)
      const keyData = (await keyResponse.json()) as { api_key_public?: string }
      publicKey = keyData.api_key_public || ''
    }

    let data: BestTimeForecast | null = null
    if (venueId && publicKey) {
      const weekParams = new URLSearchParams({ api_key_public: publicKey, venue_id: venueId })
      data = await readJson(await fetch(`${BESTTIME_BASE}/forecasts/week?${weekParams}`))
      if (data.status !== 'OK') data = null
    }

    if (!data) {
      const params = new URLSearchParams({ api_key_private: privateKey })
      if (venueId) params.set('venue_id', venueId)
      else {
        params.set('venue_name', name)
        params.set('venue_address', address)
      }
      data = await readJson(await fetch(`${BESTTIME_BASE}/forecasts?${params}`, { method: 'POST' }))
    }

    if (data.status !== 'OK') {
      const payload: CrowdApiResponse = {
        ok: false,
        configured: true,
        reason: 'no_data',
        message: data.message || 'BestTime has no crowd forecast for this temple yet.',
      }
      memoryCache.set(key, { expires: Date.now() + 30 * 60 * 1000, payload })
      return payload
    }

    const forecast = toForecast(data)
    if (!forecast) {
      return {
        ok: false,
        configured: true,
        reason: 'no_data',
        message: 'BestTime returned an incomplete forecast.',
      }
    }

    const payload: CrowdApiResponse = { ok: true, configured: true, forecast }
    memoryCache.set(key, { expires: Date.now() + CACHE_TTL_MS, payload })
    memoryCache.set(cacheKey(name, address, forecast.venueId), { expires: Date.now() + CACHE_TTL_MS, payload })
    return payload
  } catch (error) {
    return {
      ok: false,
      configured: true,
      reason: 'upstream_error',
      message: error instanceof Error ? error.message : 'Could not reach BestTime.',
    }
  }
}

function msUntilNextHour() {
  const now = new Date()
  return Math.max(60_000, (60 - now.getMinutes()) * 60_000 - now.getSeconds() * 1000)
}

function toLive(data: BestTimeForecast): CrowdLive | null {
  const venueId = data.venue_info?.venue_id
  const analysis = data.analysis
  if (!venueId || !analysis || Array.isArray(analysis)) return null
  const liveAvailable = analysis.venue_live_busyness_available === true
  const forecastAvailable = analysis.venue_forecast_busyness_available === true
  return {
    venueId,
    venueOpen: data.venue_info?.venue_open || '',
    liveAvailable,
    liveBusyness: liveAvailable && typeof analysis.venue_live_busyness === 'number' ? analysis.venue_live_busyness : null,
    forecastedBusyness:
      forecastAvailable && typeof analysis.venue_forecasted_busyness === 'number'
        ? analysis.venue_forecasted_busyness
        : null,
    delta: liveAvailable && typeof analysis.venue_live_forecasted_delta === 'number' ? analysis.venue_live_forecasted_delta : null,
    hourStart: typeof analysis.hour_start === 'number' ? analysis.hour_start : null,
    hourEnd: typeof analysis.hour_end === 'number' ? analysis.hour_end : null,
  }
}

async function getCrowdLive(input: { name?: string; address?: string; venueId?: string }): Promise<CrowdApiResponse> {
  const privateKey = process.env.BESTTIME_PRIVATE_KEY || ''
  const name = (input.name || '').trim()
  const address = (input.address || '').trim()
  const venueId = (input.venueId || '').trim()

  if (!privateKey) {
    return {
      ok: false,
      configured: false,
      reason: 'not_configured',
      message: 'BestTime API key is not configured on the server.',
    }
  }

  if (!venueId && (!name || !address)) {
    return {
      ok: false,
      configured: true,
      reason: 'missing_venue',
      message: 'Temple name and address are required.',
    }
  }

  const key = `live|${cacheKey(name, address, venueId)}`
  const cached = memoryCache.get(key)
  if (cached && cached.expires > Date.now()) return cached.payload

  try {
    const params = new URLSearchParams({ api_key_private: privateKey })
    if (venueId) params.set('venue_id', venueId)
    else {
      params.set('venue_name', name)
      params.set('venue_address', address)
    }
    const data = await readJson(await fetch(`${BESTTIME_BASE}/forecasts/live?${params}`, { method: 'POST' }))
    if (data.status !== 'OK') {
      const payload: CrowdApiResponse = {
        ok: false,
        configured: true,
        reason: 'no_data',
        message: data.message || 'Live crowd is not available for this temple right now.',
      }
      memoryCache.set(key, { expires: Date.now() + 10 * 60 * 1000, payload })
      return payload
    }

    const live = toLive(data)
    if (!live) {
      return {
        ok: false,
        configured: true,
        reason: 'no_data',
        message: 'BestTime returned incomplete live crowd data.',
      }
    }

    const payload: CrowdApiResponse = { ok: true, configured: true, live }
    const expires = Date.now() + msUntilNextHour()
    memoryCache.set(key, { expires, payload })
    memoryCache.set(`live|${cacheKey(name, address, live.venueId)}`, { expires, payload })
    return payload
  } catch (error) {
    return {
      ok: false,
      configured: true,
      reason: 'upstream_error',
      message: error instanceof Error ? error.message : 'Could not reach BestTime.',
    }
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
  const wantsLive = req.query.live === '1' || req.query.live === 'true'
  res.setHeader(
    'Cache-Control',
    wantsLive ? 's-maxage=300, stale-while-revalidate=600' : 's-maxage=3600, stale-while-revalidate=86400'
  )

  if (req.method === 'OPTIONS') {
    return res.status(200).end()
  }

  if (req.method !== 'GET') {
    return res.status(405).json({ ok: false, message: 'Method not allowed' })
  }

  const name = typeof req.query.name === 'string' ? req.query.name : ''
  const address = typeof req.query.address === 'string' ? req.query.address : ''
  const venueId = typeof req.query.venueId === 'string' ? req.query.venueId : ''

  try {
    const payload = wantsLive
      ? await getCrowdLive({ name, address, venueId })
      : await getCrowdForecast({ name, address, venueId })
    const status = 'reason' in payload && payload.reason === 'missing_venue' ? 400 : 200
    return res.status(status).json(payload)
  } catch (error) {
    return res.status(500).json({
      ok: false,
      configured: true,
      reason: 'upstream_error',
      message: error instanceof Error ? error.message : 'Crowd forecast failed',
    })
  }
}
