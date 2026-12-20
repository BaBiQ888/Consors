import { fileName } from '../../../../shared/domain/platform/work'

// Name the result, never the instructions or the supplied material.
export function archiveTitle(name: string) {
  const clean = name
    .replace(/[\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+|\.(?:md|markdown)$/gi, '')
  return fileName(clean).slice(0, -3).replace(/[\ud800-\udbff]$/, '').trim()
}

export function deliveryTitle(ownerName: string, result: string, updated: number) {
  const heading = /^#{1,3}[ \t]+([^\r\n]{1,80})\s*$/m.exec(result.slice(0, 512))?.[1]
  if (heading) return archiveTitle(heading.replace(/[*_\x60#]/g, ''))
  const date = new Date(updated)
  const pad = (n: number) => String(n).padStart(2, '0')
  return archiveTitle(
    (ownerName || '员工') + '的交稿 · ' + pad(date.getMonth() + 1) + pad(date.getDate()) +
      '-' + pad(date.getHours()) + pad(date.getMinutes()),
  )
}
