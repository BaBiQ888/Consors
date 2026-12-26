// Portable Node entry. The browser importer uses DOMParser. For our own known
// fixture, inspect the archive parts directly instead of requiring a DOM on Node.
import { unzipSync } from 'fflate'
import { prepareDesktopFile } from './desktopActions'
import { launchInput } from './launch'
export { prepareDesktopFile, launchInput }
export function officeProof(format: 'docx' | 'xlsx') {
  const { bytes } = prepareDesktopFile(launchInput, format)
  const files = unzipSync(bytes)
  const part = files[format === 'xlsx' ? 'xl/worksheets/sheet1.xml' : 'word/document.xml']
  if (!part || !files['[Content_Types].xml']) throw Error('缺少 Office 文件正文。')
  const xml = new TextDecoder().decode(part)
  let pos = 0
  for (const line of launchInput.text.split('\n')) {
    const found = xml.indexOf('>' + line + '<', pos)
    if (found < 0) throw Error('Office 原文检查失败。')
    pos = found + line.length
  }
}
