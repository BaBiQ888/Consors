import type { Stats } from 'node:fs'
import { type Environment, errorCode, exact, list as array, record } from './input.ts'
// Docker is the execution boundary. Never pass a submitted program to a host
// interpreter, shell, filesystem mount, command line, Docker context or URL.
import { spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { existsSync, realpathSync } from 'node:fs'
import { mkdtemp, rm, stat } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const languages = ['python', 'javascript'] as const
type Language = typeof languages[number]
type TextFile = { name: string; text: string }
type Job = { language: Language; code: string; files: TextFile[]; packages: string[] }
type Package =
  & { name: string; version: string }
  & (
    | { file?: never; sha256?: never }
    | { language: Language; file: string; sha256: string }
  )
type Configuration = { image: string; packages: Package[] }
type Ticket = { signature: string; imageId: string; expires: number }
type Docker = (
  args: string[],
  input: string,
  signal: AbortSignal | undefined,
  ms: number,
) => Promise<string>
type RuntimeOptions = { docker?: Docker; clock?: () => number; env?: Environment }
function isLanguage(value: unknown): value is Language {
  return value === 'python' || value === 'javascript'
}
const filename = /^[a-zA-Z0-9_-]{1,42}\.(txt|md|json|csv|tsv|ndjson)$/
const digest = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex')
function check(ok: unknown, msg = '请核对程序、依赖和输入文件。'): asserts ok {
  if (!ok) throw Error(msg)
}
const safeText = (s: unknown): s is string =>
  typeof s === 'string' &&
  s.isWellFormed() &&
  !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069\ufffd]/u.test(s)
const validFile = (f: unknown): f is TextFile =>
  exact(f, ['name', 'text']) &&
  typeof f.name === 'string' &&
  filename.test(f.name) &&
  !['stdout.txt', 'stderr.txt'].includes(f.name.toLowerCase()) &&
  safeText(f.text)
function files(data: unknown): data is TextFile[] {
  return (
    array(data) &&
    data.length <= 4 &&
    data.every(validFile) &&
    new Set(data.map((f) => f.name.toLowerCase())).size === data.length &&
    data.reduce((n, f) => n + Buffer.byteLength(f.text), 0) <= 64000
  )
}

function settings(lang: unknown, env: Environment): Configuration {
  check(isLanguage(lang))
  const python = lang === 'python'
  const image = (python ? env.CONSORS_M44_PYTHON_IMAGE : env.CONSORS_M44_NODE_IMAGE)?.trim() ||
    (python ? 'python:3.13-slim' : 'node:22-bookworm-slim')
  check(
    /^[a-z0-9][a-z0-9_.-]{0,63}(?:\/[a-z0-9][a-z0-9_.-]{0,63}){0,3}(?::[A-Za-z0-9_][A-Za-z0-9._-]{0,59}|@sha256:[0-9a-f]{64})$/
      .test(
        image,
      ),
    '本地镜像须指定仓库名及固定标签或摘要。',
  )
  let list: unknown
  const error = '请核对 CONSORS_M44_PACKAGES 离线依赖清单。'
  try {
    list = JSON.parse(env.CONSORS_M44_PACKAGES?.trim() || '[]')
  } catch {
    throw Error(error)
  }
  check(array(list) && list.length <= 24, error)
  const packages: Package[] = [{
    name: python ? 'consors_stats' : 'consors-stats',
    version: '1.0.0',
  }]
  for (const pkg of list) {
    check(
      exact(pkg, ['language', 'name', 'version', 'file', 'sha256']) &&
        isLanguage(pkg.language),
      error,
    )
    if (pkg.language !== lang) continue
    const { name, version, file, sha256, language } = pkg
    check(
      typeof name === 'string' &&
        /^[a-z][a-z0-9_-]{0,48}$/.test(name) &&
        typeof version === 'string' &&
        /^\d{1,5}(?:\.\d{1,5}){1,3}$/.test(version) &&
        typeof sha256 === 'string' &&
        /^[a-f0-9]{64}$/.test(sha256) &&
        typeof file === 'string' &&
        /^[a-zA-Z0-9][a-zA-Z0-9_.-]{1,120}$/.test(file) &&
        file.endsWith(python ? '.whl' : '.tgz') &&
        !packages.some((p) => p.name.replaceAll('-', '_') === name.replaceAll('-', '_')),
      error,
    )
    packages.push({ name, version, file, sha256, language })
  }
  return { image, packages }
}

