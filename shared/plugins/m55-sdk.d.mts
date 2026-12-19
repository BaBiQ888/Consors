export const maxPackageBytes: number
export const maxInputLength: number
export type Permission = 'selection.read' | 'result.transfer' | 'result.download'
export type Step =
  | { op: 'keepAny' | 'excludeAny'; words: string[] }
  | { op: 'unique' }
  | { op: 'limit'; count: number }
export type Dependency = { id: string; version: string }
export type Plugin = {
  id: string
  name: string
  version: string
  permissions: Permission[]
  steps: Step[]
  tests: { input: string; expected: string }[]
} & (
  | { api: 1 }
  | { api: 2; dependencies: Dependency[]; cost: { currency: 'USD'; perRunMicros: 0 } }
)
export function blockedPlugins(enabled: readonly Plugin[]): Map<string, string>
export function pluginSelectionIssue(
  grants: readonly { kind: string; item: Plugin | { type: string }; owners: readonly string[] }[],
): string
export function definePlugin(value: unknown): Plugin
export function parsePlugin(source: string): Plugin
export function formatPlugin(plugin: Plugin): string
export type Output = { text: string; lines: number[]; inputCount: number }
export function runPlugin(plugin: Plugin, text: string): Output
