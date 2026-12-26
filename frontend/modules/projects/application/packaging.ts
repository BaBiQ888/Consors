import { unzipSync, zipSync } from 'fflate/browser'
import { approved, latest, limits, validPortfolio, type DeliveryProject } from '../../../../shared/domain/projects/deliveryProject'
import { prepareDesktopFile } from './desktopActions'

export const maxPackageSize = 2_000_000
export type PackageOptions = { ids?: string[]; source?: boolean }
type Row = { id: string; title: string; version: number; body: string }
type Payload = { id: string; title: string; tasks: Row[]; source?: string }
type File66 = { name: string; size: number; sha256: string }

function check(ok: unknown, message = '交付包结构有误，请选择未经修改的原始 ZIP。'): asserts ok {
  if (!ok) throw Error(message)
}

async function hash(bytes: Uint8Array) {
  check(globalThis.crypto?.subtle, '当前页面不能计算 SHA-256，请在本机工作台或 HTTPS 页面重试。')
  const buffer = await globalThis.crypto.subtle.digest('SHA-256', new Uint8Array(bytes))
  return Array.from(new Uint8Array(buffer), (n) => n.toString(16).padStart(2, '0')).join('')
}

function line(s: string, max: number) {
  return (
    typeof s === 'string' &&
    s.trim() &&
    s.length <= max &&
    !/[\x00-\x08\x0b\x0c\x0e-\x1f\u202a-\u202e\u2066-\u2069\ufeff\ufffe\uffff\ud800-\udfff]/u.test(
      s,
    )
  )
}
function identity(id: string, title: string) {
  check(
    typeof id === 'string' &&
      /^[a-zA-Z0-9_-]{1,64}$/.test(id) &&
      line(title, limits.title) &&
      !/[\n\r\t]/.test(title),
    '请检查项目和任务的编号与标题。',
  )
}

// Only these fields may leave the project. In particular, never spread an
// entire step, version or person into the archive, even as JSON metadata.
function select(p: DeliveryProject, options: PackageOptions): Payload {
  check(
    validPortfolio({ active: p.id, projects: [p] }) && approved(p),
    '请在版本审批中通过全部任务，再打包。',
  )
  const { ids = p.steps.map((s) => s.id), source = false } = options
  check(
    typeof source === 'boolean' &&
      Array.isArray(ids) &&
      ids.length &&
      ids.length <= limits.steps &&
      new Set(ids).size === ids.length,
    '请选择至少一项任务，不能重复选择。',
  )
  const tasks = p.steps
    .filter((s) => ids.includes(s.id))
    .map((step) => {
      const v = latest(p, step.id)!
      return { id: step.id, title: step.title, version: v.number, body: v.body }
    })
  check(tasks.length === ids.length, '任务已变更，请重新选择。')
  return { id: p.id, title: p.title, tasks, source: source ? p.source : undefined }
}

// Explicit local calendar values keep ZIP metadata independent of export time
// and time zone. The only ZIP we inflate is our own freshly encoded document.
const mtime = new Date(2000, 0, 1, 12)
const encode = (s: string) => new Uint8Array(new TextEncoder().encode(s))
const prefix = (index: number, version: number) =>
  String(index + 1).padStart(2, '0') + '-v' + version

async function assemble(data: Payload) {
  identity(data.id, data.title)
  check(
    data.tasks.length &&
      data.tasks.length <= limits.steps &&
      new Set(data.tasks.map((t) => t.id)).size === data.tasks.length,
  )
  const content: Record<string, Uint8Array> = {}
  const tasks = data.tasks.map(({ id, title, version, body }, i) => {
    identity(id, title)
    check(Number.isSafeInteger(version) && version > 0 && version <= limits.versions)
    check(line(body, limits.body), '请检查审批稿内是否包含不支持的控制字符。')
    const name = prefix(i, version)
    const markdown = name + '.md'
    const word = name + '.docx'
    content[markdown] = encode(body)
    const encoded = prepareDesktopFile({ name, text: body }, 'docx')
    content[word] = zipSync(unzipSync(encoded.bytes), { mtime, level: 6 })
    return { id, title, version, markdown, word }
  })
  if (data.source !== undefined) {
    check(line(data.source, limits.source), '请检查来源材料，或取消附带来源。')
    content['source.txt'] = encode(data.source)
  }
  const files: File66[] = await Promise.all(
    Object.entries(content).map(async ([name, bytes]) => ({
      name,
      size: bytes.length,
      sha256: await hash(bytes),
    })),
  )
  const manifest = {
    schema: 'consors.delivery/1',
    project: { id: data.id, title: data.title },
    tasks,
    source: data.source !== undefined,
    files,
  }
  const json = encode(JSON.stringify(manifest, null, 2) + '\n')
  content['manifest.json'] = json
  const checksums = [...files, { name: 'manifest.json', sha256: await hash(json) }]
  content['SHA256SUMS'] = encode(checksums.map((f) => f.sha256 + '  ' + f.name + '\n').join(''))
  const bytes = zipSync(content, { mtime, level: 0 })
  check(bytes.length <= maxPackageSize, '交付包超过 2 MB，请减少任务数后分批打包。')
  const sha256 = await hash(bytes)
  return { bytes, name: 'Consors-' + sha256.slice(0, 12) + '.zip', sha256, manifest }
}

