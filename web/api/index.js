// Vercel entry point. vercel.json sends every /api/* request here.
import { createApp } from '../server/app.js'

const handle = createApp()
const run = (request) => handle(request, { ip: request.headers.get('x-real-ip') || 'unknown' })
export const GET = run
export const POST = run
