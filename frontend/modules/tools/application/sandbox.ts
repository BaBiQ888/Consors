// All user-defined names live in Maps. Expressions are parsed as data with no
// JS property access, imports, host paths or call targets supplied at runtime.
import { employee, profileOf, validateAccess } from '../../../../shared/domain/employees/agent'
import type { Company } from '../../../../shared/domain/office/model'
import { delimited } from '../../projects/application/documentsRead'

export type VirtualFile = { name: string; text: string }
export type Job = { company: string; owner: string; code: string; inputs: VirtualFile[] }
export type Result = { files: VirtualFile[]; steps: number; characters: number }
export const limits = Object.freeze({
  code: 6000,
  input: 30000,
  steps: 60000,
  work: 3000000,
  output: 30000,
  files: 4,
  ms: 5000,
})

export const summaryCode = `# 逐行编号，保留原始行号
count = 0
chars = 0
for line in lines("input.txt")
  if trim(line) != ""
    count = count + 1
    chars = chars + len(trim(line))
    write "notes.txt", "[", index, "] ", line
  end
end
print "非空行 ", count, " 行，共 ", chars, " 个字符。"`

export const sales = `部门,项目,金额,状态
设计,手册,120,通过
编辑,初稿,180,通过
设计,封面,120,通过
编辑,修改,60,待验收`
export const salesCode = `# 只合计已通过的项目
total = 0
for row in csv("input.csv")
  if field(row, "状态") == "通过"
    amount = number(field(row, "金额"))
    add field(row, "部门"), amount
    total = total + amount
  else
    write "pending.txt", "待核对项目　", field(row, "项目")
  end
end
for team in groups()
  print team, "　", value(team), " 元"
end
print "合计 ", total, " 元"`

function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw Error(message)
}
function validText(s: string) {
  return (
    typeof s === 'string' &&
    !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069\ud800-\udfff\ufffd]/u.test(s)
  )
}
type Row = Map<string, string>
type Value = string | number | boolean | Row
type Expr =
  | { kind: 'value'; value: Value }
  | { kind: 'variable'; name: string }
  | { kind: 'call'; name: string; args: Expr[] }
  | { kind: 'operator'; op: string; left: Expr; right: Expr }
