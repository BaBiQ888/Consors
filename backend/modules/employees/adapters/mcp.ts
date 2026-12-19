import type { McpItem } from '../domain/types.ts'
import type { Transport } from '../model-ports.ts'
import type { Environment } from '../../tools/input.ts'
import { handleTools, mcpApproval, releasePreparation } from '../../tools/registry.ts'

export function mcpBinding(item: McpItem, env?: Environment) {
  return mcpApproval(item, env).binding
}

export async function previewDestination(item: McpItem, env?: Environment) {
  const { origin, label } = mcpApproval(item, env)
  return { origin, label, tool: item.tool }
}

interface McpExecution {
  item: McpItem
  company: string
  owner: string
  args: Record<string, unknown>
  signal?: AbortSignal
  transport: Transport
  env?: Environment
  verify(): void
}

export async function runMcp({ item, company, owner, args, signal, transport, env, verify }: McpExecution) {
  verify()
  const data = {
    company,
    owner,
    id: item.connector,
    key: item.key,
    tool: item.tool,
    schema: item.schema,
    input: args,
  }
  // Recheck at every RPC boundary, in particular after a possibly slow tools/list.
  const send: Transport = (url, opts) => {
    verify()
    return transport(url, opts)
  }
  const { nonce } = await handleTools({ ...data, action: 'prepare' }, signal, send, env)
  try {
    verify()
    const result = await handleTools({ ...data, action: 'run', nonce }, signal, send, env)
    verify()
    return result.text
  } finally {
    // Revocation or a changed connection may prevent run from consuming it.
    releasePreparation(nonce)
  }
}
