import { handleTools } from '../../tools/registry.mjs'
import { check } from '../domain/schema.mjs'
export async function previewDestination(item, env) {
  const { connectors } = await handleTools({ action: 'catalog' }, undefined, undefined, env)
  const conn = connectors.find(
    (c) => c.type === 'mcp' && c.id === item.connector && c.key === item.key,
  )
  check(conn, '连接配置已变更，请刷新目录并重新安装。')
  return { origin: conn.origin, label: conn.label, tool: item.tool }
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
  verify()
  const result = await handleTools({ ...data, action: 'run', nonce }, signal, send, env)
  verify()
  return result.text
}