function verifyJob(job: unknown): asserts job is Job {
  check(
    exact(job, ['language', 'code', 'files', 'packages']) &&
      safeText(job.code) &&
      job.code.trim() &&
      job.code.length <= 10000 &&
      files(job.files),
  )
  check(isLanguage(job.language))
  check(
    array(job.packages) &&
      job.packages.length <= 4 &&
      new Set(job.packages).size === job.packages.length,
  )
  check(job.packages.every((name) => typeof name === 'string'), '只能安装清单内的离线依赖。')
}
function verify(job: Job, env: Environment): Configuration {
  const cfg = settings(job.language, env)
  return {
    ...cfg,
    packages: job.packages.map((name) => {
      const pkg = cfg.packages.find((p) => p.name === name)
      check(pkg, '只能安装清单内的离线依赖。')
      return pkg
    }),
  }
}

// These fixed launchers run INSIDE the container. Only UTF-8 data passes over
// stdin/stdout. The guest filesystem and generated paths never touch the host.
const pythonLauncher = String.raw`
import sys,json,os,stat,subprocess,hashlib
from pathlib import Path
def launch():
    job=json.load(sys.stdin)
    os.mkdir("input")
    os.mkdir("output")
    os.mkdir("lib")
    for f in job["files"]:
        p=Path("input",f["name"])
        p.write_text(f["text"],encoding="utf8")
        p.chmod(0o400)
    wheels=[]
    for pkg in job["packages"]:
        if "file" not in pkg:
            Path("lib/consors_stats.py").write_text('from statistics import mean, median, stdev\ndef summary(values):\n    a=list(values)\n    return {"count":len(a),"total":sum(a),"median":median(a) if a else None}\n',encoding="utf8")
        else:
            p=Path("/opt/consors",pkg["file"])
            if hashlib.sha256(p.read_bytes()).hexdigest()!=pkg["sha256"]:raise ValueError()
            wheels.append(str(p))
    if wheels:
        subprocess.run([sys.executable,"-I","-B","-m","pip","--isolated","install","--no-index","--disable-pip-version-check","--no-cache-dir","--no-deps","--no-compile","--target","lib",*wheels],check=True,timeout=6,stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        from importlib.metadata import distributions
        versions={d.name.lower().replace("-","_"):d.version for d in distributions(path=["lib"])}
        for p in job["packages"]:
            if "file" in p and versions.get(p["name"].replace("-","_"))!=p["version"]:raise ValueError()
    Path("main.py").write_text(job["code"],encoding="utf8")
    with open("out.log","w+b") as out,open("err.log","w+b") as err:
        try:
            r=subprocess.run([sys.executable,"-B","-E","-S","-u","-c",'import sys,runpy; sys.path.insert(0,"lib"); runpy.run_path("main.py",run_name="__main__")'],stdin=subprocess.DEVNULL,stdout=out,stderr=err,timeout=6)
        except subprocess.TimeoutExpired:
            return {"error":"limit"}
        out.seek(0)
        err.seek(0)
        stdout=out.read(64001)
        stderr=err.read(64001)
    if len(stdout)+len(stderr)>64000:return {"error":"output"}
    result={"ok":r.returncode==0,"stdout":stdout.decode(),"stderr":stderr.decode(),"files":[]}
    if not result["ok"]:return result
    if not stat.S_ISDIR(os.lstat("output").st_mode):raise ValueError()
    with os.scandir("output") as folder:
        for entry in folder:
            info=entry.stat(follow_symlinks=False)
            if not stat.S_ISREG(info.st_mode) or info.st_nlink!=1 or info.st_size>64000 or len(result["files"])>=4:return {"error":"output"}
            with open(entry.path,"rb") as f:
                result["files"].append({"name":entry.name,"text":f.read(64001).decode()})
    return result
try:
    print(json.dumps(launch(),ensure_ascii=False))
except Exception:
    print('{"error":"guest"}')
`

