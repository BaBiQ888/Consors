import { integer, list, record } from './input.ts'
// Two fixed programs compare the same column of small integers. The protocol
// deliberately has no filename, script, flags or executable-name field.
import { execFile } from 'node:child_process'
import { access, constants } from 'node:fs/promises'
import { tmpdir } from 'node:os'

const js = `let s=''
process.stdin.setEncoding('utf8')
for await (const b of process.stdin) s+=b
const n=JSON.parse(s)
console.log(JSON.stringify([n.length,n.reduce((a,b)=>a+b,0),Math.min(...n),Math.max(...n)]))`
const py = `import sys, json
n=json.load(sys.stdin)
print(json.dumps([len(n),sum(n),min(n),max(n)]))`
async function python() {
  for (const path of ['/usr/local/bin/python3', '/opt/homebrew/bin/python3', '/usr/bin/python3']) {
    try {
      await access(path, constants.X_OK)
      return path
    } catch {}
  }
  throw Error('本机未找到 Python 3，请选择仅在浏览器计算。')
}
function fixed(executable: string, args: string[], values: number[], signal?: AbortSignal) {
  return new Promise<number[]>((resolve, reject) => {
    const fail = () =>
      reject(
        Error(
          signal?.aborted
            ? '已停止本次核对。'
            : '未能启动内置程序，请检查本机 Python 3 与 Node.js。',
        ),
      )
    const child = execFile(
      executable,
      args,
      {
        signal,
        timeout: 4500,
        maxBuffer: 2048,
        killSignal: 'SIGKILL',
        windowsHide: true,
        cwd: tmpdir(),
        env: { LANG: 'C', LC_ALL: 'C' },
        encoding: 'utf8',
      },
      (error, out) => {
        if (error || signal?.aborted) return fail()
        try {
          const nums: unknown = JSON.parse(out)
          if (list(nums) && nums.length === 4 && nums.every(integer)) {
            return resolve(nums)
          }
        } catch {}
        fail()
      },
    )
    child.stdin?.on('error', fail)
    child.stdin?.end(JSON.stringify(values))
  })
}
class RecipeService {
  #active = 0
  async compare(values: number[], signal?: AbortSignal) {
    if (signal?.aborted) throw Error('本次核对已停止。')
    if (this.#active >= 2) throw Error('正在处理其他表格，请稍后再试。')
    this.#active++
    try {
      const exe = await python()
      const pythonResult = await fixed(
        exe,
        ['-I', '-S', '-B', '-X', 'utf8', '-c', py],
        values,
        signal,
      )
      const nodeResult = await fixed(
        process.execPath,
        ['--no-addons', '--input-type=module', '-e', js],
        values,
        signal,
      )
      if (!pythonResult.every((n, i) => nodeResult[i] === n)) {
        throw Error('两份结果不一致，请核查原文。')
      }
      return { python: pythonResult, node: nodeResult }
    } finally {
      this.#active--
    }
  }
}
const recipes = new RecipeService()

export async function handleRecipe(data: unknown, signal?: AbortSignal) {
  if (
    !record(data) || data.action !== 'totals' ||
    data.confirmed !== true ||
    Object.keys(data).length !== 3 ||
    !list(data.values) ||
    !data.values.length ||
    data.values.length > 199 ||
    !data.values.every((n): n is number => integer(n) && Math.abs(n) <= 1000000000)
  ) {
    throw Error('请确认本次数字列。仅接受 1 至 199 个范围内的整数。')
  }
  return recipes.compare(data.values, signal)
}
