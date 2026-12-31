import path from 'node:path'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { getCrowdForecast, getCrowdLive } from './server/crowdCore'
import { getTemplePhoto } from './server/templePhotoCore'

function crowdApiPlugin(): Plugin {
  return {
    name: 'crowd-api',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url?.startsWith('/api/crowd')) {
          next()
          return
        }

        const url = new URL(req.url, 'http://localhost')
        const input = {
          name: url.searchParams.get('name') || '',
          address: url.searchParams.get('address') || '',
          venueId: url.searchParams.get('venueId') || '',
        }
        const wantsLive = url.searchParams.get('live') === '1' || url.searchParams.get('live') === 'true'
        const payload = wantsLive ? await getCrowdLive(input) : await getCrowdForecast(input)
        res.statusCode = 'reason' in payload && payload.reason === 'missing_venue' ? 400 : 200
        res.setHeader('Content-Type', 'application/json')
        res.end(JSON.stringify(payload))
      })

      server.middlewares.use(async (req, res, next) => {
        if (!req.url?.startsWith('/api/temple-photo')) {
          next()
          return
        }

        const url = new URL(req.url, 'http://localhost')
        const result = await getTemplePhoto(
          url.searchParams.get('name') || '',
          url.searchParams.get('address') || ''
        )
        res.statusCode = result.status
        if (!result.ok) {
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify({ error: result.error }))
          return
        }
        res.setHeader('Content-Type', result.contentType)
        res.setHeader('Cache-Control', 'public, max-age=1800')
        res.end(result.buffer)
      })
    },
  }
}

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  if (env.BESTTIME_PRIVATE_KEY) process.env.BESTTIME_PRIVATE_KEY = env.BESTTIME_PRIVATE_KEY
  if (env.BESTTIME_PUBLIC_KEY) process.env.BESTTIME_PUBLIC_KEY = env.BESTTIME_PUBLIC_KEY
  if (env.GOOGLE_PLACES_API_KEY) process.env.GOOGLE_PLACES_API_KEY = env.GOOGLE_PLACES_API_KEY
  if (env.GOOGLE_MAPS_API_KEY) process.env.GOOGLE_MAPS_API_KEY = env.GOOGLE_MAPS_API_KEY

  return {
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
    plugins: [
      react(),
      crowdApiPlugin(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['favicon.ico', 'apple-touch-icon.png', 'masked-icon.svg'],
        workbox: {
          navigateFallbackDenylist: [/^\/api\//],
          runtimeCaching: [
            {
              urlPattern: /\/api\/.*/i,
              handler: 'NetworkOnly',
            },
          ],
        },
        manifest: {
          name: 'Temple Finder',
          short_name: 'TempleFinder',
          description: 'Discover and connect with temples across various locations',
          theme_color: '#FF9933',
          background_color: '#FFFFFF',
          display: 'standalone',
          orientation: 'portrait',
          scope: '/',
          start_url: '/',
          icons: [
            {
              src: 'pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png'
            },
            {
              src: 'pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png'
            }
          ]
        }
      })
    ],
    server: {
      port: 3000,
      host: true
    }
  }
})
