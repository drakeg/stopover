// Runs the whole app on any machine with Node: the API plus the built site in dist/.
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import http from 'node:http'
import path from 'node:path'
import { createApp } from './app.js'
import { nodeHandler } from './node.js'

const DIST = path.resolve('dist')
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.json': 'application/json', '.txt': 'text/plain', '.webmanifest': 'application/manifest+json' }
const api = nodeHandler(createApp())

async function site(req, res) {
  let file = null
  try {
    file = path.join(DIST, decodeURIComponent(new URL(req.url, 'http://x').pathname))
    if (!file.startsWith(DIST + path.sep) || !(await stat(file)).isFile()) throw new Error('not a file')
  } catch {
    if (file && path.extname(file)) { res.writeHead(404).end('Not found'); return }
    file = path.join(DIST, 'index.html')
  }
  const cache = file.startsWith(path.join(DIST, 'assets')) ? 'public, max-age=31536000, immutable' : 'no-cache'
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': cache, 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'strict-origin-when-cross-origin' })
  createReadStream(file).on('error', () => res.destroy()).pipe(res)
}

const port = Number(process.env.PORT) || 3000
http.createServer((req, res) => {
  Promise.resolve(/^\/api(\/|\?|$)/.test(req.url) ? api(req, res) : site(req, res))
    .catch((e) => { console.error(e.message); if (!res.headersSent) res.writeHead(500); res.end() })
}).listen(port, () => console.log(`listening on port ${port}`))
