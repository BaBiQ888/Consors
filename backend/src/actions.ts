import { record } from '../../shared/contracts/agent-runtime.ts'
import type { Actions, GatewayDependencies } from './application/gateway-ports.ts'
import { bindActions } from './application/command-handlers.ts'
import { directGenerator } from './generation.ts'

// Lazy adapters keep local tool dependencies out of the hosted station.
function localTools(transport: typeof fetch): Actions {
  return {
    tools: async (data, signal) =>
      (await import('./modules/tools/registry.ts')).handleTools(data, signal, transport),
    browser: async (data, signal) => (await import('./modules/tools/research.ts')).handleBrowser(data, signal),
    apps: async (data, signal) => (await import('./modules/tools/delivery.ts')).handleApps(data, signal, transport),
    speech: async (data, signal) =>
      (await import('./modules/speech/controller.ts')).speech(data, signal),
    embeddings: async (data, signal) =>
      (await import('./modules/tools/embeddings.ts')).handleEmbeddings(data, signal, transport),
    runtime: async (data, signal) => (await import('./modules/tools/runtime.ts')).handleRuntime(data, signal),
    recipe: async (data, signal) => (await import('./modules/tools/recipes.ts')).handleRecipe(data, signal),
    desktop: async (data, signal) => (await import('./modules/tools/desktop.ts')).handleDesktop(data, signal),
    dynamic: async (data, signal) =>
      record(data) && data.action === 'window'
        ? (await import('./modules/tools/window.ts')).handleWindow(data, signal)
        : (await import('./modules/tools/browser.ts')).handleDynamic(data, signal),
    workspace: async (data, signal) => (await import('./modules/tools/workspace.ts')).handleWorkspace(data, signal),
  }
}

export function createActions(options: GatewayDependencies) {
  return bindActions(options, { directGenerator, localTools })
}
