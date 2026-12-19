import { handleTools, mcpApproval, releasePreparation } from '../../tools/registry.mjs'

export function mcpBinding(item, env) {
  return mcpApproval(item, env).binding
}

export async function previewDestination(item, env) {
  const { origin, label } = mcpApproval(item, env)
  return { origin, label, tool: item.tool }
}

export async function runMcp({ item, company, owner, args, signal, transport, env, verify }) {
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
  const send = (url, opts) => {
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
