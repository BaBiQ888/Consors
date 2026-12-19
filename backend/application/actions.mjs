import { openWorkAction } from './open-work.mjs'
import { runtimeCommands } from '../modules/runtime/commands.mjs'
import { directGenerator } from './generation.mjs'

// Assemble only operations the process actually owns. A cloud-only instance
// never loads the local plug-ins even when passed a duty object by mistake.
export function createActions({ settings, transport, duty, cloud, harness, verifyMarket }) {
  const handlers = {}
  if (cloud) {
    handlers.cloud = (data) => cloud.request(data)
    if (typeof cloud.worker === 'function') handlers.worker = (data) => cloud.worker(data)
    if (typeof cloud.webhook === 'function')
      handlers.webhook = async ({ raw, signature }) => {
        await cloud.webhook(raw, signature)
        return { ok: true }
      }
  }
  if (settings.cloudOnly) return { handlers }
  if (!duty) {
    const direct = directGenerator(settings, transport)
    handlers.generate = direct.run
    return { handlers, generating: direct.isBusy }
  }
  if (settings.openWork && typeof harness?.openWork === 'function')
    handlers.openWork = openWorkAction(settings.openWork, harness)
  Object.assign(handlers, runtimeCommands(duty, harness, settings.runtimeEntries), {
    tools: async (data, signal) =>
      (await import('../modules/tools/registry.mjs')).handleTools(data, signal, transport),
    browser: async (data, signal) => (await import('../modules/tools/research.mjs')).handleBrowser(data, signal),
    apps: async (data, signal) => (await import('../modules/tools/delivery.mjs')).handleApps(data, signal, transport),
    embeddings: async (data, signal) =>
      (await import('../modules/tools/embeddings.mjs')).handleEmbeddings(data, signal, transport),
    runtime: async (data, signal) => (await import('../modules/tools/runtime.mjs')).handleRuntime(data, signal),
    recipe: async (data, signal) => (await import('../modules/tools/recipes.mjs')).handleRecipe(data, signal),
    desktop: async (data, signal) => (await import('../modules/tools/desktop.mjs')).handleDesktop(data, signal),
    market: verifyMarket,
    dynamic: async (data, signal) =>
      data?.action === 'window'
        ? (await import('../modules/tools/window.mjs')).handleWindow(data, signal)
        : (await import('../modules/tools/browser.mjs')).handleDynamic(data, signal),
    workspace: async (data, signal) => (await import('../modules/tools/workspace.mjs')).handleWorkspace(data, signal),
  })
  return { handlers }
}
