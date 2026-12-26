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

// Derived, identifiable surfaces live outside the portable company document.
// The database has a single primary key and each operation owns its connection.
function access(id: string, write?: Surface | null) {
  return new Promise<Surface | undefined>((resolve, reject) => {
    const open = indexedDB.open('consors-portraits', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('surfaces')
    open.onerror = () => reject(open.error)
    let blocked = false
    open.onblocked = () => {
      blocked = true
      reject(Error('blocked'))
    }
    open.onsuccess = () => {
      const db = open.result
      try {
        if (blocked) return
        const tx = db.transaction('surfaces', write === undefined ? 'readonly' : 'readwrite')
        const store = tx.objectStore('surfaces')
        const get = write === undefined ? store.get(id) : undefined
        if (write === null) store.delete(id)
        else if (write) store.put(write, id)
        tx.oncomplete = () => resolve(get?.result)
        tx.onabort = () => reject(tx.error)
      } catch (e) {
        reject(e)
      } finally {
        db.close()
      }
    }
  })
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
