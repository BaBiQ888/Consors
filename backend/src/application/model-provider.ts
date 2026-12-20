import type { Protocol } from '../../../shared/contracts/model-protocols.ts'

// The application owns this port. A provider maps it to its wire format and
// returns a single response. No provider decides access, budget or retries.
export interface ModelTarget {
  protocol?: Protocol
  endpoint: string
  key?: string
  model: string
}
export interface ModelInput {
  system: string
  input: string
  tools: readonly { name: string; parameters?: unknown; description?: string }[]
  invalidTool?: string
}
export interface Usage {
  input: number | null
  output: number | null
}
export interface ModelProvider {
  complete(target: ModelTarget, input: ModelInput, signal: AbortSignal): Promise<{ body: string; usage: Usage }>
}

// A transport diagnosis never determines whether a request was billed. Only
// these fixed phrases may be included in an employee record or a public error.
export function connectionHint(issue: unknown) {
  switch (issue) {
    case 'refused': return '模型服务或代理拒绝连接。请检查后端代理是否仍在运行，以及模型地址和端口。'
    case 'dns': return '无法解析模型服务或代理的域名，请检查后端网络和地址。'
    case 'certificate': return '模型连接的证书校验失败，请检查服务地址、系统时间和证书信任设置。'
    case 'timeout': return '连接模型服务或代理超时，请检查后端网络。'
    default: return undefined
  }
}

// Only this error carries a reviewed public message. Unexpected adapter
// exceptions can contain credentials, URLs or partial untrusted output.
export class ProviderError extends Error {
  constructor(message: string | undefined, readonly usage?: Usage, readonly uncertain = false) {
    super(message)
  }
}

export class GenerationError extends Error {
  constructor(readonly kind: 'busy' | 'input' | 'provider', message: string) {
    super(message)
  }
}

type Prepare = (data: unknown) => { route: ModelTarget; request: ModelInput }

// The legacy direct endpoint permits one paid call at a time. Background work
// is owned by the duty ledger and never occupies this slot.
export class DirectGenerationService {
  #busy = false
  readonly #prepare: Prepare
  readonly #provider: ModelProvider

  constructor(prepare: Prepare, provider: ModelProvider) {
    this.#prepare = prepare
    this.#provider = provider
  }

  readonly isBusy = () => this.#busy

  readonly run = async (data: unknown, signal: AbortSignal) => {
    if (this.#busy) throw new GenerationError('busy', '请等待上一项模型任务完成')
    let prepared: ReturnType<Prepare>
    try {
      prepared = this.#prepare(data)
    } catch (error) {
      throw new GenerationError('input', error instanceof Error ? error.message : '请检查任务资料')
    }
    this.#busy = true
    try {
      return await this.#provider.complete(prepared.route, prepared.request, signal)
    } catch (error) {
      throw new GenerationError('provider', error instanceof ProviderError ? error.message : '模型服务请求失败')
    } finally {
      this.#busy = false
    }
  }
}