const nodeLauncher = String.raw`
const fs=require('node:fs'),cp=require('node:child_process'),crypto=require('node:crypto')
const read=path=>fs.readFileSync(path)
const decode=b=>new TextDecoder('utf-8',{fatal:true}).decode(b)
function launch(){
  const job=JSON.parse(decode(read(0)))
  for(const name of ['input','output','node_modules'])fs.mkdirSync(name)
  for(const f of job.files)fs.writeFileSync('input/'+f.name,f.text,{mode:0o400})
  const archives=[]
  for(const pkg of job.packages){
    if(pkg.file){
      const path='/opt/consors/'+pkg.file
      if(crypto.createHash('sha256').update(read(path)).digest('hex')!==pkg.sha256)throw Error()
      archives.push(path)
    }
  }
  if(archives.length){
    fs.writeFileSync('package.json','{"name":"consors-job","private":true,"version":"1.0.0"}')
    const installed=cp.spawnSync('npm',['install','--offline','--ignore-scripts','--no-audit','--no-fund','--package-lock=false','--no-update-notifier','--cache=./.cache',...archives],{timeout:6000,killSignal:'SIGKILL',stdio:'ignore'})
    if(installed.status!==0)throw Error()
    for(const pkg of job.packages)if(pkg.file){
      const info=JSON.parse(read('node_modules/'+pkg.name+'/package.json'))
      if(info.name!==pkg.name||info.version!==pkg.version)throw Error()
    }
  }
  if(job.packages.some(p=>!p.file)){
    fs.mkdirSync('node_modules/consors-stats')
    fs.writeFileSync('node_modules/consors-stats/index.js','exports.summary=values=>{const a=Array.from(values).sort((x,y)=>x-y),n=a.length;return {count:n,total:a.reduce((a,b)=>a+b,0),median:n?(a[(n-1)>>1]+a[n>>1])/2:null}}')
  }
  fs.writeFileSync('main.cjs',job.code)
  const r=cp.spawnSync(process.execPath,['--max-old-space-size=80','main.cjs'],{timeout:6000,killSignal:'SIGKILL',maxBuffer:64000,stdio:['ignore','pipe','pipe']})
  if(r.error||r.signal)return {error:r.error?.code==='ENOBUFS'?'output':'limit'}
  const result={ok:r.status===0,stdout:decode(r.stdout),stderr:decode(r.stderr),files:[]}
  if(!result.ok)return result
  if(!fs.lstatSync('output').isDirectory())throw Error()
  const names=fs.readdirSync('output')
  if(names.length>4)return {error:'output'}
  for(const name of names){
    const path='output/'+name,stat=fs.lstatSync(path)
    if(!stat.isFile()||stat.nlink!==1||stat.size>64000)return {error:'output'}
    result.files.push({name,text:decode(read(path))})
  }
  return result
}
try {process.stdout.write(JSON.stringify(launch()))}catch {process.stdout.write('{"error":"guest"}')}
`

const unavailable =
  '未检测到本机 Docker 服务或对应镜像。自定义代码需要 Docker，也可在本页用内置程序验证数据。'
async function locate(paths: string[], ok: (info: Stats) => boolean) {
  for (const path of paths) {
    try {
      if (ok(await stat(path))) return path
    } catch {}
  }
  throw Error(unavailable)
}
async function localDocker(
  args: string[],
  input: string,
  signal: AbortSignal | undefined,
  ms: number,
) {
  const exe = await locate(
    ['/usr/local/bin/docker', '/opt/homebrew/bin/docker', '/usr/bin/docker'],
    (s) => s.isFile(),
  )
  const socket = await locate(
    ['/var/run/docker.sock', join(homedir(), '.docker/run/docker.sock')],
    (s) => s.isSocket(),
  )
  // Empty config prevents Docker's per-client proxy injection, credential
  // helpers and remote contexts. No user-provided names or bind mounts.
  const config = await mkdtemp(join(tmpdir(), 'consors-runtime-'))
  try {
    return await new Promise<string>((resolve, reject) => {
      if (signal?.aborted) return reject(Error('本次操作已停止。'))
      const proc = spawn(exe, ['--config', config, '--host', 'unix://' + socket, ...args], {
        shell: false,
        stdio: ['pipe', 'pipe', 'ignore'],
        env: { HOME: config, PATH: '/usr/bin:/bin:/usr/local/bin' },
      })
      const chunks: Buffer[] = []
      let size = 0,
        problem: string | undefined
      function stop(reason: string) {
        if (!problem) {
          problem = reason
          proc.kill('SIGKILL')
        }
      }
      const timer = setTimeout(() => stop('等待容器超时，已停止本轮执行。'), ms)
      const cancel = () => stop('本次操作已停止。')
      signal?.addEventListener('abort', cancel, { once: true })
      proc.once('error', () => stop(unavailable))
      proc.stdout.on('data', (part: Buffer) => {
        size += part.length
        if (size <= 260000) chunks.push(part)
        else stop('输出超限，已停止本轮执行。')
      })
      proc.once('close', (code) => {
        clearTimeout(timer)
        signal?.removeEventListener('abort', cancel)
        if (problem || code !== 0) {
          return reject(Error(problem || '容器未完成，请核对镜像、资源限制和本机 Docker。'))
        }
        resolve(Buffer.concat(chunks).toString('utf8').trim())
      })
      proc.stdin.on('error', () => {})
      proc.stdin.end(input)
    })
  } finally {
    await rm(config, { recursive: true, force: true })
  }
}