type Statement = { line: number } & (
  | { kind: 'set'; name: string; value: Expr }
  | { kind: 'write'; file: string; args: Expr[] }
  | { kind: 'add'; key: Expr; amount: Expr }
  | { kind: 'if'; test: Expr; yes: Statement[]; no: Statement[] }
  | { kind: 'for'; name: string; source: string; file?: string; count?: Expr; body: Statement[] }
)
const levels = new Map<string, number>([
  ['==', 1],
  ['!=', 1],
  ['>', 1],
  ['>=', 1],
  ['<', 1],
  ['<=', 1],
  ['+', 2],
  ['-', 2],
  ['*', 3],
  ['/', 3],
  ['%', 3],
])
const arities = new Map<string, number>([
  ['number', 1],
  ['trim', 1],
  ['len', 1],
  ['contains', 2],
  ['field', 2],
  ['value', 1],
  ['round', 1],
])
const syntax = /\s+|"(?:[^"\\]|\\.)*"|[a-zA-Z_]\w*|\d+(?:\.\d+)?|==|!=|>=|<=|[()=,+*/%<>-]/gy
function tokenize(raw: string) {
  const tokens: string[] = []
  for (let at = 0; at < raw.length; ) {
    syntax.lastIndex = at
    const m = syntax.exec(raw)
    check(m, '不支持的字符或未闭合的字符串。')
    if (m[0].trim()) tokens.push(m[0])
    at = syntax.lastIndex
    check(tokens.length <= 100, '每行最多 100 个词和符号。')
  }
  return tokens
}
function literal(t: string) {
  check(t?.startsWith('"'), '请使用双引号包裹文字。')
  let x: string
  try {
    x = JSON.parse(t)
  } catch {
    throw Error('字符串中含无效的转义字符。')
  }
  check(validText(x), '请移除无效或不可见字符。')
  return x
}
function lineError(line: number, error: unknown): never {
  throw Error('第 ' + line + ' 行 · ' + (error as Error).message)
}
function parse(code: string, inputs: Set<string>) {
  const outputs = new Set<string>()
  const program: Statement[] = []
  const stack: { parent: Statement[]; alternative?: Statement[]; start: number }[] = []
  let block = program
  for (const [offset, raw] of code.split(/\r\n?|\n/).entries()) {
    const line = offset + 1
    if (!raw.trim() || raw.trimStart().startsWith('#')) continue
    try {
      const tokens = tokenize(raw)
      let pos = 0
      const take = () => tokens[pos++]
      const expect = (t: string) => check(take() === t, '应为 ' + t + '。')
      const variable = (t: string) => {
        check(
          /^[a-zA-Z_]\w{0,31}$/.test(t || '') &&
            !['if', 'else', 'for', 'end', 'in', 'index', 'print', 'write', 'add'].includes(t),
          '请检查变量名，index 为内置行号。',
        )
        return t
      }
      const input = () => {
        const name = literal(take())
        check(inputs.has(name), '请先挂载程序指定的虚拟文件。')
        return name
      }
      function expression(precedence = 0, depth = 0): Expr {
        check(depth <= 16, '表达式嵌套最多 16 层。')
        const token = take()
        check(token, '缺少表达式。')
        let left: Expr
        if (token === '(') {
          left = expression(0, depth + 1)
          expect(')')
        } else if (token === '-') {
          left = {
            kind: 'operator',
            op: '-',
            left: { kind: 'value', value: 0 },
            right: expression(4, depth + 1),
          }
        } else if (token.startsWith('"')) left = { kind: 'value', value: literal(token) }
        else if (/^\d/.test(token)) left = { kind: 'value', value: finite(Number(token)) }
        else if (tokens[pos] === '(') {
          take()
          const args: Expr[] = []
          if (token === 'read') args.push({ kind: 'value', value: input() })
          else {
            const arity = arities.get(token)
            check(arity, '只允许使用内置函数。')
            for (let i = 0; i < arity; i++) {
              if (i) expect(',')
              args.push(expression(0, depth + 1))
            }
          }
          expect(')')
          left = { kind: 'call', name: token, args }
        } else {
          check(/^[a-zA-Z_]\w{0,31}$/.test(token), '请检查表达式中的变量或数值。')
          left = { kind: 'variable', name: token }
        }
        while ((levels.get(tokens[pos]) || 0) > precedence) {
          const op = take()
          left = { kind: 'operator', op, left, right: expression(levels.get(op), depth + 1) }
        }
        return left
      }
      const first = take()
      if (first === 'if') {
        const test = expression(),
          yes: Statement[] = [],
          no: Statement[] = []
        block.push({ kind: 'if', test, yes, no, line })
        stack.push({ parent: block, alternative: no, start: line })
        block = yes
      } else if (first === 'else') {
        const parent = stack.at(-1)
        check(parent?.alternative, 'else 只能出现在 if 内一次。')
        block = parent.alternative
        delete parent.alternative
      } else if (first === 'end') {
        const parent = stack.pop()
        check(parent, '没有对应的 if 或 for。')
        block = parent.parent
      } else if (first === 'for') {
        const name = variable(take())
        expect('in')
        const source = take()
        check(
          ['lines', 'csv', 'range', 'groups'].includes(source),
          '请使用 lines、csv、range 或 groups。',
        )
        expect('(')
        const file = source === 'lines' || source === 'csv' ? input() : undefined
        const count = source === 'range' ? expression() : undefined
        expect(')')
        const body: Statement[] = []
        block.push({ kind: 'for', name, source, file, count, body, line })
        stack.push({ parent: block, start: line })
        block = body
      } else if (first === 'add') {
        const key = expression()
        expect(',')
        block.push({ kind: 'add', key, amount: expression(), line })
      } else if (first === 'write' || first === 'print') {
        const file = first === 'print' ? 'stdout.txt' : literal(take())
        if (first === 'write') {
          check(
            /^[a-zA-Z0-9_-]{1,42}\.txt$/.test(file) && file !== 'stdout.txt' && !inputs.has(file),
            '输出文件请另取英文文件名，扩展名 .txt，禁止路径和覆盖。',
          )
          expect(',')
        }
        outputs.add(file)
        check(outputs.size <= limits.files, '最多生成四份文件，含标准输出。')
        const args = [expression()]
        while (tokens[pos] === ',') {
          take()
          args.push(expression())
        }
        block.push({ kind: 'write', file, args, line })
      } else {
        const name = variable(first)
        expect('=')
        block.push({ kind: 'set', name, value: expression(), line })
      }
      check(stack.length <= 8, '程序块嵌套最多 8 层。')
      check(pos === tokens.length, '一行只支持一条完整指令。')
    } catch (e) {
      lineError(line, e)
    }
  }
  check(!stack.length, '第 ' + stack.at(-1)?.start + ' 行的程序块缺少 end。')
  check(outputs.size, '请用 print 或 write 指定输出。')
  return { program, outputs: [...outputs] }
}

