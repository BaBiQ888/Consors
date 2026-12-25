import type { Point } from './model'

// Camera framing uses world metres. The original 14 × 11 layout remains editable.
export const rooms = {
  all: { name: '全层总览', x: 3, z: 0, width: 20.4, depth: 11.4 },
  desks: { name: '工位区', x: 1.35, z: 0.54, width: 11.85, depth: 7.55 },
  meeting: { name: '会议室', x: -4.13, z: -3.66, width: 6.2, depth: 4.2 },
  tea: { name: '茶水间', x: 2, z: -3.55, width: 7.5, depth: 4.2 },
  ceo: { name: 'CEO 办公室', x: 10, z: -2.88, width: 6.6, depth: 5.4 },
  wash: { name: '卫生间', x: 10.92, z: 2.46, width: 5.3, depth: 5.8 },
  lounge: { name: '阅读角', x: -5.05, z: 2, width: 4.6, depth: 7.6 },
  pets: { name: '宠物角', x: 4.57, z: 3, width: 5.3, depth: 4.5 },
}
export type Room = keyof typeof rooms

// Authored east-wing geometry. floor.ts relocates the passage with the outer
// edge and transforms the fixtures independently of the original wing.
export const barriers = {
  archiveWall: { x: 7, z: -2.7, w: 0.18, d: 5.6 },
  screen: { x: 7, z: 4, w: 0.18, d: 3 },
  divider: { x: 10.98, z: -0.25, w: 4.04, d: 0.2 },
  executive: { x: 10.35, z: -3.42, w: 3.23, d: 2.61 },
  cabinet: { x: 10.05, z: -5.04, w: 5.82, d: 0.86 },
  plant: { x: 7.87, z: -3.94, w: 1.08, d: 1.09 },
  vanity: { x: 10, z: 0.38, w: 2.04, d: 1.06 },
  cubicle: { x: 12.07, z: 1.41, w: 1.8, d: 3.03 },
  washScreen: { x: 9.04, z: 4.16, w: 0.18, d: 2.68 },
  fern: { x: 12.33, z: 4.76, w: 1.12, d: 1.05 },
}

export const visits = {
  coffee: {
    room: 'tea',
    text: '冲咖啡',
    action: '冲杯咖啡',
    spots: [{ x: 1.2, z: -3.6, face: Math.PI }],
  },
  chat: {
    room: 'tea',
    text: '聊近况',
    action: '两人茶歇',
    spots: [
      { x: 0.8, z: -3.2, face: 1.21 },
      { x: 2.4, z: -3.2, face: -1.13 },
    ],
  },
  brief: {
    room: 'ceo',
    text: '当面汇报',
    action: '请员工汇报',
    spots: [{ x: 8, z: -2.4, face: 1.65 }],
  },
  wash: {
    room: 'wash',
    text: '洗手中',
    action: '去洗手',
    spots: [{ x: 10, z: 1.6, face: Math.PI }],
  },
  read: {
    room: 'lounge',
    text: '休息中',
    action: '去休息',
    spots: [{ x: -4.4, z: 0.4, face: -1.45 }],
  },
  dog: { room: 'pets', text: '陪狗狗', action: '陪豆包玩', spots: [{ x: 4.4, z: 2, face: 0 }] },
  cat: {
    room: 'lounge',
    text: '看小猫',
    action: '陪橘子玩',
    spots: [{ x: -3.2, z: 4, face: -1.4 }],
  },
  files: {
    room: 'desks',
    text: '查资料',
    action: '去查资料',
    spots: [{ x: 4.8, z: -1.6, face: 1.55 }],
  },
} satisfies Record<
  string,
  { room: Room; text: string; action: string; spots: (Point & { face: number })[] }
>
export type Visit = keyof typeof visits
export const activities = Object.keys(visits) as Visit[]
