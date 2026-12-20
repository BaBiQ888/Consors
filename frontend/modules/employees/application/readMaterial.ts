import { uid } from '../../../../shared/domain/office/journal'
import { limit, validateSource } from '../../../../shared/domain/platform/work'

export async function readMaterial(file: File) {
  if (!/\.(txt|md|markdown)$/i.test(file.name) || file.size > limit * 4)
    throw Error('请选择不超过 30,000 字的 UTF-8 文本或 Markdown 文件')
  const next = { id: uid(), text: await file.text(), name: file.name.slice(0, 150) }
  validateSource(next)
  return next
}