function finite(n: number) {
  check(
    Number.isFinite(n) && Math.abs(n) <= Number.MAX_SAFE_INTEGER,
    '数值超出范围，请检查除数或输入。',
  )
  return n
}
function numeric(v: Value) {
  check(typeof v === 'number', '算术运算只接受数值，请用 number 转换。')
  return v
}
function string(v: Value) {
  check(typeof v === 'string', '此处需要文本。')
  return v
}
function scalar(v: Value) {
  check(!(v instanceof Map), '请用 field 读取 CSV 行中的列。')
  return String(v)
}
function operate(op: string, left: Value, right: Value): Value {
  if (op === '==' || op === '!=') {
    check(!(left instanceof Map || right instanceof Map), '无法直接比较 CSV 行。')
    return op === '==' ? left === right : left !== right
  }
  const a = numeric(left),
    b = numeric(right)
  switch (op) {
    case '+':
      return finite(a + b)
    case '-':
      return finite(a - b)
    case '*':
      return finite(a * b)
    case '/':
      return finite(a / b)
    case '%':
      return finite(a % b)
    case '>':
      return a > b
    case '<':
      return a < b
    case '>=':
      return a >= b
    case '<=':
      return a <= b
    default:
      throw Error('无法识别运算符。')
  }
}
function compile(c: Company, job: Job) {
  check(c.id === job.company, '公司已切换，请重新授权。')
  const person = employee(c, job.owner)
  const profile = profileOf(person)
  validateAccess(profile, 'private', 'extract')
  check(
    typeof job.code === 'string' && job.code.length <= limits.code && validText(job.code),
    '程序最多 6000 字符，请移除无效字符。',
  )
  check(
    Array.isArray(job.inputs) && job.inputs.length >= 1 && job.inputs.length <= limits.files,
    '请挂载一至四份文件。',
  )
  const files: VirtualFile[] = []
  const names = new Set<string>()
  let total = 0
  for (const { name, text } of job.inputs) {
    check(
      typeof name === 'string' &&
        /^[a-zA-Z0-9_-]{1,42}\.(?:txt|md|csv)$/.test(name) &&
        name !== 'stdout.txt' &&
        !names.has(name),
      '虚拟文件名需唯一，支持英文字母、数字、短横线、下划线及 .txt、.md、.csv 后缀。',
    )
    check(
      typeof text === 'string' && (total += text.length) <= limits.input && validText(text),
      '输入文件合计最多 30000 字符，请移除无效字符。',
    )
    names.add(name)
    files.push({ name, text })
  }
  const { program, outputs } = parse(job.code, names)
  return {
    program,
    preview: {
      company: c.id,
      companyName: c.name,
      owner: person.id,
      employee: person.name,
      role: person.role,
      code: job.code,
      inputs: files,
      outputs,
    },
  }
}

