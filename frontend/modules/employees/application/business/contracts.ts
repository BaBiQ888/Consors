import type { Company } from '../../../../../shared/domain/office/model'
import type { ManagementPorts } from '../companyAssistant'
import type { Prepared } from '../companyOrders'
import type { CompanyDraft } from '../companyTools'
import type { Effect } from '../../../../../shared/application/autonomy'

export type BusinessContext = {
  c: Company
  draft: CompanyDraft
  ports: ManagementPorts
  signal: AbortSignal
}
type Handler = (ctx: BusinessContext, input: Record<string, string>) => Prepared | Promise<Prepared>
export type BusinessModule = { id: number; name: string; scope?: string; related?: readonly number[]; actions: Record<string, ReturnType<typeof action>> }

// Fields are strings on the wire. Nested inputs belong to the domain validator.
// Keeping the schema with the handler makes the catalog an executable contract.
export function action(description: string, fields: string, run: Handler) {
  const keys = fields.trim() ? fields.trim().split(/\s+/) : []
  if (!description || keys.some(k => !/^[a-zA-Z][a-zA-Z0-9_]*\??$/.test(k)) ||
      new Set(keys.map(k => k.replace(/\?$/, ''))).size !== keys.length) throw Error('请核对业务参数声明。')
  const required = keys.filter(k => !k.endsWith('?'))
  const optional = keys.filter(k => k.endsWith('?')).map(k => k.slice(0, -1))
  return { description, required, optional, run }
}

// effect is fixed here by the handler, never by the model. Omit it only when
// the owner should always be asked.
export function change(draft: CompanyDraft, text: string, preview: string[] = [], observation?: unknown, effect?: Effect): Prepared {
  draft.changes.push({ text, preview: preview.join('\n'), effect })
  return { observation: observation ?? { staged: text } }
}

export function inputFor(spec: ReturnType<typeof action>, raw?: string) {
  let input: unknown
  try { input = JSON.parse(raw ?? '{}') }
  catch { throw Error('input 必须是参数对象的 JSON 字符串。') }
  if (!input || typeof input !== 'object' || Array.isArray(input) || !spec.required.every(k => Object.hasOwn(input, k)))
    throw Error('请提供参数对象，必填字段为 ' + (spec.required.join('、') || '无'))
  const result: Record<string, string> = Object.create(null)
  for (const [k, v] of Object.entries(input)) {
    if (!spec.required.includes(k) && !spec.optional.includes(k)) throw Error('操作不接受该字段，请重新核对参数。')
    if (typeof v !== 'string' || !v.trim() || v.length > 4096 ||
        /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u.test(v))
      throw Error(k + ' 必须为 1 至 4096 字的有效文本。')
    result[k] = v
  }
  return result
}
