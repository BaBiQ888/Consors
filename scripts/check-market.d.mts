export function checkMarket(options?: { signal?: AbortSignal; log?: (line: string) => void }): Promise<{
  checks: string[]
  text: string
  attempts: number
  units: number
  estimateCents: number
}>
