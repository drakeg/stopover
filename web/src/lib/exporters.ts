import type { Place } from './data'

const xml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')

/** GPX waypoints — opens in Garmin (incl. RV GPS units), Gaia, OsmAnd, Google Earth, etc. */
export function placesToGpx(places: Place[]): string {
  const wpts = places.map((p) => {
    const desc = [p.near, p.category, p.notes, p.approximate ? '(approximate location)' : null].filter(Boolean).join(' — ')
    return [
      `  <wpt lat="${p.lat}" lon="${p.lng}">`,
      `    <name>${xml(p.name)}</name>`,
      desc ? `    <desc>${xml(desc)}</desc>` : null,
      p.category ? `    <type>${xml(p.category)}</type>` : null,
      '  </wpt>',
    ].filter(Boolean).join('\n')
  })
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Stopover" xmlns="http://www.topografix.com/GPX/1/1">
${wpts.join('\n')}
</gpx>
`
}

type Point = { name: string; lat: number; lng: number }

/** One trip as a GPX route: start, stops in the chosen order, destination. The GPS works out the roads. */
export function tripToGpx(name: string, start: Point, stops: (Point & { notes?: string | null; approximate?: boolean })[], end: Point): string {
  const pts = [start, ...stops, end].map((p) => {
    const desc = [(p as { notes?: string | null }).notes, (p as { approximate?: boolean }).approximate ? '(approximate location)' : null].filter(Boolean).join(' — ')
    return `    <rtept lat="${p.lat}" lon="${p.lng}">\n      <name>${xml(p.name)}</name>${desc ? `\n      <desc>${xml(desc)}</desc>` : ''}\n    </rtept>`
  })
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Stopover" xmlns="http://www.topografix.com/GPX/1/1">
  <rte>
    <name>${xml(name)}</name>
${pts.join('\n')}
  </rte>
</gpx>
`
}

const CSV_COLUMNS = ['name', 'near', 'category', 'notes', 'address', 'lat', 'lng', 'approximate', 'visited', 'visited_at', 'created_at'] as const

/** Spreadsheet-friendly export (Excel, Numbers, Google Sheets). */
export function placesToCsv(places: Place[]): string {
  const cell = (v: unknown) => {
    const s = v == null ? '' : String(v)
    // Quote anything with commas/quotes/newlines; neutralise leading =,+,-,@ so spreadsheets don't run it as a formula.
    const safe = /^[=+\-@]/.test(s) && !/^-?\d/.test(s) ? `'${s}` : s
    return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
  }
  return [CSV_COLUMNS.join(','), ...places.map((p) => CSV_COLUMNS.map((c) => cell(p[c])).join(','))].join('\r\n') + '\r\n'
}

export function download(filename: string, contents: string, type: string) {
  const url = URL.createObjectURL(new Blob([contents], { type }))
  const a = Object.assign(document.createElement('a'), { href: url, download: filename })
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
