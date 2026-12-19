import { createHash } from 'node:crypto'
import type { View } from '../../../generated/workspace.mjs'

export class WorkspaceError extends Error {}

export interface WorkspaceRepository {
  // The shared domain validates command fields against the current page inside the transaction.
  access(scope: string, command: Record<string, unknown>, signal?: AbortSignal): View
}

export class WorkspaceService {
  readonly #store: WorkspaceRepository

  constructor(store: WorkspaceRepository) {
    this.#store = store
  }

  access(
    client: string,
    company: string,
    command: Record<string, unknown>,
    signal?: AbortSignal,
  ): View {
    signal?.throwIfAborted()
    const scope = createHash('sha256')
      .update(client + '\n' + company)
      .digest('hex')
    try {
      return this.#store.access(scope, command, signal)
    } catch (error) {
      signal?.throwIfAborted()
      throw error instanceof WorkspaceError
        ? error
        : Error('工作区存储不可用，请检查本机目录、文件权限和剩余空间。')
    }
  }
}
