export const initial: string
export const head: string
export const markup: string
export function table(text: unknown): string[][]
export function install(
  root: object,
  session: {member?: string; sheet?: string},
  defaultSheet: string,
  receive?: (blob: Blob) => void,
): (file: {text(): Promise<string>}) => Promise<void>
