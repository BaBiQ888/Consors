import { validBody, type Source, type Passage } from '../domain/retrieval.ts'
import { record } from '../../../../../shared/contracts/agent-runtime.ts'

interface Tenant {
  space: string
  company: string
}
interface Reader {
  owner: string
  session: string
}
interface Project {
  id: string
  version: string
}
export interface Scope extends Tenant, Reader {
  project: Project | null
}

export interface KnowledgeReader {
  available(scope: Scope): boolean
  search(scope: Scope, query: string): Passage | undefined
  locate(scope: Scope, reference: string): Passage | undefined
}

interface Command extends Tenant {
  id: string
  expected: string | null
}
export interface AccessGrant extends Command {
  expires?: number
  project: Project | null
  readers: Reader[]
}
export interface Publish extends AccessGrant, Omit<Source, 'revision'> {}
export interface KnowledgeAdmin {
  grant(input: AccessGrant): { revision: string }
  put(input: Publish): { revision: string }
  remove(input: Command, erase: boolean): void
  list(input: Tenant): unknown[]
}

function check(ok: unknown): asserts ok {
  if (!ok) throw Error('请核对知识库命令、授权与版本。')
}
const code = (value: unknown): value is string => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value)
const token = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)
const reader = (item: unknown): item is Reader =>
  record(item) && Object.keys(item).length === 2 && code(item.owner) && code(item.session)
const project = (item: unknown): item is Project | null =>
  item === null || (record(item) && Object.keys(item).length === 2 && code(item.id) && token(item.version))

// Both the host CLI and the explicitly enabled operator panel enter here.
// The employee search tool has no access to the administration port.
export function manage(admin: KnowledgeAdmin, data: unknown, lookup?: KnowledgeReader) {
  check(record(data))
  const { op, space, company, approved, id, expected } = data
  check(token(space) && code(company))
  if (op === 'list') {
    check(Object.keys(data).length === 3)
    return admin.list({ space, company })
  }
  if (op === 'locate') {
    const { reference, owner, session } = data
    check(lookup && approved === true && Object.keys(data).length === 8 && project(data.project) &&
      code(owner) && code(session) && typeof reference === 'string' && reference.length <= 180)
    const passage = lookup.locate({ space, company, owner, session, project: data.project }, reference)
    check(passage)
    return passage
  }
  check(approved === true && code(id) &&
    (expected === null || (typeof expected === 'string' && /^[a-f0-9]{32}$/.test(expected))))
  const command = { space, company, id, expected }
  if (op === 'delete' || op === 'revoke') {
    check(Object.keys(data).length === 6 && expected)
    admin.remove(command, op === 'delete')
    return { id, status: op === 'delete' ? 'deleted' : 'revoked' }
  }
  const { title, body, readers, expires } = data
  const timed = Object.hasOwn(data, 'expires')
  check(!timed || (typeof expires === 'number' && Number.isSafeInteger(expires) &&
    expires > Date.now() && expires <= 8640000000000000))
  check(project(data.project) && Array.isArray(readers) && readers.length >= 1 && readers.length <= 16 &&
    readers.every(reader) && new Set(readers.map((r) => r.owner)).size === readers.length)
  const grant = { ...command, readers, project: data.project,
    ...(typeof expires === 'number' ? { expires } : {}) }
  const fields = Object.keys(data).length - Number(timed)
  if (op === 'grant') {
    check(fields === 8 && expected)
    return { id, ...admin.grant(grant) }
  }
  check(op === 'put' && fields === 10 &&
    typeof title === 'string' && title.length <= 80 && !title.includes('\n') && validBody(title) &&
    validBody(body))
  return { id, ...admin.put({ ...grant, title, body }) }
}
