import { useEffect, useState } from 'react'
import { listRvProfiles, type RvProfile } from './rv'

/** Loads the user's RVs and picks the default. */
export function useRvProfiles() {
  const [profiles, setProfiles] = useState<RvProfile[]>([])
  const [selected, setSelected] = useState('')
  useEffect(() => {
    listRvProfiles().then((ps) => {
      setProfiles(ps)
      setSelected((ps.find((p) => p.is_default) ?? ps[0])?.id ?? '')
    }).catch(() => setProfiles([]))
  }, [])
  return { profiles, selected, setSelected, current: profiles.find((p) => p.id === selected) ?? null }
}

