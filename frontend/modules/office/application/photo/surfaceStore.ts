import { localAsset } from '../localAsset'
import { validAppearance, appearanceFor } from '../../../../../shared/domain/office/appearance'
import { columns, rows, textureWidth, textureHeight, type Surface } from './surface'

function validSurface(id: string, s: Surface) {
  return (
    s?.id === id &&
    s.points instanceof Float32Array &&
    s.points.length === columns * rows * 3 &&
    s.points.every((v) => Number.isFinite(v) && Math.abs(v) < 1) &&
    s.pixels instanceof Uint8Array &&
    s.pixels.length === textureWidth * textureHeight * 4 &&
    validAppearance({ ...appearanceFor(0), ...s.fit }) &&
    s.fit?.skin &&
    s.fit.iris &&
    s.fit.hairColor &&
    s.locks &&
    [s.locks.part, s.locks.volume, s.locks.wave, s.locks.lift, s.locks.glint].every(
      (v) => Number.isFinite(v) && Math.abs(v) <= 1,
    ) &&
    Array.isArray(s.targets) &&
    s.targets.length === 6 &&
    s.targets.every(
      (t, i) =>
        t.feature === ['eye', 'eye', 'brow', 'brow', 'mouth', 'nose'][i] &&
        [t.x, t.y, t.z].every((v) => Number.isFinite(v) && Math.abs(v) < 1) &&
        t.sign === (i === 0 || i === 2 ? -1 : 1),
    )
  )
}

function access(id: string, write?: Surface | null) {
  return localAsset<Surface>('consors-portraits', 'surfaces', id, write)
}
export async function readSurface(id: string) {
  try {
    const value = await access(id)
    if (value && validSurface(id, value)) return value
  } catch {
    /* Missing or inaccessible storage uses the saved parametric face. */
  }
}

// Stage new pixels before the synchronous company mutation. Rejection or
// dismissal rolls back only this new key, leaving the previous employee intact.
export async function commitSurface(
  previous: string | undefined,
  next: string | undefined,
  draft: Surface | undefined,
  commit: () => boolean,
) {
  const fresh = draft && next === draft.id && previous !== next
  if (fresh) await access(draft.id, draft)
  let saved = false
  try {
    saved = commit()
    return saved
  } finally {
    const obsolete = saved && previous !== next ? previous : !saved && fresh ? draft.id : undefined
    if (obsolete) await access(obsolete, null)
  }
}