async function inspect(docker: Docker, image: string, signal?: AbortSignal) {
  try {
    const s = await docker(
      [
        'image',
        'inspect',
        '--format',
        '{{.Id}} {{.Os}} {{if .Config.Volumes}}volumes{{else}}none{{end}}',
        image,
      ],
      '',
      signal,
      4000,
    )
    check(/^sha256:[0-9a-f]{64} linux none$/.test(s))
    return s.slice(0, s.indexOf(' '))
  } catch {
    throw Error(signal?.aborted ? '本次操作已停止。' : unavailable)
  }
}
function decode(s: string) {
  let data: unknown
  try {
    data = JSON.parse(s)
  } catch {
    throw Error('未收到有效输出，请检查程序和运行限额。')
  }
  if (record(data) && data.error === 'limit') throw Error('程序达到运行时限或资源上限。')
  if (record(data) && data.error === 'guest') throw Error('请检查离线依赖、UTF-8 编码和输出文件。')
  check(
    exact(data, ['ok', 'stdout', 'stderr', 'files']) &&
      typeof data.ok === 'boolean' &&
      safeText(data.stdout) &&
      safeText(data.stderr) &&
      files(data.files) &&
      (data.ok || data.files.length === 0) &&
      [data.stdout, data.stderr, ...data.files.map((f) => f.text)].reduce(
          (n, v) => n + Buffer.byteLength(v),
          0,
        ) <= 64000,
    '结果超限或格式不支持。请使用 UTF-8 文本、英文文件名并缩短输出。',
  )
  return { ok: data.ok, stdout: data.stdout, stderr: data.stderr, files: data.files }
}

async function execute(
  docker: Docker,
  job: Job,
  cfg: Configuration,
  imageId: string,
  signal?: AbortSignal,
) {
  const name = 'consors-m44-' + randomBytes(16).toString('hex')
  const python = job.language === 'python'
  const args = [
    'run',
    '--rm',
    '--interactive',
    '--name=' + name,
    '--pull=never',
    '--no-healthcheck',
    '--network=none',
    '--read-only',
    '--ipc=none',
    '--user=65534:65534',
    '--cap-drop=ALL',
    '--security-opt=no-new-privileges=true',
    '--pids-limit=32',
    '--memory=192m',
    '--memory-swap=192m',
    '--cpus=0.5',
    '--ulimit=nofile=64:64',
    '--ulimit=cpu=8:8',
    '--ulimit=fsize=1048576:1048576',
    '--log-driver=none',
    '--tmpfs=/tmp:rw,noexec,nosuid,nodev,size=24m,mode=1777',
    '--workdir=/tmp',
    '--env=HOME=/tmp',
    '--env=LANG=C.UTF-8',
    '--entrypoint=/usr/bin/timeout',
    imageId,
    '-s',
    'KILL',
    '14s',
    ...(python
      ? ['/usr/local/bin/python3', '-I', '-B', '-S', '-c', pythonLauncher]
      : ['/usr/local/bin/node', '--max-old-space-size=56', '-e', nodeLauncher]),
  ]
  try {
    const value = await docker(
      args,
      JSON.stringify({ code: job.code, files: job.files, packages: cfg.packages }),
      signal,
      18000,
    )
    check(!signal?.aborted, '本次操作已停止。')
    return decode(value)
  } catch (error) {
    // Explicit cancellation also removes a container after a dropped client.
    // The in-container watchdog covers interrupted cleanup or host shutdown.
    await docker(['rm', '--force', name], '', undefined, 3000).catch(() => {})
    throw error
  }
}

class RuntimeService {
  readonly #tickets = new Map<string, Ticket>()
  readonly #options: Required<RuntimeOptions>
  #inspecting = 0
  #busy = false

  constructor({ docker = localDocker, clock = Date.now, env = process.env }: RuntimeOptions) {
    this.#options = { docker, clock, env }
  }

