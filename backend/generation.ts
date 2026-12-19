import { routeFor } from './providers/model-routes.ts'
import { ChatCompletionsProvider, complete } from './providers/chat-completions.ts'
import { DirectGenerationService } from './application/model-provider.ts'
import { prepare, validateDirect, type GenerationRequest } from './application/generation-policy.ts'

type Settings = Parameters<typeof routeFor>[0]

export async function generate(settings: Settings, data: GenerationRequest, signal: AbortSignal, transport = fetch) {
  const { alias, request } = prepare(settings, data)
  return complete(routeFor(settings, alias), request, signal, transport)
}

export function directGenerator(settings: Settings, transport: typeof fetch) {
  return new DirectGenerationService((data) => {
    validateDirect(data)
    const { alias, request } = prepare(settings, data)
    return { route: routeFor(settings, alias), request }
  }, new ChatCompletionsProvider(transport))
}
