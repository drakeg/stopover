import type { CapacitorConfig } from '@capacitor/cli'

// The phone apps open the hosted site, so sign-in works the same as in a browser.
// Set STOPOVER_URL (e.g. https://stopover.example) before `npm run cap:sync`.
const url = process.env.STOPOVER_URL
if (!url) console.warn('STOPOVER_URL is not set: the phone app will have no server to talk to.')

const config: CapacitorConfig = {
  appId: 'com.drakeg.stopover',
  appName: 'Stopover',
  webDir: 'dist',
  ...(url && { server: { url } }),
}

export default config
