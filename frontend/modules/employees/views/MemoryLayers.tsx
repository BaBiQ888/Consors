import type { MemoryLayer } from '../../../../shared/contracts/memory'

export const memoryLabels: Record<MemoryLayer, string> = {
  personal: '个人摘要',
  preference: '用户偏好',
  organization: '组织知识',
}

export function MemoryLayers() {
  return Object.entries(memoryLabels).map(([key, name]) => (
    <option key={key} value={key}>{name}</option>
  ))
}
