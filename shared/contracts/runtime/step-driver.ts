// Trusted, in-process compatibility driver. It cannot choose a tool or
// complete a job by supplying a replacement observation or final result.
type Meter = { input: number | null; output: number | null }
export type StepCall = { id: string; name: string; args: Record<string, unknown> }
export type DriverStep =
  | ({ kind: 'call'; usage: Meter } & StepCall)
  | { kind: 'finish'; body: string; usage: Meter }
export type StepDriver = {
  version: 1
  run(input: {
    name: string
    prompt: string
    signal: AbortSignal
    tools: readonly { name: string; description: string; parameters: object }[]
    next(): Promise<DriverStep>
    invoke(call: StepCall): string
  }): Promise<void>
}
