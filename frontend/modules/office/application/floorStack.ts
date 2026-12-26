// The meeting floor sits between the lobby and the first expansion. Numeric
// levels remain the office identifiers used in saved seats and assignments.
export type Storey = number | 'meeting'

export function floorIndex(current: Storey) {
  return current === 'meeting' ? 1 : current === 1 ? 0 : current
}

export function neighbor(current: Storey, step: number, top: number): Storey | undefined {
  const next = floorIndex(current) + Math.sign(step)
  if (next < 0 || next > Math.max(1, top)) return
  return next === 0 ? 1 : next === 1 ? 'meeting' : next
}

// Keep momentum across the two input surfaces so a trackpad gesture cannot
// jump past the meeting floor when its overlay takes over from the canvas.
export function floorWheel() {
  let time = -Infinity, distance = 0, switched = false
  return (e: WheelEvent, height: number) => {
    if (Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return 0
    if (e.timeStamp - time > 220 || distance * e.deltaY < 0) {
      distance = 0
      switched = false
    }
    time = e.timeStamp
    distance += e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? height : 1)
    if (switched || Math.abs(distance) < 42) return 0
    switched = true
    return -Math.sign(distance)
  }
}

export function verticalSwipe(dx: number, dy: number) {
  return Math.abs(dy) > Math.abs(dx) * 1.25
}
