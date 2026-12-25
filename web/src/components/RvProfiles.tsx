import { useCallback, useEffect, useState } from 'react'
import {
  deleteRvProfile, describe, listRvProfiles, routingAlerts, routingStats, saveRvProfile, sendTestAlert, setDefaultRvProfile, toForm,
  type RoutingStat, type RvForm, type RvProfile,
} from '../lib/rv'

const BLANK: RvForm = { name: '', heightFt: 13.5, widthFt: 8.5, lengthFt: 40, weightLb: 30000, propane: true }

/** Account card: the user's RVs, used for height/weight/propane-aware routing. */
export function RvProfilesCard() {
  const [profiles, setProfiles] = useState<RvProfile[]>([])
  const [editing, setEditing] = useState<{ id?: string; form: RvForm } | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(() => listRvProfiles().then(setProfiles).catch((e) => setErr(e.message)), [])
  useEffect(() => { load() }, [load])

  async function run(fn: () => Promise<void>) {
    setBusy(true); setErr(null)
    try { await fn(); await load() } catch (e) { setErr(e instanceof Error ? e.message : String(e)) } finally { setBusy(false) }
  }

  const num = (k: keyof RvForm) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setEditing((x) => x && { ...x, form: { ...x.form, [k]: Number(e.target.value) } })

  return (
    <section className="card stack">
      <h2>My RVs</h2>
      <p className="muted small">Routes avoid low clearances, weight limits and (with propane on board) roads and tunnels that ban it.</p>
      {profiles.length > 0 && (
        <ul className="trips">
          {profiles.map((p) => (
            <li key={p.id}>
              <div className="grow">
                <strong>{p.name}</strong>{p.is_default && <span className="muted small"> · default</span>}
                <div className="muted small">{describe(p)}</div>
              </div>
              {!p.is_default && <button className="btn small" disabled={busy} onClick={() => run(() => setDefaultRvProfile(p.id))}>Default</button>}
              <button className="btn small" disabled={busy} onClick={() => setEditing({ id: p.id, form: toForm(p) })}>Edit</button>
              <button className="btn small danger" aria-label={`Delete ${p.name}`} disabled={busy}
                onClick={() => confirm(`Delete ${p.name}?`) && run(() => deleteRvProfile(p.id))}>✕</button>
            </li>
          ))}
        </ul>
      )}
      {editing ? (
        <form className="stack" onSubmit={(e) => { e.preventDefault(); run(async () => { await saveRvProfile(editing.form, editing.id); setEditing(null) }) }}>
          <label>Name<input value={editing.form.name} maxLength={60} placeholder="Fifth wheel"
            onChange={(e) => setEditing({ ...editing, form: { ...editing.form, name: e.target.value } })} /></label>
          <label>Height (ft, highest point incl. A/C)<input type="number" step="0.1" value={editing.form.heightFt} onChange={num('heightFt')} /></label>
          <label>Width (ft, incl. awnings/slides in)<input type="number" step="0.1" value={editing.form.widthFt} onChange={num('widthFt')} /></label>
          <label>Length (ft, whole combination incl. tow vehicle)<input type="number" step="0.5" value={editing.form.lengthFt} onChange={num('lengthFt')} /></label>
          <label>Weight (lb, gross combined)<input type="number" step="100" value={editing.form.weightLb} onChange={num('weightLb')} /></label>
          <label className="row"><input type="checkbox" checked={editing.form.propane}
            onChange={(e) => setEditing({ ...editing, form: { ...editing.form, propane: e.target.checked } })} /> Carrying propane</label>
          <div className="row">
            <button className="btn primary" disabled={busy}>Save</button>
            <button type="button" className="btn" onClick={() => setEditing(null)}>Cancel</button>
          </div>
        </form>
      ) : (
        <button className="btn" onClick={() => setEditing({ form: { ...BLANK } })}>Add an RV</button>
      )}
      {err && <p className="error">{err}</p>}
    </section>
  )
}

/** Picker for the trip planners. `value` is a profile id or '' for a plain car route. */
export function RvPicker({ profiles, value, onChange }: { profiles: RvProfile[]; value: string; onChange: (id: string) => void }) {
  if (!profiles.length) return <p className="muted small">Add your RV under Account → My RVs for height, weight and propane-aware routes.</p>
  return (
    <label>
      Route for
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {profiles.map((p) => <option key={p.id} value={p.id}>{p.name} ({describe(p)})</option>)}
        <option value="">Car (no RV limits)</option>
      </select>
    </label>
  )
}

