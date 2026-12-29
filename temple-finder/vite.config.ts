import path from 'node:path'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { getCrowdForecast } from './server/crowdCore'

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
        const payload = await getCrowdForecast({
          name: url.searchParams.get('name') || '',
          address: url.searchParams.get('address') || '',
          venueId: url.searchParams.get('venueId') || '',
        })
        res.statusCode = payload.ok || payload.reason !== 'missing_venue' ? 200 : 400
        res.setHeader('Content-Type', 'application/json')
        res.end(JSON.stringify(payload))
      })
    },
  }
}

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  if (env.BESTTIME_PRIVATE_KEY) process.env.BESTTIME_PRIVATE_KEY = env.BESTTIME_PRIVATE_KEY
  if (env.BESTTIME_PUBLIC_KEY) process.env.BESTTIME_PUBLIC_KEY = env.BESTTIME_PUBLIC_KEY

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
