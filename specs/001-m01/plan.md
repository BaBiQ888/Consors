# M1 可操作办公室 · 技术设计

## 职责与边界

维护公司、组织关系、工位和工作记录。新工作区预置小满工作室，另建公司时可选择四人团队或空白公司。走动和宠物反馈只改变场景表现，不产生模型费用。

## 入口与依赖

[useShell.ts](../../frontend/app/hooks/useShell.ts) 将招聘、换座、任务面板和 [office.ts](../../frontend/modules/office/application/office.ts) 的场景点选接到同一家公司。M9 处理空闲活动，M10 校验家具位置，M2 的实际交付走独立队列。

## 长按换座

[员工手势](../../frontend/app/hooks/useOfficeInteraction.ts)在指针按下后等待 380 毫秒。先移出 6 像素时保留原有协作拖放，先长按时进入选座。释放前重新校验空座。取消、失焦、丢失捕获、切层和卸载均清除计时和标记，抑制随后的点击。名牌按 M 提供键盘入口。[回归用例](../../tests/office-seats.test.mjs)核对两种坐席操作与取消路径。

## 数据与接口

[办公室](../../frontend/modules/office/application/office.ts)进入时按 WebGL 2 能力选择画面。切换布置、扩建或招聘时沿用当前画布和公司数据。默认全层总览，东侧总经理工位与员工工位同时可见。家具和公共设施共用拖动与键盘操作，公共设施用稳定标识区分于可招聘的工位。无 WebGL 2 的布局编辑与存档兼容见[回归用例](../../tests/showroom.test.mjs)。

总经理是公司助手在场景中的管理角色。人物和桌面拾取携带当前公司编号，名牌是独立按钮，[场景控制](../../frontend/app/hooks/useScene.ts)和[场景视图](../../frontend/app/views/OfficeStage.tsx)从人物或名牌打开聊天，从桌面进入管理。[导航](../../frontend/app/hooks/useNavigation.ts)单独维护总经理小窗和员工选择。选中员工的聊天、派工、协作、资料、进度、档案和历史由[头顶小窗](../../frontend/app/views/HeadPanels.tsx)承接。编辑与招聘复用[员工表单](../../frontend/app/views/OfficeForm.tsx)和提交校验。编辑在小窗内完成，按员工编号隔离，成功后返回本人档案。招聘仍使用管理弹窗。打开小窗时退出布置，切换公司时清除，原有管理弹窗和工作台打开期间暂时隐藏。管理身份独立于名册，不进入拖动协作、员工交付、候选成员和会议名单。见[复验](../../docs/acceptance/office-manager.md)。

[model.ts](../../shared/domain/office/model.ts) 用 `Save.active` 选择公司。`makeCompany` 分配独立标识，`Staff.seat` 引用工位，`Task.owner` 引用员工。`canManage` 向上检查汇报链。浏览器通过 [storage.ts](../../frontend/modules/platform/application/storage.ts) 的 `WorkspaceStore.persist` 保存整个工作区。

实现分层见[OfficeShell.tsx](../../frontend/app/OfficeShell.tsx)、[identity.ts](../../shared/domain/office/identity.ts)、[tasks.ts](../../shared/domain/office/tasks.ts)。

## 员工形象 · A01、A02

[外观参数](../../shared/domain/office/appearance.ts)作为 Staff.appearance 可选字段保留在员工档案。look 继续保存六个预设编号，旧档无需迁移。validProfile 在招聘、读取工作区和恢复公司时检查在职及离职员工的选项、整数范围和六位颜色值。外观不保存图像、模型路径或动作状态。

[表单命令](../../frontend/app/application/formCommands.ts)在原公司的事务内校验员工与项目占用。档案快捷入口只更新外观和事件，招聘与编辑表单使用本地草稿，应用后随表单写入。选择预设显式清除自定义值。未传外观的同预设编辑保留原值。预览与撤销栈随弹窗释放。员工列表、项目成员和档案头像按员工编号读取同一份参数。[操作与回退验证](../../docs/acceptance/office-appearance.md)

[精调参数](../../shared/domain/office/face.ts)在 appearance 下新增可选 sculpt。面向镜头时的左右各有独立字段，鼻、嘴各一组。每组只接受七个有界整数，省略值为零。联动修改按指定轴写入两侧，局部重置只移除所选范围。清空所有调整后移除 sculpt。保存命令复制嵌套草稿，读取与导入走同一档案校验。旧档无需迁移。[操作面板](../../frontend/modules/office/views/FaceControls.tsx)把连续拖动合并成一次撤销，原貌比较、取景、部位和临时穿戴只在本次编辑生效。[存档与回退](../../docs/acceptance/office-face.md)