/** Notes under a planned route: whether RV limits were used, and propane restrictions on it. */
export function RouteNotes({ route, rvName }: {
  route: { provider?: string; vehicleApplied?: boolean; propane?: { id: string; name: string; rule: string; source_url: string | null; verified_at: string | null }[] }
  rvName?: string | null
}) {
  return (
    <>
      {rvName && (route.vehicleApplied
        ? <p className="muted small">Routed for {rvName}’s height, weight and propane.</p>
        : <p className="error small">RV limits weren’t applied (the RV-aware router is unavailable). Check clearances yourself.</p>)}
      {!!route.propane?.length && (
        <div className="error stack" role="alert">
          <strong>⚠ Propane restrictions on this route</strong>
          {route.propane.map((r) => (
            <div key={r.id} className="small">
              <strong>{r.name}:</strong> {r.rule}
              {r.source_url && <> (<a href={r.source_url} target="_blank" rel="noreferrer">source</a>)</>}
              {!r.verified_at && <span className="muted"> · not yet verified</span>}
            </div>
          ))}
        </div>
      )}
    </>
  )
}

/** Admin: routing calls, errors, fallbacks, latency and credits. */
export function RoutingMonitor() {
  const [hours, setHours] = useState(24)
  const [stats, setStats] = useState<RoutingStat[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [alerts, setAlerts] = useState<string[]>([])
  const [test, setTest] = useState<'idle' | 'busy' | 'sent'>('idle')
  useEffect(() => {
    let current = true
    setStats(null); setAlerts([]); setErr(null)
    const fail = (e: Error) => { if (current) setErr(e.message) }
    routingStats(hours).then((s) => { if (current) setStats(s) }).catch(fail)
    routingAlerts(hours).then((a) => { if (current) setAlerts(a) }).catch(fail)
    return () => { current = false }
  }, [hours])
  async function sendTest() {
    setTest('busy'); setErr(null)
    try { await sendTestAlert(); setTest('sent') } catch (e) { setErr((e as Error).message); setTest('idle') }
  }
  const credits = stats?.reduce((a, s) => a + Number(s.credits), 0) ?? 0
  return (
    <section className="card stack">
      <h2>Map &amp; routing health</h2>
      <div className="chips">
        {[1, 24, 24 * 7, 24 * 30].map((h) => (
          <button key={h} className={h === hours ? 'chip on' : 'chip'} onClick={() => setHours(h)}>
            {h < 24 ? `${h} h` : `${h / 24} d`}
          </button>
        ))}
      </div>
      {err && <p className="error">{err}</p>}
      {alerts.map((a) => <p key={a} className="error small" role="alert">⚠ {a}</p>)}
      {stats && !stats.length && <p className="muted">No calls in this period.</p>}
      {!!stats?.length && (
        <table className="small">
          <thead><tr><th>Call</th><th>Provider</th><th>Calls</th><th>Errors</th><th>Fallback</th><th>p50</th><th>p95</th></tr></thead>
          <tbody>
            {stats.map((s) => (
              <tr key={s.fn + s.provider}>
                <td>{s.fn}</td><td>{s.provider}</td><td>{s.calls}</td><td>{s.errors}</td><td>{s.fallbacks}</td>
                <td>{s.p50_ms ?? '–'} ms</td><td>{s.p95_ms ?? '–'} ms</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {stats && <p className="muted small">Stadia credits used: {credits.toLocaleString()}</p>}
      <p className="muted small">
        Checked every 15 minutes over the last 24 hours. Admins get a 🔔 notification when a warning starts and once a day while it lasts,
        plus an alert on each device with alerts on (Account → Alerts on this device) and an email once email is set up.
      </p>
      <button className="btn" disabled={test === 'busy'} onClick={sendTest}>{test === 'busy' ? 'Sending…' : 'Send me a test alert'}</button>
      {test === 'sent' && <p className="ok small" role="status">Test requested. Check 🔔 and your devices.</p>}
    </section>
  )
}
