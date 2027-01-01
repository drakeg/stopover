import { useEffect, useRef, useState } from 'react'
import type { Place } from '../lib/data'
import { addPhoto, deletePhoto, listPhotos, loadPhoto, MAX_PHOTOS } from '../lib/photos'

type Shot = { id: string; src?: string; failed?: boolean }

/** Photos on a place, seen by everyone on its list. */
export function PlacePhotos({ place }: { place: Place }) {
  const [shots, setShots] = useState<Shot[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [version, setVersion] = useState(0)
  const pictures = useRef(new Map<string, string>())
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let live = true
    ;(async () => {
      try {
        const refs = await listPhotos(place.id)
        if (!live) return
        setShots(refs.map((r) => ({ id: r.id, src: pictures.current.get(r.id) })))
        for (const { id } of refs) {
          if (!live) return
          if (pictures.current.has(id)) continue
          const src = await loadPhoto(id).catch(() => null)
          if (src) pictures.current.set(id, src)
          if (live) setShots((s) => s && s.map((x) => (x.id === id ? { id, src: src ?? undefined, failed: !src } : x)))
        }
      } catch (e) { if (live) { setErr((e as Error).message); setShots((s) => s ?? []) } }
    })()
    return () => { live = false }
  }, [place.id, version])

  useEffect(() => {
    if (!open) return
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(null) }
    document.addEventListener('keydown', esc)
    return () => document.removeEventListener('keydown', esc)
  }, [open])

  async function add(files: File[]) {
    setErr(null)
    const room = MAX_PHOTOS - (shots?.length ?? 0)
    const chosen = files.slice(0, room)
    try {
      for (const [i, f] of chosen.entries()) {
        setBusy(chosen.length > 1 ? `Adding ${i + 1} of ${chosen.length}…` : 'Adding…')
        await addPhoto(place.id, f)
      }
      if (files.length > room) setErr(`A place can have ${MAX_PHOTOS} photos, so ${files.length - room} weren’t added.`)
    } catch (e) { setErr((e as Error).message) }
    setBusy(null)
    setVersion((v) => v + 1)
  }

  async function remove(id: string) {
    if (!confirm('Remove this photo for everyone on the list?')) return
    setOpen(null)
    try { await deletePhoto(id); setShots((s) => s && s.filter((x) => x.id !== id)) } catch (e) { setErr((e as Error).message) }
  }

  if (!shots) return null
  const at = shots.findIndex((s) => s.id === open)
  return (
    <section className="card stack" aria-label="Photos">
      <h2>Photos</h2>
      {shots.length > 0 && (
        <ul className="photos">
          {shots.map((s, i) => (
            <li key={s.id}>
              <button onClick={() => setOpen(s.id)} disabled={!s.src} aria-label={`Open photo ${i + 1} of ${shots.length}`}>
                {s.src ? <img src={s.src} alt={`${place.name}, photo ${i + 1}`} /> : <span className="muted small">{s.failed ? 'Couldn’t load' : 'Loading…'}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      {err && <p className="error" role="alert">{err}</p>}
      {shots.length < MAX_PHOTOS && (
        <>
          <input ref={input} type="file" accept="image/*" multiple hidden
            onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ''; if (files.length) add(files) }} />
          <button className="btn" disabled={!!busy} onClick={() => input.current?.click()}>{busy ?? '📷 Add photos'}</button>
        </>
      )}
      <p className="muted small">Everyone on this list can see them. Location data is removed before a photo is sent.</p>
      {at >= 0 && (
        <div className="sheet-backdrop" role="dialog" aria-modal="true" aria-label="Photo" onClick={(e) => { if (e.target === e.currentTarget) setOpen(null) }}>
          <div className="card sheet stack">
            <img className="photo-full" src={shots[at].src} alt={`${place.name}, photo ${at + 1}`} />
            <div className="row spread">
              <button className="btn danger" onClick={() => remove(shots[at].id)}>Remove</button>
              <button className="btn primary" autoFocus onClick={() => setOpen(null)}>Close</button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
