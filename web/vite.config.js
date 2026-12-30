import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

// Serves /api from the same dev server, so `npm run dev` is the whole app.
const api = (mode) => ({
  name: 'app-api',
  async configureServer(server) {
    if (process.env.VITEST) return
    for (const [k, v] of Object.entries(loadEnv(mode, process.cwd(), ''))) process.env[k] ??= v
    const [{ createApp }, { nodeHandler }] = await Promise.all([import('./server/app.js'), import('./server/node.js')])
    const handler = nodeHandler(createApp())
    server.middlewares.use((req, res, next) => (req.url.startsWith('/api/') ? handler(req, res).catch(next) : next()))
  },
})

export default defineConfig(({ mode }) => ({
  define: {
    __BUILD__: JSON.stringify(
      new Date().toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }),
    ),
  },
  plugins: [react(), api(mode)],
  test: { include: ['src/**/*.test.ts'] },
}))