[照片生成](../../frontend/modules/office/views/PhotoPanel.tsx)在招聘、档案和换装入口复用编辑器，选图只生成局部草稿。对比对象是进入照片页时的形象。更换、取消和超时均使旧请求失效。采用并精调仅写一条撤销历史，直接保存沿用原员工命令和权限检查。表单仍由用户最后提交。确认前用 validAppearance 验证，存档格式沿用上一阶段，不包含照片、网格、文件名和推理状态。见[照片验收](../../docs/acceptance/office-photo.md)。

[多角度草稿](../../frontend/modules/office/views/usePhotoFit.ts)按朝向留一张参考。单批顺序处理不超过五张，逐张捕获错误，批末一次发布有效项，超时、更换批次和退出时丢弃在途结果。无正脸、处理中和对比期间禁止采用或保存。将可选 [contour](../../shared/domain/office/contour.ts) 随外观交给既有员工命令。七项整数限于 −100 至 100，细致五官为布尔值，拒绝额外字段。旧档省略 contour，所有值归零且不开细节时移除此项。见[兼容和回退](../../docs/acceptance/office-angles.md#兼容与回退)。

### 写实形象的本机存储

[外观契约](../../shared/domain/office/appearance.ts)允许可选的 32 位小写十六进制随机引用。员工形象仅在本机工作区携带引用。[公司备份](../../shared/domain/office/snapshot.ts)在导出和恢复时去掉引用，包含离职员工。存档版本、参数和既有员工权限不变。旧浏览器或文件迁移后，找不到资源时仍能显示参数形象。

[本机资源](../../frontend/modules/office/application/photo/surfaceStore.ts)以随机引用作 IndexedDB 库 consors-portraits 第 1 版中 surfaces 的唯一主键，无二级索引，按键单条读写。每份固定纹理和顶点约 748 KiB，配额由浏览器管理。编辑器以引用复用资源，撤销历史最多 64 步，删除历史时释放无引用的草稿。招聘与档案表单在最后提交前只保留内存草稿。先完成本机资源事务，再同步提交员工命令，若命令拒绝则回收新键，成功替换或切回参数形象后回收旧键。配额不足时保留草稿并提示。两种存储无法跨库原子提交，异常关页可能留下孤立记录。见[验收与清理](../../docs/acceptance/office-portrait.md)。

### 体型与表情 · A01、A02

外观可选字段 `bodyStyle` 只接受 `classic` 和 `natural`。没有字段时按是否有照片形象选默认值，读取时不改写存档。比例选择参加撤销、重做和保存。语音、台词和预览状态只在当前面板使用。眼唇边缘随写实曲面留在本机，旧曲面缺少边缘时从锚点估算。见[验收与兼容](../../docs/acceptance/office-performance.md)。

### 员工声音 · A01、A02

可选的 `appearance.voice` 为 0 到 7 的整数。未选时按员工模板取默认音色。与其他形象设置一起撤销、还原、保存及随公司导出。不持久化播放开关、预演台词、音频或音素时间轴。由[形象面板](../../frontend/modules/office/views/ActingPanel.tsx)启动试听，切换或停止时取消请求并释放声源。见[验证记录](../../docs/acceptance/office-speech.md)。

## 关键流程与设计取舍

三维场景每次更新时集中读取可见员工姓名牌的实际宽高，从下往上按投影位置排布。相邻时先小幅横移并让箭头指向员工，再尝试上下错开。只移动屏幕按钮，沿用原员工编号、人物命中和会议隐藏规则。空间不足时无法保证所有标签都能分开。

场景视图用同一个展开员工编号标记姓名牌的 `aria-expanded` 并控制头顶菜单。收起、展开或换人时清除旧菜单和待触发的悬停，人物与姓名牌共用这一规则。

`addTask` 检查员工占用。实际工作由交付队列写入 `work`，项目面板与工位共享状态。旧存档中缺少 `work` 的任务只读，不占用员工，不参与计时、暂停、返工、验收或发言。保留旧存档字段和兼容入口，`advance` 不再生成进度或回执。

可选的 `appearance.voiceprint` 只允许 32 位小写十六进制随机引用。[本机资源提交](../../frontend/modules/office/application/voiceStore.ts)在员工变更前暂存特征，失败则清掉新键，成功后移除已替换的旧键。新建员工的草稿随表单提交。公司导出和恢复均剥离在职与历史档案中的本机引用，避免从导入文件调用另一人的音色。见[本机复验](../../docs/acceptance/office-voiceprint.md)。

## 异常与验证

存档损坏或其他页面已改写时停止覆盖。[model.test.mjs](../../tests/model.test.mjs) 覆盖循环汇报、座位冲突与恢复，[interface.test.mjs](../../tests/interface.test.mjs) 验证拖动、刷新、宠物点击和走动中派工。真实设备的光影与触控仍需体验。

[内部家具草稿](../../frontend/modules/office/views/InteriorEditor.tsx)通过现有布局入口一次写入公司存档，Esc 丢弃草稿。存档无内部覆盖时使用默认布置。见[兼容与撤销测试](../../tests/office-interior.test.mjs)。

## 跨层回归

- [前端外壳](../../docs/architecture/frontend-shell.md) · [shell-layers.test.mjs](../../tests/shell-layers.test.mjs)

招聘和编辑员工时可选择[常驻楼层](../021-m21/plan.md)。沿用原工位编号，切层不修改员工工作。

## 大厅与会议室层

[场景导航](../../frontend/app/hooks/useNavigation.ts)将会议室层绑定当前公司。大厅保留单聊、选座与普通协作拖放。长按后[场景](../../frontend/app/views/OfficeStage.tsx)同时呈现会议室与空座。松手时重新命中，会议室接收组员，座位接收本机偏好。两者互斥。进入会议室层时保留大厅层号与镜头，暂停大厅动画和指针命中，将已有画布交给会议室场景。退出时释放会议室资源并恢复大厅。[交互与回退验证](../../docs/acceptance/project-rooms.md)

[跨层拖动](../../frontend/app/hooks/useOfficeInteraction.ts)在按住员工 380 毫秒后把指针捕获转交给常驻的姓名提示。向上拖到屏幕顶部 64 像素以内时取消选座，保留指针编号和员工编号，仅允许本次切到同一公司的会议室层。切换公司、打开其他页面、失焦、Esc 或丢失捕获均取消。松手重新命中房间地面或门牌，复用成员、在岗和容量校验。过道不触发换座或入组。组队不触发发言和派工。[跨层操作验证](../../docs/acceptance/meeting-floor-stack.md)

## 员工电脑 · A02

[deskWork.ts](../../frontend/modules/office/application/deskWork.ts) 按当前公司员工编号分别选择最近的在办工作和交稿。任务取交付版本，项目按编辑和设计岗位选用正文与封面，封面沿用项目文件的绘制函数。排除已停止、空正文及历史计时单。后台节选只参与当次预览，不写入存档。

[deskDisplay.ts](../../frontend/modules/office/application/deskDisplay.ts) 把同一份数据绘到员工当前占用的显示器上。纹理随可见内容更新，离座、布置或场景释放时回收。[PatrolControls.tsx](../../frontend/app/views/PatrolControls.tsx) 在俯视和两种巡视视角中共用只读查看器，选择来源才打开对应的文件或工作单。无 WebGL 2 时保留电脑按钮。巡视人物仅用于取景，不进入员工列表、排班、聊天或席位分配。切换人称后按人物与目标之间的距离及遮挡复核操作。见[巡视验收](../../docs/acceptance/office-patrol.md)。

### 工位成果浏览与版本对比

按交付时间归集该员工的任务版本、项目正文和封面、步骤交稿与已完成的工作单。区分人工修订、原交稿和当前进度。以来源、编号、分组、版本、时间共同定位选中的稿件。换人后从最新成果开始。相邻版本必须属于同一文件和分组。比较复用既有逐行算法，分批展开。只在来源可定位时提供入口，保留项目原有的验收权限。

[deskReport.ts](../../frontend/modules/office/application/deskReport.ts) 从已有交稿中识别代码、测试记录、清单、简单数据表和尺寸受限的内嵌 PNG。只读正文前 10 万个码元做识别。表格按标题和行对齐，前八行数值可画条形图。不访问外部图片、磁盘或执行代码。[DeskReportView.tsx](../../frontend/app/views/DeskReportView.tsx) 保留原文及出错提示。工位贴图与阅读窗口共用同一识别规则，替换或释放贴图时解绑旧图片回调。
