import type { VercelRequest, VercelResponse } from '@vercel/node'

const photoCache = new Map<string, { expires: number; reference: string }>()
const CACHE_TTL_MS = 30 * 60 * 1000

function placesKey() {
  return process.env.GOOGLE_PLACES_API_KEY || process.env.GOOGLE_MAPS_API_KEY || ''
}

function cacheKey(name: string, address: string) {
  return `${name.trim().toLowerCase()}|${address.trim().toLowerCase()}`
}

async function findPhotoReference(name: string, address: string, key: string) {
  const cached = photoCache.get(cacheKey(name, address))
  if (cached && cached.expires > Date.now()) return cached.reference

  const query = [name, address].filter(Boolean).join(', ')
  const params = new URLSearchParams({ query, key })
  const response = await fetch(`https://maps.googleapis.com/maps/api/place/textsearch/json?${params}`)
  const data = (await response.json()) as {
    status?: string
    results?: Array<{ photos?: Array<{ photo_reference?: string }> }>
  }
  const reference = data.results?.[0]?.photos?.[0]?.photo_reference
  if (data.status !== 'OK' || !reference) return ''

  photoCache.set(cacheKey(name, address), { expires: Date.now() + CACHE_TTL_MS, reference })
  return reference
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS')
  res.setHeader('Cache-Control', 'public, max-age=1800')

  if (req.method === 'OPTIONS') {
    return res.status(200).end()
  }
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' })
  }

  const name = typeof req.query.name === 'string' ? req.query.name.trim() : ''
  const address = typeof req.query.address === 'string' ? req.query.address.trim() : ''
  const key = placesKey()

  if (!name) {
    return res.status(400).json({ error: 'Temple name is required' })
  }
  if (!key) {
    return res.status(500).json({ error: 'Google Places API key is not configured on the server' })
  }

  try {
    const reference = await findPhotoReference(name, address, key)
    if (!reference) {
      return res.status(404).json({ error: 'No photo found' })
    }

    const photoParams = new URLSearchParams({
      maxwidth: '800',
      photo_reference: reference,
      key,
    })
    const photoResponse = await fetch(`https://maps.googleapis.com/maps/api/place/photo?${photoParams}`)
    if (!photoResponse.ok) {
      return res.status(502).json({ error: 'Could not load temple photo' })
    }

    const contentType = photoResponse.headers.get('content-type') || 'image/jpeg'
    const buffer = Buffer.from(await photoResponse.arrayBuffer())
    res.setHeader('Content-Type', contentType)
    return res.status(200).send(buffer)
  } catch (error) {
    return res.status(500).json({
      error: 'Temple photo lookup failed',
      details: error instanceof Error ? error.message : 'Unknown error',
    })
  }
}