export async function packProject(project: DeliveryProject, options: PackageOptions = {}) {
  return assemble(select(project, options))
}
export type ProjectPackage = Awaited<ReturnType<typeof packProject>>

// Our outer ZIP only uses uncompressed, flat files without descriptors. Read
// bounded text directly. Never inflate, execute, or extract user-supplied data.
// The final byte comparison also checks both directories, CRCs and unknown fields.
function read(bytes: Uint8Array): Payload {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
  const files = new Map<string, Uint8Array>()
  let pos = 0
  while (pos + 30 <= bytes.length && view.getUint32(pos, true) === 0x04034b50) {
    const n = view.getUint16(pos + 26, true)
    const size = view.getUint32(pos + 18, true)
    const start = pos + 30 + n
    check(
      n > 0 &&
        n <= 24 &&
        size > 0 &&
        start + size <= bytes.length &&
        view.getUint16(pos + 6, true) === 0 &&
        view.getUint16(pos + 8, true) === 0 &&
        view.getUint16(pos + 28, true) === 0 &&
        view.getUint32(pos + 22, true) === size,
    )
    const name = decoder.decode(bytes.subarray(pos + 30, start))
    check(
      /^(?:manifest\.json|SHA256SUMS|source\.txt|[0-9]{2}-v[1-9][0-9]?\.(?:md|docx))$/.test(name) &&
        !files.has(name) &&
        files.size < limits.steps * 2 + 3,
    )
    files.set(name, bytes.subarray(start, start + size))
    pos = start + size
  }
  const text = (name: string, max: number) => {
    const file = files.get(name)
    check(file && file.length <= max)
    return decoder.decode(file)
  }
  const m = JSON.parse(text('manifest.json', 32_768))
  check(
    m?.schema === 'consors.delivery/1' &&
      typeof m.source === 'boolean' &&
      Array.isArray(m.tasks) &&
      m.tasks.length > 0 &&
      m.tasks.length <= limits.steps,
  )
  const tasks = m.tasks.map(({ id, title, version }: Row, i: number) => {
    check(Number.isSafeInteger(version))
    return { id, title, version, body: text(prefix(i, version) + '.md', limits.body * 4) }
  })
  return {
    id: m.project.id,
    title: m.project.title,
    tasks,
    source: m.source ? text('source.txt', limits.source * 4) : undefined,
  }
}

export async function verifyPackage(input: Uint8Array, project?: DeliveryProject) {
  check(
    input && input.byteLength >= 22 && input.byteLength <= maxPackageSize,
    '请选择不超过 2 MB 的交付 ZIP。',
  )
  const bytes = new Uint8Array(input)
  let data: Payload
  try {
    data = read(bytes)
  } catch {
    throw Error('交付包结构有误或文件已损坏，请选择本版生成的原始 ZIP。')
  }
  const rebuilt = await assemble(data)
  check(
    bytes.length === rebuilt.bytes.length && bytes.every((b, i) => rebuilt.bytes[i] === b),
    '文件、清单或校验值已改变，请向交付人索取原包。',
  )
  if (project) {
    check(project.id === data.id, '该交付包属于其他项目。')
    const selected = select(project, {
      ids: data.tasks.map((t) => t.id),
      source: data.source !== undefined,
    })
    check(
      JSON.stringify(selected) === JSON.stringify(data),
      '交付内容与当前审批版本不符，请重新打包。',
    )
  }
  return { sha256: rebuilt.sha256, manifest: rebuilt.manifest }
}
