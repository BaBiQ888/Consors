// Desktop encoder exported by the shared document bundle.
export type DesktopFormat = 'docx' | 'xlsx' | 'txt'
export type DesktopActionInput = { name: string; text: string; goal?: string }
export function prepareDesktopFile(input: DesktopActionInput, format?: DesktopFormat): {
  name: string
  text: string
  goal: string
  format: DesktopFormat
  bytes: Uint8Array
  rows: string[][] | undefined
}
export const launchInput: Required<DesktopActionInput>
export function officeProof(format: 'docx' | 'xlsx'): void
