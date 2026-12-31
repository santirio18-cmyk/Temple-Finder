import { mapsService } from './mapsService'

export type TemplePhotoInput = {
  id: string
  name: string
  address?: string
  city?: string
  latitude?: number
  longitude?: number
  image?: string
}

const memoryCache = new Map<string, string>()
const inflight = new Map<string, Promise<string | null>>()
const queue: Array<() => void> = []
let active = 0
const MAX_CONCURRENT = 3

export function isExpiredGooglePhoto(url?: string) {
  return Boolean(url && url.includes('maps.googleapis.com/maps/api/place/photo'))
}

export function isStableTempleImage(url?: string) {
  return Boolean(url && !isExpiredGooglePhoto(url))
}

function runNext() {
  if (active >= MAX_CONCURRENT) return
  const next = queue.shift()
  if (!next) return
  active += 1
  next()
}

function enqueue<T>(task: () => Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    queue.push(() => {
      task()
        .then(resolve, reject)
        .finally(() => {
          active -= 1
          runNext()
        })
    })
    runNext()
  })
}

function cacheKey(temple: TemplePhotoInput) {
  return temple.id || `${temple.name}|${temple.address || ''}`
}

async function fetchFreshPhoto(temple: TemplePhotoInput): Promise<string | null> {
  await mapsService.ensureMapsLoaded()
  const g = window.google?.maps
  if (!g?.places) return null

  const service = new g.places.PlacesService(document.createElement('div'))
  const query = [temple.name, temple.address, temple.city].filter(Boolean).join(', ')
  const locationBias =
    typeof temple.latitude === 'number' && typeof temple.longitude === 'number'
      ? new g.LatLng(temple.latitude, temple.longitude)
      : undefined

  return new Promise((resolve) => {
    service.findPlaceFromQuery(
      {
        query,
        fields: ['photos', 'name'],
        locationBias,
      },
      (results, status) => {
        if (status !== g.places.PlacesServiceStatus.OK || !results?.[0]?.photos?.[0]) {
          resolve(null)
          return
        }
        resolve(results[0].photos[0].getUrl({ maxWidth: 800 }))
      }
    )
  })
}

export async function resolveTemplePhoto(temple: TemplePhotoInput): Promise<string | null> {
  if (isStableTempleImage(temple.image)) return temple.image || null

  const key = cacheKey(temple)
  const cached = memoryCache.get(key)
  if (cached) return cached

  const pending = inflight.get(key)
  if (pending) return pending

  const request = enqueue(() => fetchFreshPhoto(temple))
    .then((url) => {
      if (url) memoryCache.set(key, url)
      return url
    })
    .catch(() => null)
    .finally(() => {
      inflight.delete(key)
    })

  inflight.set(key, request)
  return request
}
