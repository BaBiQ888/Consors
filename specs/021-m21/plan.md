# M21 公司扩张 · 技术设计

## 职责与边界

一层沿用三维办公室，面积与预览按[实时边界及设施占地](../../shared/domain/office/floor.ts)计算。二至八层的主场景使用三维视图，管理页保留等距楼层图。每层四间房，功能房各有三个来访席位。来访占用楼上席位，保留一层工位和当前任务。

## 入口与依赖

[ExpansionPanel.tsx](../../frontend/modules/office/views/ExpansionPanel.tsx) 通过 M17 的 train 记录培训，图书馆按 M15 权限查询，机房从 M14 读取可用技能。[office.ts](../../frontend/modules/office/application/office.ts) 在场景更新时通过 groundTheme 获取一层墙面和地面配色。

## 数据与接口

[expansion.ts](../../shared/domain/office/expansion.ts) 的 M21Data 保存一层主题及楼上 Floor 数组，Room 持有用途与访客编号。addFloor 顺次扩建，decorate 分层装修，fitRoom 改造空房。validM21 校验容量、主题和全楼席位唯一性。

## 关键流程与设计取舍

beginFloorVisit 核对在职身份和余位，endFloorVisit 释放席位。登记与结束均写入公司近期事件，培训另存人事记录。M17 离岗时调用相同的释放逻辑，复职需要重新登记。

## 主场景与楼层分配

[选层状态](../../frontend/app/hooks/useFloors.ts)按公司保存在本机。新增时跟随新楼层，固定后仅响应显式选择。关闭顶层时校正楼号。布置期间临时回到一层，不覆盖选择。[导览](../../frontend/modules/office/views/FloorGuide.tsx)、[楼号栏](../../frontend/modules/office/views/FloorRail.tsx)和管理页的「进入本层」共用选择逻辑。[场景](../../frontend/app/views/OfficeStage.tsx)只允许当前层接受指针事件。切层时清除悬停与拖动，长按员工到顶部时允许[保持按住继续选房](../001-m01/plan.md#大厅与会议室层)。

[楼层顺序](../../frontend/modules/office/application/floorStack.ts)由低到高为 1F、会议室层、2F 至 8F。会议室层不参与办公楼号、常驻分配、扩建和关闭。滚轮跨画布与会议室层共用一次累计，达到 42 像素切一层，反向或间隔超过 220 毫秒重新累计。竖向触屏滑动满 50 像素才切层。固定时允许直接选择和长按跨层，固定会议室仅在本机偏好增加可选标记，保留原办公层号。[验证与回退](../../docs/acceptance/meeting-floor-stack.md)

[楼层投影](../../frontend/modules/office/application/floorScene.ts)按来访优先、常驻其次、一层兜底筛选员工。楼上按[同一份家具坐标](../../frontend/modules/office/application/seats.ts)渲染培训室六把椅子、图书馆两个沙发位和一个软墩、机房三个工位。正式访客直接落座，前排仍按每排五个工位扩展。只向渲染器传递临时坐标，共用原编号、外观、工作状态和头顶互动。一层编辑器继续维护原工位。楼层间直接切换，无跨层自动寻路。[邻层预览](../../frontend/modules/office/application/floorPreviews.ts)复用主渲染器，按相机方向、视口、布局、主题、人员及楼层变化重绘。最多两张静帧，长边最多 760 像素，不创建额外 WebGL 上下文，释放临时几何体。预览不参与拾取。

楼上 Floor 可选 residents，缺失时无常驻员工。同一编号在全楼至多登记一次常驻及一次来访。改变常驻层不会中断来访。调回一层后移除空字段。旧版未识别该字段，回退前按[验证记录](../../docs/acceptance/floor-stack.md)处理。

[主场景](../../frontend/modules/office/application/office.ts)和邻层按公司、楼层、员工、原工位及来访房间读取本机选座偏好。优先恢复有效选择，再排常驻工位和来访座位。新来访或改建需要收回空位时，仅重排冲突员工。公司存档不增加字段，换座不授予来访资格。[换座验证](../../docs/acceptance/office-seats.md)

## 异常与验证

在用房间禁止改建，只能关闭没有来访和常驻员工的顶层。[切层用例](../../tests/floor-stack.test.mjs)覆盖操作、人员归属和存档恢复。[m21.test.mjs](../../tests/m21.test.mjs) 核对主题参数、来访记录、人员变动、培训及权限变化。三维实际配色需结合渲染画面核对。

## 公司助手线上验收

公司扩张的工具说明区分办公空间和组织架构、房间改造和来访活动。来访员工训练、图书馆检索和机房查询沿用房间权限校验。按存档核对主题、房间和访客，普通员工培训不能计为来访培训。[分项结果与限制](../../docs/acceptance/M110-online.md)

## 项目会议室

[会议室规则](../../shared/domain/office/projectRooms.ts)在公司 m21 中按需创建 projectRooms。缺失时只读展示长桌、围坐和分组三间会议室，已保存的列表保持不变，显式空数组表示已删除所有房间。会议室独立于楼层扩建和来访登记。公司内名称和编号唯一，每间最多六名在岗员工，允许跨组。离岗释放全部席位并更新讨论边界。删除房间前核对版本，保留员工和目标项目。

[会议室层](../../frontend/modules/office/views/MeetingLevel.tsx)及[样式](../../frontend/modules/office/styles/meeting-level.css)将全部房间呈现在一层。支持从名单或其他会议室直接拖入、键盘选择和布置预览。跨室邀请保留原组和原工位。超过四室可按名称定位。[镜头与交互](../../frontend/modules/office/hooks/useMeetingFloor.ts)共用同一套投影定位房间轮廓、员工、门牌和小窗。视口不足时移动镜头为小窗留出高度，水平贴边时只移动窗口，箭头指向原会议桌。成员、房名、布局、配色、白板、绿植、项目编号与讨论随公司存档保存，当前页面、草稿和拖动状态不写入存档。[会议室验证](../../tests/project-rooms.test.mjs)覆盖备份恢复、空位、重名、离岗、历史隔离、点名、全组回复与派工确认。
