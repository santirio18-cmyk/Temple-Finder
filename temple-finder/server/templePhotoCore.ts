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

export async function getTemplePhoto(name: string, address: string) {
  const key = placesKey()
  if (!name.trim()) {
    return { ok: false as const, status: 400, error: 'Temple name is required' }
  }
  if (!key) {
    return { ok: false as const, status: 500, error: 'Google Places API key is not configured on the server' }
  }

  try {
    const reference = await findPhotoReference(name, address, key)
    if (!reference) {
      return { ok: false as const, status: 404, error: 'No photo found' }
    }

    const photoParams = new URLSearchParams({
      maxwidth: '800',
      photo_reference: reference,
      key,
    })
    const photoResponse = await fetch(`https://maps.googleapis.com/maps/api/place/photo?${photoParams}`)
    if (!photoResponse.ok) {
      return { ok: false as const, status: 502, error: 'Could not load temple photo' }
    }

    return {
      ok: true as const,
      status: 200,
      contentType: photoResponse.headers.get('content-type') || 'image/jpeg',
      buffer: Buffer.from(await photoResponse.arrayBuffer()),
    }
  } catch (error) {
    return {
      ok: false as const,
      status: 500,
      error: error instanceof Error ? error.message : 'Temple photo lookup failed',
    }
  }
}
