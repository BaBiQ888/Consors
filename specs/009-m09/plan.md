# M9 办公室与员工日常 · 技术设计

## 职责与边界

提供全层及七个区域的近景导览，协调茶歇、汇报、访宠和散步。生活事件不调用模型，工作和会议可随时打断活动。临时动作无需写入公司存档。

## 入口与依赖

[FloorGuide.tsx](../../frontend/modules/office/views/FloorGuide.tsx) 选择区域，[office.ts](../../frontend/modules/office/application/office.ts) 的 `positionCamera` 计算取景。进入布置和切换公司时复位到当前渲染器的默认视角。M1 提供工位与员工，M3 标记会议占用，M10 提供隔断与路线，M11 可指定主管到场汇报。

## 数据与接口

[rooms.ts](../../shared/domain/office/rooms.ts) 分别定义取景范围、固定障碍及活动站位。[life.ts](../../frontend/modules/office/application/life.ts) 用 `Trip` 记录本次参与者和结束时间。员工持有路径，宠物通过 `companion` 各自维护散步、返回垫子和互动状态。

## 关键流程与设计取舍

`startVisit` 先找齐空闲人选并算出全部路径，再一起出发。`finished` 等最后一人到达才开始计时，任一人接单即结束整次茶歇。茶歇只改变场景活动，不生成对白。`speech` 只统计汇报者本人负责且包含 `work` 的任务。移动按实际步长经过拐角，减少低帧率下的跳动。

## 正式三维办公室 · A22、A23、A24

[场景入口](../../frontend/app/hooks/useScene.ts)将公司的实时快照交给[办公室](../../frontend/modules/office/application/office.ts)。WebGL 2 可用时默认使用 Blender 模型，缺少支持时使用软件渲染。员工数量和编辑状态不再决定渲染器。相机、姓名牌、拾取与拖动共用场景坐标。主办公区是默认视角，按需显示东翼及扩建区。

- [Blender 源场景](../../docs/assets/little-sun.blend)为项目原创，无外部贴图或第三方模型。仅改模型时需要 Blender 4.5 LTS。在仓库根目录执行 `blender --background --factory-startup --disable-autoexec --python-exit-code 1 --python scripts/export-showroom.py`，再执行 `npm run build:frontend`。
- [导出脚本](../../scripts/export-showroom.py)按父对象和支点拆分家具，在组件内部采样遮蔽，避免搬走桌子后地板残留旧阴影。压缩后的[内嵌数据](../../frontend/modules/office/application/showroom/asset.ts)由[解码器](../../frontend/modules/office/application/showroom/geometry.ts)离线读取。几何、材质由场景共享和释放，沿用 Three.js 与 fflate。
- [室内组件](../../frontend/modules/office/application/showroom/world.ts)依布局拼装地板、公共设施、家具与宠物。静态设施和可移动工位分离，台灯位置随布局更新。复用[建造层](../../frontend/modules/office/application/layoutArt.ts)的房间、隔断与门洞。扩建时补铺南区地板。
- [路线](../../frontend/modules/office/application/showroom/routes.ts)沿用公司布局的寻路网格，以会议室门口衔接内部座位。[动作协调](../../frontend/modules/office/application/showroom/motion.ts)按员工编号绑定真实座位，依据任务占用、预留与会议成员决定返岗、参会和打字。换布局时作废旧路线。[姿态](../../frontend/modules/office/application/showroom/actor.ts)按路程驱动步态，平滑过渡到坐姿后交替按键。
- 手动演示仅改变画面，不创建业务事件。系统减少动态效果时关闭随机外出和日常打字。详见[动作与布局测试](../../tests/showroom.test.mjs)和[实机记录](../../docs/acceptance/showroom.md)。

## 异常与验证

人数不足或第二个站位被挡时保留原活动。[rooms.test.mjs](../../tests/rooms.test.mjs) 检查往返路线、等待、中断和宠物回应。[interface.test.mjs](../../tests/interface.test.mjs) 验证相机投影和布置复位，显卡渲染效果仍需实机核对。

## 跨层回归

- [前端外壳](../../docs/architecture/frontend-shell.md) · [shell-layers.test.mjs](../../tests/shell-layers.test.mjs)
