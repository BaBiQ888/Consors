import { localAsset } from './localAsset'
import { commitSurface } from './photo/surfaceStore'
import type { Surface } from './photo/surface'
import type { Appearance } from '../../../../shared/domain/office/appearance'

export type Tone = { id: string; embedding: string }
export function validTone(data: unknown): data is string {
  return typeof data === 'string' && data.length === 1368 && /^[A-Za-z0-9+/]{1366}==$/.test(data)
}
function access(id: string, write?: string | null) {
  return localAsset<string>('consors-voices', 'tones', id, write)
}
export async function readTone(id: string) {
  const value = await access(id)
  if (!validTone(value)) throw Error('本机没有这份音色，请重新上传或移除。')
  return value
}

// Never persist a recording or a cancelled draft. Both media writes must
// finish before the company can refer to them, including during recruitment.
export async function commitAppearance(
  previous: Appearance | undefined,
  next: Appearance | undefined,
  surface: Surface | undefined,
  tone: Tone | undefined,
  commit: () => boolean,
) {
  const prior = previous?.voiceprint,
    id = next?.voiceprint
  const fresh = id && id !== prior
  if (fresh) {
    if (tone?.id !== id || !validTone(tone.embedding)) throw Error('缺少音色草稿。')
    await access(id, tone.embedding)
  }
  let saved = false
  try {
    return await commitSurface(previous?.portrait, next?.portrait, surface, () => {
      saved = commit()
      return saved
    })
  } finally {
    const obsolete = saved && prior !== id ? prior : !saved && fresh ? id : undefined
    if (obsolete) await access(obsolete, null)
  }
}
