// Adapts Node's http objects to the Request and Response the API uses.
import { siteUrl } from './mail.js'

const trust = () => process.env.TRUST_PROXY === '1'

export function nodeHandler(handle) {
  return async (req, res) => {
    const proto = trust() ? String(req.headers['x-forwarded-proto'] || 'http').split(',')[0] : (siteUrl()?.startsWith('https:') && req.headers.host === new URL(siteUrl()).host ? 'https' : 'http')
    const fwd = String(req.headers['x-forwarded-for'] || '').split(',').pop().trim()
    let size = 0
    const chunks = []
    for await (const c of req) {
      size += c.length
      if (size > 1_000_000) { res.writeHead(413, { Connection: 'close' }).end(); return }
      chunks.push(c)
    }
    const headers = new Headers(Object.entries(req.headers).filter(([, v]) => typeof v === 'string'))
    const request = new Request(new URL(req.url, `${proto}://${req.headers.host || 'localhost'}`), { method: req.method, headers, body: chunks.length ? Buffer.concat(chunks) : undefined })
    const out = await handle(request, { ip: (trust() && fwd) || req.socket.remoteAddress })
    res.statusCode = out.status
    for (const [k, v] of out.headers) if (k !== 'set-cookie') res.setHeader(k, v)
    if (out.headers.getSetCookie().length) res.setHeader('Set-Cookie', out.headers.getSetCookie())
    res.end(await out.text())
  }
}
