// Trusted platform adapters only. External plugins register descriptions and
// data via M69. They never receive this state or an executable callback.
export function toolDirectory(providers) {
  function resolve(state, task) {
    const entries = new Map()
    for (const provider of providers) {
      for (const tool of provider.list(state, task)) {
        if (entries.has(tool.name)) throw Error('工具名称冲突，请核对工具目录。')
        entries.set(tool.name, { provider, tool })
      }
    }
    return entries
  }
  return {
    list: (state, task) => Array.from(resolve(state, task).values(), (entry) => entry.tool),
    execute(state, task, call, options) {
      const entry = resolve(state, task).get(call.name)
      if (!entry?.provider.execute || entry.tool.kind === 'team') throw Error('工具已不可用。')
      return entry.provider.execute(state, task, call, options)
    },
  }
}
