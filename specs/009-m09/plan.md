# M9 办公室与员工日常 · 技术设计

## 职责与边界

提供全层及七个区域的近景导览，协调茶歇、汇报、访宠和散步。生活事件不调用模型，工作和会议可随时打断活动。临时动作无需写入公司存档。

## 入口与依赖

[FloorGuide.tsx](../../frontend/modules/office/views/FloorGuide.tsx) 选择区域，[office.ts](../../frontend/modules/office/application/office.ts) 的 `positionCamera` 计算取景。布置和切换公司时回到全层。M1 提供工位与员工，M3 标记会议占用，M10 提供隔断与路线，M11 可指定主管到场汇报。

## 数据与接口

[rooms.ts](../../shared/domain/office/rooms.ts) 分别定义取景范围、固定障碍及活动站位。[life.ts](../../frontend/modules/office/application/life.ts) 用 `Trip` 记录本次参与者和结束时间。员工持有路径，宠物通过 `companion` 各自维护散步、返回垫子和互动状态。

## 关键流程与设计取舍

`startVisit` 先找齐空闲人选并算出全部路径，再一起出发。`finished` 等最后一人到达才开始计时，任一人接单即结束整次茶歇。茶歇只改变场景活动，不生成对白。`speech` 只统计汇报者本人负责且包含 `work` 的任务。移动按实际步长经过拐角，减少低帧率下的跳动。

## 小满样板间 · A22、A23

[场景入口](../../frontend/app/hooks/useScene.ts)在同一工作区切换渲染器，继续使用员工编号、现有操作回调和任务状态。重建画布时销毁前一场景。固定房间最多展示六人，超员、设备缺少 WebGL 2 或进入布置时使用原有场景。选择与动作不写入存档，无需数据迁移。

- [Blender 源场景](../../docs/assets/little-sun.blend)为本项目原创，家具、角色、植物和窗景都来自场景内的几何体，无外部贴图、字体或第三方模型。用 Blender 4.5 LTS 在仓库根目录执行 `blender --background --factory-startup --disable-autoexec --python-exit-code 1 --python scripts/export-showroom.py`，再执行 `npm run build:frontend`。只有改模型时才需要 Blender。
- [导出脚本](../../scripts/export-showroom.py)转换坐标和法线、采样顶点遮蔽、合并重复几何并压缩为[内嵌数据](../../frontend/modules/office/application/showroom/asset.ts)。[几何解码](../../frontend/modules/office/application/showroom/geometry.ts)在进入时解压，按材质合批，复用人物、椅子和肢体资源。运行时使用项目已有的 Three.js 与 fflate，支持离线单文件。
- [渲染与交互](../../frontend/modules/office/application/showroom/world.ts)复用昼夜、相机、员工拾取和姓名牌接口。隐藏页面暂停动作，退出释放几何、阴影、材质、渲染器、观察器与帧回调。宠物固定在原模型位置，保留点击回应。
- [路线](../../frontend/modules/office/application/showroom/routes.ts)为固定陈设标出过道、门口和站位，注入共用的 `startVisit`。中途返回先沿当前通道到达端点。[动作协调](../../frontend/modules/office/application/showroom/motion.ts)复用 `occupiedBy`、`reserved` 与会议成员，判定是否打断外出、安排会议座位或开始工作。[姿态](../../frontend/modules/office/application/showroom/actor.ts)按路程驱动步态，用膝关节解算与平滑插值过渡到坐姿，落座后才交替按键。
- 动作演示需手动触发，临时记录仅含演员、停留和打字时长。它不建单、不发言、不改变真实任务或开销。系统减少动态效果时停用自动外出和日常打字，保留用户主动演示。详见[样板间测试](../../tests/showroom.test.mjs)与[实机记录](../../docs/acceptance/showroom.md)。

## 异常与验证

人数不足或第二个站位被挡时保留原活动。[rooms.test.mjs](../../tests/rooms.test.mjs) 检查往返路线、等待、中断和宠物回应。[interface.test.mjs](../../tests/interface.test.mjs) 验证相机投影和布置复位，显卡渲染效果仍需实机核对。

## 跨层回归

- [前端外壳](../../docs/architecture/frontend-shell.md) · [shell-layers.test.mjs](../../tests/shell-layers.test.mjs)
