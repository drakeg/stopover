import { useState } from 'react'
import { parseGoogleExport, planImport, MAX_IMPORT, type ImportPlan } from '../lib/googleImport'
import type { NewPlace, Place } from '../lib/supabase'

const s = (n: number) => (n === 1 ? '' : 's')

/** Import Google Maps saved places (Google Takeout → Saved) into the open list. */
export function ImportGoogle({ places, listName, onImport }: {
  places: Place[]; listName?: string; onImport: (ps: NewPlace[]) => Promise<number>
}) {
  const [plan, setPlan] = useState<ImportPlan | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<string | null>(null)

  async function pick(files: FileList | null) {
    setError(null); setDone(null); setPlan(null)
    if (!files?.length) return
    try {
      const rows = []
      for (const f of Array.from(files)) {
        if (f.size > 10_000_000) throw new Error(`${f.name} is too large (10 MB max).`)
        rows.push(...parseGoogleExport(f.name, await f.text()))
      }
      if (!rows.length) throw new Error('No places found in that file.')
      setPlan(planImport(rows, places))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  async function save() {
    if (!plan?.toAdd.length) return
    setBusy(true); setError(null)
    try {
      const n = await onImport(plan.toAdd)
      setDone(`Imported ${n} place${s(n)}${listName ? ` into ${listName}` : ''}.`)
      setPlan(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <details className="import-google">
      <summary className="small">Import from Google Maps</summary>
      <p className="muted small">
        In <a href="https://takeout.google.com/" target="_blank" rel="noreferrer">Google Takeout</a>, export <b>Saved</b> (lists, as CSV)
        and <b>Maps (your places)</b> (starred places, <code>Saved Places.json</code>). Choose one or more of those files.
        Places already in this list are skipped. Up to {MAX_IMPORT} at a time.
      </p>
      <input type="file" accept=".csv,.json,.geojson,text/csv,application/json" multiple onChange={(e) => pick(e.target.files)} />
      {error && <p className="error small" role="alert">{error}</p>}
      {done && <p className="small" role="status">{done}</p>}
      {plan && (
        <div className="small" role="status">
          <p>
            {plan.toAdd.length} new place{s(plan.toAdd.length)} to add
            {plan.duplicates.length > 0 && <> · {plan.duplicates.length} already saved</>}
            {plan.noLocation.length > 0 && <> · {plan.noLocation.length} without a location</>}
            {plan.tooMany > 0 && <> · {plan.tooMany} over the {MAX_IMPORT} limit (import again for the rest)</>}
          </p>
          {plan.noLocation.length > 0 && (
            <p className="muted">
              Google’s list files often leave out the map pin. Add these by searching for them:{' '}
              {plan.noLocation.slice(0, 15).join(', ')}{plan.noLocation.length > 15 ? ` and ${plan.noLocation.length - 15} more` : ''}.
            </p>
          )}
          <button className="btn small" disabled={busy || !plan.toAdd.length} onClick={save}>
            {busy ? 'Importing…' : `Import ${plan.toAdd.length} place${s(plan.toAdd.length)}`}
          </button>
        </div>
      )}
    </details>
  )
}