export type Preview = ReturnType<typeof compile>['preview']
const issued = new WeakMap<Preview, string>()
export function inspect(c: Company, job: Job) {
  const { preview } = compile(c, job)
  issued.set(preview, JSON.stringify(preview))
  return preview
}
export function current(c: Company, job: Job, preview: Preview) {
  try {
    return JSON.stringify(compile(c, job).preview) === JSON.stringify(preview)
  } catch {
    return false
  }
}

// The parser has no callback to the UI. Each run owns a fresh frame, a fixed
// set of read-only string inputs and an initially empty output directory.
export async function execute(
  c: Company,
  job: Job,
  preview: Preview,
  confirmed: boolean,
  signal: AbortSignal,
): Promise<Result> {
  check(confirmed === true, '请先确认本次运行。')
  const review = issued.get(preview)
  issued.delete(preview)
  const fresh = compile(c, job)
  check(
    review === JSON.stringify(preview) && review === JSON.stringify(fresh.preview),
    '人员、程序或文件已改变，请重新检查。',
  )
  const inputs = new Map(fresh.preview.inputs.map((f) => [f.name, f.text]))
  const outputs = new Map<string, string[]>()
  const vars = new Map<string, Value>()
  const groups = new Map<string, number>()
  let steps = 0,
    work = 0,
    characters = 0,
    line = 0,
    next = 0
  const start = performance.now()
  function charge(n = 0) {
    work += n
    check(++steps <= limits.steps && work <= limits.work, '已达到执行步数或文本处理上限。')
  }
  function evaluate(x: Expr): Value {
    charge()
    if (x.kind === 'value') return x.value
    if (x.kind === 'variable') {
      const value = vars.get(x.name)
      check(value !== undefined, '变量 ' + x.name + ' 尚未赋值。')
      return value
    }
    if (x.kind === 'operator') {
      const a = evaluate(x.left),
        b = evaluate(x.right)
      charge((typeof a === 'string' ? a.length : 0) + (typeof b === 'string' ? b.length : 0))
      return operate(x.op, a, b)
    }
    const [a, b] = x.args.map(evaluate)
    charge((typeof a === 'string' ? a.length : 0) + (typeof b === 'string' ? b.length : 0))
    switch (x.name) {
      case 'read':
        return inputs.get(string(a))!
      case 'trim':
        return string(a).trim()
      case 'len':
        return Array.from(string(a)).length
      case 'contains':
        return string(a).includes(string(b))
      case 'round':
        return Math.round(numeric(a))
      case 'number': {
        const raw = string(a).trim()
        check(/^[+-]?\d+(?:\.\d+)?$/.test(raw), '无法转换为十进制数，请检查原文。')
        return finite(Number(raw))
      }
      case 'field': {
        check(a instanceof Map && a.has(string(b)), 'CSV 中没有指定列，请核对表头。')
        return a.get(string(b))!
      }
      case 'value':
        return groups.get(string(a)) ?? 0
      default:
        throw Error('未知函数。')
    }
  }
  function entries(s: Extract<Statement, { kind: 'for' }>): Value[] {
    if (s.source === 'range') {
      const n = numeric(evaluate(s.count!))
      check(Number.isSafeInteger(n) && n >= 0 && n <= 10000, 'range 仅支持 0 至 10000 的整数。')
      charge(n)
      return Array.from({ length: n }, (_, i) => i + 1)
    }
    if (s.source === 'groups') {
      charge(groups.size)
      return [...groups.keys()]
    }
    const raw = inputs.get(s.file!)!
    charge(raw.length)
    const data = raw.replace(/\r\n?/g, '\n')
    if (s.source === 'lines') return data.split('\n')
    const [head, ...rows] = delimited(data, ',')
    check(
      head.every((x) => !!x.trim()) && new Set(head).size === head.length,
      '请检查 CSV 表头，每列需要唯一的非空名称。',
    )
    return rows.map((row) => new Map(head.map((key, i) => [key, row[i]])))
  }
  async function* walk(block: Statement[]): AsyncGenerator<void> {
    for (const s of block) {
      line = s.line
      if (steps >= next) yield
      charge()
      switch (s.kind) {
        case 'set':
          vars.set(s.name, evaluate(s.value))
          break
        case 'add': {
          const name = string(evaluate(s.key)).trim()
          check(name && name.length <= 128, '分组名需 1 至 128 个字符。')
          groups.set(name, finite((groups.get(name) ?? 0) + numeric(evaluate(s.amount))))
          check(groups.size <= 1000, '分组数超过 1000。')
          break
        }
        case 'write': {
          const chunks = outputs.get(s.file) || []
          for (const arg of s.args) {
            const value = scalar(evaluate(arg))
            characters += value.length
            check(characters <= limits.output, '输出超过 30000 字符，请缩小范围。')
            chunks.push(value)
          }
          check(++characters <= limits.output, '输出超过 30000 字符，请缩小范围。')
          chunks.push('\n')
          outputs.set(s.file, chunks)
          break
        }
        case 'if': {
          const test = evaluate(s.test)
          check(typeof test === 'boolean', 'if 需要比较结果或 contains。')
          yield* walk(test ? s.yes : s.no)
          break
        }
        case 'for': {
          const list = entries(s)
          const outer = vars.get(s.name),
            index = vars.get('index')
          for (const [i, item] of list.entries()) {
            line = s.line
            if (steps >= next) yield
            charge()
            vars.set(s.name, item)
            vars.set('index', i + 1)
            yield* walk(s.body)
          }
          if (outer === undefined) vars.delete(s.name)
          else vars.set(s.name, outer)
          if (index === undefined) vars.delete('index')
          else vars.set('index', index)
          break
        }
      }
    }
  }
  function active() {
    signal.throwIfAborted()
    check(performance.now() - start < limits.ms, '超过 5 秒，运行已停止。')
  }
  try {
    for await (const _ of walk(fresh.program)) {
      active()
      next = steps + 512
      await new Promise((resolve) => setTimeout(resolve, 0))
      active()
    }
    active()
  } catch (e) {
    signal.throwIfAborted()
    lineError(line, e)
  }
  const files = Array.from(outputs, ([name, chunks]) => ({ name, text: chunks.join('') }))
  files.sort((a, b) => Number(b.name === 'stdout.txt') - Number(a.name === 'stdout.txt'))
  return { files, steps, characters }
}

