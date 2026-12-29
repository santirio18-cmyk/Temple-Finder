import type { VercelRequest, VercelResponse } from '@vercel/node'
import { getCrowdForecast } from '../server/crowdCore'

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
  res.setHeader('Cache-Control', 's-maxage=3600, stale-while-revalidate=86400')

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
    const payload = await getCrowdForecast({ name, address, venueId })
    const status = payload.ok ? 200 : payload.reason === 'missing_venue' ? 400 : 200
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
