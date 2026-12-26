import { adapterHelp, plainPage, type Definition, type LocalAdapter } from '../../../../shared/domain/tools/skills'
import { callTools } from '../../platform/application/workspace'

// Steps shared by the skills panel and the company assistant. Each caller keeps
// its own consent flow; neither may skip prepare, the nonce or the receipt checks.
type ConnectorItem = Extract<Definition, { connector: string }>
export type ToolDelivery = { name: string; group: string; duplicate: boolean; sha256: string }

export const maxSkillPrompt = 1200
// A model never receives the user's material inside the instruction itself.
export function skillPrompt(item: Extract<Definition, { type: 'skill' }>) {
  const prompt = item.body.replace('{{input}}', '所附资料')
  if (prompt.length > maxSkillPrompt) throw Error('模型指令上限 1,200 字，请缩短指令或改为本地组装')
  return prompt
}

export function connectorInput(item: ConnectorItem, text: string): object {
  if (item.type === 'web') return {}
  let input: unknown
  try {
    input = JSON.parse(text)
  } catch {
    throw Error('请使用 JSON 对象，例如 {"topic":"项目复盘"}')
  }
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error('请使用 JSON 对象作为工具参数。')
  return input
}

export function connectorRequest(item: ConnectorItem, owner: string, company: string, input: object) {
  return {
    id: item.connector,
    key: item.key,
    owner,
    company,
    tool: item.tool,
    input,
    ...(item.type === 'mcp' ? { schema: item.schema } : {}),
  }
}
export type ConnectorRequest = ReturnType<typeof connectorRequest>

export type PreparedConnector = { nonce: string; origin: string; label: string; adapter?: LocalAdapter }
export async function prepareConnector(item: ConnectorItem, request: ConnectorRequest, signal: AbortSignal) {
  const meta = await callTools({ action: 'prepare', ...request }, signal)
  if (!meta?.nonce || !meta.origin || meta.type !== item.type) throw Error('配置已变更，请重新安装或核对该连接。')
  const adapter: LocalAdapter | undefined =
    typeof meta.adapter === 'string' && Object.hasOwn(adapterHelp, meta.adapter) ? meta.adapter as LocalAdapter : undefined
  const prepared: PreparedConnector = { nonce: String(meta.nonce), origin: String(meta.origin), label: String(meta.label ?? ''), adapter }
  return prepared
}

export const writesDelivery = (adapter?: LocalAdapter) => adapter === 'calendar' || adapter === 'archive'
export const deliveryPath = (file: ToolDelivery) => '.consors/tool-deliveries/' + file.group + '/' + file.name

function checkedDelivery(file: unknown): ToolDelivery {
  const f = file as Partial<ToolDelivery> | undefined
  if (
    !f || typeof f.group !== 'string' || !/^[a-f0-9]{24}$/.test(f.group) ||
    typeof f.name !== 'string' || !/^[a-f0-9]{32}\.(ics|md)$/.test(f.name) ||
    typeof f.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(f.sha256) ||
    typeof f.duplicate !== 'boolean'
  )
    throw Error('未能核对交付文件。')
  return { name: f.name, group: f.group, sha256: f.sha256, duplicate: f.duplicate }
}

// The prepared nonce authorizes exactly one run of this request.
export async function runConnector(request: ConnectorRequest, prepared: PreparedConnector, signal: AbortSignal) {
  const response = await callTools({ action: 'run', ...request, nonce: prepared.nonce }, signal)
  if (typeof response?.text !== 'string') throw Error('工具回执不完整。')
  const file = writesDelivery(prepared.adapter) ? checkedDelivery(response.file) : undefined
  const text: string = response.html ? plainPage(response.text, document) : response.text
  return { text, file }
}
