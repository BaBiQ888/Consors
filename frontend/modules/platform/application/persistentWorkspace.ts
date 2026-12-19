import { hasLocalService } from '../../../infrastructure/transport/http'
import { workspaceRequest } from '../../../infrastructure/transport/execution'
import { builtIn, importName, type TextFile, type Language } from '../../tools/application/runtime'
import type { Seed } from './workspace'
import {
  apply,
  parseArchive,
  sampleNote,
  sampleGoal,
  summaryName,
  type Command,
  type View,
  type Script,
} from '../../../../shared/domain/platform/persistentWorkspace-store'

// Never promote a CSV header or supplied note into instructions.
export function handoffGoal(file: TextFile, extra: string) {
  if (file.name === summaryName && extra.trim() === sampleNote) return sampleGoal
  const focus = []
  if (/\d/.test(file.text)) focus.push('关键数字')
  if (/负责|截止|跟进/.test(extra)) focus.push('行动分工')
  if (/风险|未确认|延期/.test(extra)) focus.push('风险')
  return (focus.length ? '核对' + focus.join('、') + '，' : '') + '整理简报。'
}

export const storageKey = (company: string) => 'consors:local-files:v1:' + company

export function localRequest(storage: Storage, company: string, command: Command): View {
  const key = storageKey(company)
  let raw
  try {
    raw = storage.getItem(key)
  } catch {
    throw Error('浏览器未开放本地存储，请用本机服务版。')
  }
  const archive = parseArchive(raw)
  const result = apply(archive, command)
  if (command.action !== 'open') {
    if (storage.getItem(key) !== raw) throw Error('其他窗口刚更新了工作区，请重新读取。')
    try {
      storage.setItem(key, JSON.stringify(archive))
    } catch {
      throw Error('本地空间不足或无法写入，请下载文件，检查浏览器存储。')
    }
  }
  return result
}
export async function request(
  company: string,
  command: Command,
  signal: AbortSignal,
): Promise<View> {
  signal.throwIfAborted()
  if (!hasLocalService()) {
    const read = () => {
      signal.throwIfAborted()
      return localRequest(localStorage, company, command)
    }
    if (navigator.locks) return navigator.locks.request(storageKey(company), { signal }, read)
    return read()
  }
  return workspaceRequest(company, command, signal)
}
export function seedFile(seed: Seed): TextFile {
  let name = 'source.txt'
  try {
    name = importName(seed.name, [])
  } catch {}
  return { name, text: seed.text }
}
export const starter = (language: Language, inputs: string[]): Script => ({
  language,
  inputs: inputs.slice(0, 4),
  packages: [{ name: builtIn(language), version: '1.0.0' }],
  code:
    language === 'python'
      ? `from pathlib import Path
import json
from consors_stats import summary

sizes = [len(p.read_bytes()) for p in Path("input").iterdir()]
data = summary(sizes)
Path("output/manifest.json").write_text(json.dumps(data, indent=2))
print("文件数", data["count"], "合计字节", data["total"])`
      : `const fs = require("node:fs")
const {summary} = require("consors-stats")
const files = fs.readdirSync("input")
const data = summary(files.map(name => fs.readFileSync("input/" + name).length))
fs.writeFileSync("output/manifest.json", JSON.stringify(data, null, 2))
console.log("文件数", data.count, "合计字节", data.total)`,
})

export function download(file: TextFile) {
  const href = URL.createObjectURL(new Blob([file.text], { type: 'text/plain;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = href
  a.download = file.name
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(href), 1000)
}
