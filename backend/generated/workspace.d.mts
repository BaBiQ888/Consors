// The shared bundle validates each command and each hydrated page before returning a view.
export const quota: { spaces: number; files: number; versions: number; bytes: number }
export type Version = { version: number; time: number; action: string }
export type Item = { name: string; text: string; kind: 'input' | 'output'; run: string }
export type Script = {
  language: 'python' | 'javascript'
  code: string
  inputs: string[]
  packages: { name: string; version: string }[]
}
export type Page = Version & { files: Item[]; program: Script | null }
export type Book = { id: string; name: string; pages: Page[] }
export type Archive = { schema: 1; books: Book[] }
export type Directory = { schema: 1; books: { id: string; name: string; pages: Version[] }[] }
export type View = {
  page: Page
  id: string
  head: number
  versions: Version[]
  spaces: { id: string; name: string }[]
}
export function parseArchive(raw: string | null): Archive
export function apply(all: Archive, cmd: Record<string, unknown>, now?: number): View
export function applyDirectory(
  all: Directory,
  cmd: Record<string, unknown>,
  read: (id: string, version: Version) => Version & { files: Item[]; program: unknown },
  now?: number,
): View
export const sampleNote: string
export const sampleGoal: string
export const summaryName: 'report.md'
export function summarize(text: string, index?: number): string
export function blank(): Archive
export function matchVersions(script: Script, available: Script['packages']): void
export function task(page: Page, script: Script): {
  language: Script['language']
  code: string
  files: Pick<Item, 'name' | 'text'>[]
  packages: string[]
}
