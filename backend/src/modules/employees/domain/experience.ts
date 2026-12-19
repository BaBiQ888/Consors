import { check } from './schema.ts'

import { isExperienceText } from '../../../../../shared/contracts/experience.ts'
export { isExperienceText }

export function validateExperienceText(text: unknown) {
  check(
    isExperienceText(text),
    '请提供单行工作方法，限 240 个 UTF-16 单元，去除首尾空白和控制字符。',
  )
  return text
}
