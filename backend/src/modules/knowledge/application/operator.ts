import { timingSafeEqual } from 'node:crypto'
import { record } from '../../../../../shared/contracts/agent-runtime.ts'
import { manage, type KnowledgeAdmin } from './catalog.ts'

type Reader = { owner: string; session: string }
export type Operator = (credential: unknown, data: unknown, tenant: { space: string; company: string },
  sessions: () => Reader[]) => unknown

// Disabled unless the host operator sets an independent capability. Never
// accept a caller-supplied tenant or allow the UI to fetch a source body.
export function knowledgeOperator(admin: KnowledgeAdmin, secret: string | undefined): Operator | undefined {
  if (!secret || !/^[a-f0-9]{64}$/.test(secret)) return
  return (credential, data, tenant, sessions) => {
    if (typeof credential !== 'string' || !/^[a-f0-9]{64}$/.test(credential) ||
        !timingSafeEqual(Buffer.from(secret), Buffer.from(credential)))
      throw Error('请核对知识库管理凭据。')
    if (!record(data) || typeof data.op !== 'string' || !['list', 'put', 'grant', 'revoke', 'delete'].includes(data.op) ||
        'space' in data || 'company' in data || Buffer.byteLength(JSON.stringify(data)) > 32768)
      throw Error('请核对知识库命令。')
    const input = { ...data, ...tenant }
    if (data.op === 'list') return { items: manage(admin, input), readers: sessions() }
    if (data.op === 'put' || data.op === 'grant') {
      const current = sessions()
      if (!Array.isArray(data.readers) || data.readers.length > 16 ||
          !data.readers.every((r: unknown) => record(r) &&
            current.some((item) => item.owner === r.owner && item.session === r.session)))
        throw Error('读者会话已变化，请重新读取目录。')
    }
    return manage(admin, input)
  }
}
