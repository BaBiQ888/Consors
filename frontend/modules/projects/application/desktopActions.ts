import { readFile } from './documentsRead'
import { maxFile58, type Input58 } from '../../../../shared/domain/projects/desktopActions'
export * from '../../../../shared/domain/projects/desktopActions'
export function import58(name: string, bytes: Uint8Array): Input58 {
  if (!bytes.length || bytes.length > maxFile58) throw Error('请选择非空且不超过 1 MB 的文件。')
  const { content } = readFile(name, bytes)
  let text: string
  if (content.kind === 'docx') text = content.text
  else if (content.kind === 'pptx')
    text = content.slides.map((s) => [s.title, s.body].join('\n')).join('\n\n')
  else
    text = content.sheets
      .map((s) => {
        const own =
          s.name === '交付原文' &&
          s.rows[0][0] === '行号' &&
          s.rows.length > 1 &&
          s.rows.slice(1).every((row, i) => row[0] === String(i + 1))
        const lines = own ? s.rows.slice(1).map((row) => row.slice(1)) : s.rows
        return lines.map((row) => row.join('\t')).join('\n')
      })
      .join('\n\n')
  return { name, text, goal: '' }
}
