// Narrow declaration of the 0.80.3 runtime surface used by the local adapter.
import type { AssistantMessageEventStream } from './event-stream.js'
export type Message = {
  role: string
  content: { type: string; text?: string }[]
  isError?: boolean
  stopReason?: string
  errorMessage?: string
}
export class Agent {
  constructor(opts: {
    initialState: {
      model: object
      systemPrompt: string
      tools: Array<{
        name: string
        label: string
        description: string
        parameters: object
        execute: (id: string, args: Record<string, unknown>) => Promise<object>
      }>
    }
    streamFn: (
      model: object,
      ctx: { messages: Message[] },
      options: { signal: AbortSignal },
    ) => Promise<AssistantMessageEventStream>
  })
  subscribe(
    listener: (event: { type: string; toolName?: string; isError?: boolean }) => void,
  ): () => void
  prompt(text: string): Promise<void>
  abort(): void
  get state(): { messages: Message[]; errorMessage?: string }
}
