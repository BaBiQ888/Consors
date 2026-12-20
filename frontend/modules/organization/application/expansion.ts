import { sampleLayout } from '../../../../shared/domain/office/layout'
import { makeCompany, type Company, type Save } from '../../../../shared/domain/office/model'
import { practiceCompany } from '../../../demos/operationsDemo'
import { localDay } from '../../../../shared/domain/organization/finance'
import { preferences, saveLife } from '../../../../shared/domain/office/social'
import { addFloor } from '../../../../shared/domain/office/expansion'
import { postRequest, quote, sampleRequest, validM23 } from '../../../../shared/domain/collaboration/partnerships'

export const expansionName = '山雀编辑部 · 成长示例'
const studioName = '溪谷校对社 · 成长示例'
const title = '首发前的最后一次校对（示例）'

export function sampleRole(c: Company) {
  if (c.name !== expansionName && c.name !== studioName) return
  const order = c.m23?.orders.find((o) => o.title === title)
  if (order) return order.client === c.id ? '委托方' : '承接方'
}

export async function samplePair(now = Date.now()) {
  const client = await practiceCompany()
  client.name = expansionName
  Object.assign(client, sampleLayout(client))
  const provider = makeCompany(studioName, true)
  for (const c of [client, provider]) {
    saveLife(c, { ...preferences(c, c.staff[0]), birthday: localDay(now).slice(5) })
    addFloor(c)
  }
  const order = postRequest(client, provider, { ...sampleRequest, title }, now)
  quote(provider, client, order, { amount: '80.00', due: '周五前交首稿' }, now)
  return [client, provider]
}

export function attachCompanies(state: Save, additions: Company[]) {
  const names = new Set(state.companies.map((c) => c.name))
  const ids = new Set(state.companies.map((c) => c.id))
  for (const c of additions) {
    if (!c.name.trim() || c.name.length > 24 || /[\x00-\x1f\x7f]/.test(c.name))
      throw Error('公司名应为 1 至 24 个字符')
    if (names.has(c.name) || ids.has(c.id)) throw Error('已有同名公司，请核对后再试。')
    names.add(c.name)
    ids.add(c.id)
  }
  return { ...state, companies: [...state.companies, ...additions] }
}

// Work on a fresh pair. Only a successful, persistable transaction is committed.
export function exchangeWith(
  state: Save,
  actor: string,
  id: string,
  apply: (a: Company, b: Company) => void,
): Save {
  const a = state.companies.find((c) => c.id === actor)
  const b = state.companies.find((c) => c.id === id)
  if (!a || !b || id === actor || state.active !== actor)
    throw Error('公司已切换，请重新选择合作方。')
  const first = structuredClone(a),
    second = structuredClone(b)
  apply(first, second)
  for (const item of [first, second]) {
    if (item.m23 && !validM23(item.m23, item)) throw Error('协作台账未通过校验，已保留原记录。')
  }
  return {
    ...state,
    companies: state.companies.map((c) => (c === a ? first : c === b ? second : c)),
  }
}