// Only this generic grammar and the explicitly entered goal may be submitted
// for authoring. Input contents and actual virtual filenames are never added.
export const language = `按目标编写 Consors 沙箱程序，只返回纯源码，最多 6000 字符，无代码围栏。不能使用其他语言或访问宿主。
一行一条，注释单独一行以 # 开头。变量为英文标识符。赋值 n = 0。数字支持 + - * / % 与括号，文本用 JSON 双引号。比较 == != > >= < <= 。无布尔组合，条件可嵌套。
if 条件、可选的 else 和 end 各占一行。for x in lines("input.txt") 逐行，for x in csv("input.csv") 按首行表头循环数据行，for x in range(5) 从 1 到 5，均以单独一行 end 结束。index 是本层序号，从 1 开始。 CSV 列为文字，取值 field(x,"金额")。
可用 read("input.txt")、number(文字)、round(数值)、trim(文字)、contains(文字,子串)、len(文字)。add 文本键, 数值 累加分组。for k in groups() 遍历组名，value(k) 取累计值。
print "合计 ", n 输出一行。write "report.txt", x 追加至新建文本文件，每行可用逗号连接多个值。文件名只能是英文字母、数字、短横线和下划线加扩展名。没有声明输入名时默认 input.txt，CSV 用 input.csv。不得假设其他数据或功能。`
export function authored(value: string) {
  const raw = value.trim()
  const lines = raw.split(/\r?\n/)
  const text =
    lines.length > 2 &&
    /^\x60{3}[a-zA-Z0-9_-]*\s*$/.test(lines[0]) &&
    lines.at(-1) === '\x60\x60\x60'
      ? lines.slice(1, -1).join('\n')
      : raw
  check(
    text.trim() && text.length <= limits.code && validText(text),
    '模型草稿为空、过长或包含无效字符。',
  )
  return text
}
