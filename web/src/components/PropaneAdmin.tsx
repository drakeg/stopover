import { useCallback, useEffect, useState } from 'react'
import {
  BLANK_RESTRICTION, deleteRestriction, listRestrictions, saveRestriction, setActive, setVerified, toRestrictionForm, viewOf,
  type PropaneRestriction, type RestrictionForm, type RestrictionKind, type RestrictionView,
} from '../lib/propane'
import { LocationSearch } from './LocationSearch'
import { MapView } from './MapView'

const VIEWS: [RestrictionView, string][] = [['check', 'To check'], ['verified', 'Verified'], ['off', 'Off']]
const EMPTY: Record<RestrictionView, string> = {
  check: 'Nothing waiting to be checked.', verified: 'None verified yet.', off: 'None turned off.',
}

/** Admin only: the curated list of places that ban or limit propane, checked against every route. */
export function PropaneAdmin() {
  const [rows, setRows] = useState<PropaneRestriction[] | null>(null)
  const [view, setView] = useState<RestrictionView>('check')
  const [editing, setEditing] = useState<{ before?: PropaneRestriction; form: RestrictionForm } | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const load = useCallback(() => listRestrictions().then(setRows).catch((e) => setErr(e.message)), [])
  useEffect(() => { load() }, [load])

  async function run(fn: () => Promise<void>) {
    setBusy(true); setErr(null)
    try { await fn(); await load() } catch (e) { setErr(e instanceof Error ? e.message : String(e)) } finally { setBusy(false) }
  }

  const set = (p: Partial<RestrictionForm>) => setEditing((x) => x && { ...x, form: { ...x.form, ...p } })
  const shown = rows?.filter((r) => viewOf(r) === view)

  return (
    <section className="card stack">
      <h2>Propane restrictions</h2>
      <p className="muted small">
        Travelers are warned when a route passes one of these. Open the source, compare the rule, then mark it verified.
        Unverified ones still warn, labelled “not yet verified”.
      </p>
      {err && !editing && <p className="error" role="alert">{err}</p>}

      {editing ? (
        <form className="stack" onSubmit={(e) => {
          e.preventDefault()
          run(async () => { await saveRestriction(editing.form, editing.before); setEditing(null) })
        }}>
          <strong>{editing.before ? `Edit ${editing.before.name}` : 'Add a restriction'}</strong>
          <label>Name<input value={editing.form.name} required maxLength={120} placeholder="Fort McHenry Tunnel (I-95)"
            onChange={(e) => set({ name: e.target.value })} /></label>
          <label>Type
            <select value={editing.form.kind} onChange={(e) => set({ kind: e.target.value as RestrictionKind })}>
              <option value="tunnel">Tunnel</option><option value="bridge">Bridge</option><option value="road">Road</option>
            </select>
          </label>
          <label>State or province<input value={editing.form.state} maxLength={2} placeholder="MD" onChange={(e) => set({ state: e.target.value })} /></label>
          <label>Rule, as travelers will read it<textarea rows={3} required maxLength={500} value={editing.form.rule}
            onChange={(e) => set({ rule: e.target.value })} /></label>
          <label>Source (the authority’s own page)<input type="url" value={editing.form.sourceUrl} maxLength={500} placeholder="https://"
            onChange={(e) => set({ sourceUrl: e.target.value })} /></label>
          <div className="stack">
            <strong>Location</strong>
            <LocationSearch placeholder="Paste coordinates or a maps link, or search" onSelect={(l) => set({ spot: { lat: l.lat, lng: l.lng } })} />
            <MapView height={240} onPick={(p) => set({ spot: p })}
              pins={editing.form.spot ? [{ ...editing.form.spot, id: 'propane', title: editing.form.name || 'Restriction', kind: 'draft' }] : []} />
            <p className="muted small">
              {editing.form.spot ? `${editing.form.spot.lat.toFixed(5)}, ${editing.form.spot.lng.toFixed(5)}` : 'Search, or tap the map to place the pin.'}
            </p>
          </div>
          <label>Reach (miles from the pin)<input type="number" step="any" min="0.04" max="12.4" required
            value={Number.isNaN(editing.form.radiusMi) ? '' : editing.form.radiusMi} onChange={(e) => set({ radiusMi: e.target.valueAsNumber })} /></label>
          {editing.before?.verified_at && <p className="muted small">Changing any of these moves it back to “To check”.</p>}
          {err && <p className="error" role="alert">{err}</p>}
          <div className="row">
            <button className="btn primary" disabled={busy}>Save</button>
            <button type="button" className="btn" onClick={() => { setEditing(null); setErr(null) }}>Cancel</button>
          </div>
        </form>
      ) : (
        <>
          <div className="segmented" role="tablist">
            {VIEWS.map(([v, label]) => (
              <button key={v} role="tab" aria-selected={view === v} className={view === v ? 'on' : ''} onClick={() => setView(v)}>
                {label}{rows ? ` (${rows.filter((r) => viewOf(r) === v).length})` : ''}
              </button>
            ))}
          </div>
          {!rows && !err && <p className="muted">Loading…</p>}
          {shown?.length === 0 && <p className="muted">{EMPTY[view]}</p>}
          <ul className="reports">
            {shown?.map((r) => (
              <li key={r.id} className="report">
                <div className="report-head">
                  <strong>{r.name}</strong>
                  <span className="tag">{r.kind}</span>
                  {r.state && <span className="muted small">{r.state}</span>}
                </div>
                <p className="small">{r.rule}</p>
                <p className="muted small">
                  {r.source_url ? <a href={r.source_url} target="_blank" rel="noreferrer">Open source ↗</a> : 'No source yet. Edit to add one before verifying.'}
                  {r.verified_at && ` · verified ${new Date(r.verified_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`}
                </p>
                <div className="row wrap">
                  {r.active && !r.verified_at && (
                    <button className="btn small primary" disabled={busy || !r.source_url}
                      onClick={() => confirm(`Did you read the source and does it match this rule?\n\n${r.rule}`) && run(() => setVerified(r.id, true))}>Mark verified</button>
                  )}
                  {r.active && r.verified_at && <button className="btn small" disabled={busy} onClick={() => run(() => setVerified(r.id, false))}>Needs checking</button>}
                  <button className="btn small" disabled={busy} onClick={() => { setErr(null); setEditing({ before: r, form: toRestrictionForm(r) }) }}>Edit</button>
                  <button className="btn small" disabled={busy} onClick={() => run(() => setActive(r.id, !r.active))}>{r.active ? 'Turn off' : 'Turn on'}</button>
                  {!r.active && (
                    <button className="btn small danger" disabled={busy}
                      onClick={() => confirm(`Delete ${r.name}? This can’t be undone.`) && run(() => deleteRestriction(r.id))}>Delete</button>
                  )}
                </div>
              </li>
            ))}
          </ul>
          <button className="btn" onClick={() => { setErr(null); setEditing({ form: { ...BLANK_RESTRICTION } }) }}>Add a restriction</button>
        </>
      )}
    </section>
  )
}