  async #identify(image: string, signal?: AbortSignal) {
    check(this.#inspecting < 3, '环境检查过于频繁，请稍后再试。')
    this.#inspecting++
    try {
      return await inspect(this.#options.docker, image, signal)
    } finally {
      this.#inspecting--
    }
  }
  async handle(data: unknown, signal?: AbortSignal) {
    const { env, clock, docker } = this.#options
    check(!signal?.aborted, '本次操作已停止。')
    check(record(data))
    if (data.action === 'status') {
      check(exact(data, ['action', 'language']))
      const cfg = settings(data.language, env)
      const result = {
        image: cfg.image,
        packages: cfg.packages.map(({ name, version }) => ({ name, version })),
      }
      try {
        const imageId = await this.#identify(cfg.image, signal)
        return { ...result, ready: true as const, imageId }
      } catch (error) {
        return {
          ...result,
          ready: false as const,
          reason: error instanceof Error ? error.message : unavailable,
        }
      }
    }
    const preview = data.action === 'preview'
    let old: Ticket | undefined
    if (preview) check(exact(data, ['action', 'job']))
    else {
      check(
        data.action === 'run' &&
          data.confirmed === true &&
          exact(data, ['action', 'job', 'token', 'confirmed']) &&
          typeof data.token === 'string' &&
          /^[0-9a-f]{48}$/.test(data.token),
      )
      old = this.#tickets.get(data.token)
      this.#tickets.delete(data.token)
    }
    for (const [key, entry] of this.#tickets) {
      if (entry.expires <= clock()) this.#tickets.delete(key)
    }
    const job = data.job
    verifyJob(job)
    const cfg = verify(job, env)
    const signature = digest([job, cfg])
    const expired = '预览已失效、已使用或内容发生变化，请重新核对。'
    if (preview) {
      const imageId = await this.#identify(cfg.image, signal)
      check(!signal?.aborted, '本次操作已停止。')
      check(this.#tickets.size < 64, '待核对的程序过多，请稍后再试。')
      const token = randomBytes(24).toString('hex'),
        expires = clock() + 120000
      this.#tickets.set(token, { signature, imageId, expires })
      return {
        token,
        expires,
        image: cfg.image,
        imageId,
        packages: cfg.packages.map(({ name, version }) => ({ name, version })),
      }
    }
    check(old && old.signature === signature && old.expires > clock(), expired)
    check(!this.#busy, '另一个隔离程序正在执行，请稍后重新预览。')
    this.#busy = true
    try {
      const imageId = await this.#identify(cfg.image, signal)
      check(
        old.imageId === imageId && old.expires > clock() && digest([job, cfg]) === signature,
        expired,
      )
      check(!signal?.aborted, '本次操作已停止。')
      const begin = clock()
      const result = await execute(docker, job, cfg, imageId, signal)
      return { ...result, duration: Math.max(0, clock() - begin) }
    } finally {
      this.#busy = false
    }
  }
}

export function createRuntime(options: RuntimeOptions = {}) {
  const service = new RuntimeService(options)
  return service.handle.bind(service)
}
export const handleRuntime = createRuntime()

export async function selfTest(request = handleRuntime, log = console.log) {
  let count = 0
  for (const language of languages) {
    const py = language === 'python'
    const job = {
      language,
      code: py
        ? 'from consors_stats import summary\nimport json\nfrom pathlib import Path\ns = summary(json.loads(Path("input/data.json").read_text()))\nPath("output/total.txt").write_text(str(s["total"]))\nprint(s["median"])'
        : 'const fs=require("node:fs"), {summary}=require("consors-stats"); const s=summary(JSON.parse(fs.readFileSync("input/data.json"))); fs.writeFileSync("output/total.txt",String(s.total)); console.log(s.median)',
      files: [{ name: 'data.json', text: '[180,120,120]' }],
      packages: [py ? 'consors_stats' : 'consors-stats'],
    }
    try {
      const plan = await request({ action: 'preview', job })
      check('token' in plan)
      const { token } = plan
      const result = await request({ action: 'run', job, token, confirmed: true })
      check(
        'ok' in result && result.ok &&
          result.stdout.trim() === '120' &&
          result.files.length === 1 &&
          result.files[0]?.name === 'total.txt' &&
          result.files[0].text === '420',
        '固定样例结果不匹配。',
      )
      count++
      log(language + ' · 离线统计库、中位数 120、文件总计 420，已通过')
    } catch (e) {
      log(language + ' · ' + (e instanceof Error ? e.message : unavailable))
    }
  }
  return count === languages.length
}
const entry = process.argv[1]
if (
  entry &&
  (pathToFileURL(entry).href === import.meta.url ||
    (existsSync(entry) && pathToFileURL(realpathSync(entry)).href === import.meta.url))
) {
  if (process.argv[2] !== '--self-test') process.exitCode = 1
  else {
    try {
      process.loadEnvFile('.env.local')
    } catch (error) {
      if (errorCode(error) !== 'ENOENT') {
        console.error('无法读取本机运行环境。')
        process.exitCode = 1
      }
    }
    if (!process.exitCode && !(await selfTest())) process.exitCode = 1
  }
}
