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
