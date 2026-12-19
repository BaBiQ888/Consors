// Untrusted commands and transport responses remain unknown until validated.
export function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function exact(value: unknown, fields: readonly string[]): value is Record<string, unknown> {
  return record(value) && Object.keys(value).length === fields.length &&
    fields.every((key) => Object.hasOwn(value, key))
}

export function list(value: unknown): value is unknown[] {
  return Array.isArray(value)
}

export function integer(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value)
}

export function errorCode(error: unknown) {
  return record(error) && typeof error.code === 'string' ? error.code : undefined
}

export type Environment = Record<string, string | undefined>
export type Transport = (address: string, request: RequestInit) => Promise<Response>
