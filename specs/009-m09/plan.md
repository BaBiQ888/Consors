# M9 办公室与员工日常 · 技术设计

## 职责与边界

提供全层及七个区域的近景导览，协调茶歇、汇报、访宠和散步。生活事件不调用模型，工作和会议可随时打断活动。临时动作无需写入公司存档。

## 入口与依赖

[FloorGuide.tsx](../../frontend/modules/office/views/FloorGuide.tsx) 选择区域，[office.ts](../../frontend/modules/office/application/office.ts) 的 `positionCamera` 计算取景。进入布置和切换公司时复位到当前渲染器的默认视角。M1 提供工位与员工，M3 标记会议占用，M10 提供隔断与路线，M11 可指定主管到场汇报。

## 数据与接口

[rooms.ts](../../shared/domain/office/rooms.ts) 分别定义初始取景范围、东翼障碍及活动站位。[life.ts](../../frontend/modules/office/application/life.ts) 用 `Trip` 记录本次参与者和结束时间。员工持有路径，宠物通过 `companion` 各自维护散步、返回垫子和互动状态。

## 关键流程与设计取舍

`startVisit` 先找齐空闲人选并算出全部路径，再一起出发。`finished` 等最后一人到达才开始计时，任一人接单即结束整次茶歇。茶歇只改变场景活动，不生成对白。`speech` 只统计汇报者本人负责且包含 `work` 的任务。移动按实际步长经过拐角，减少低帧率下的跳动。

## 正式三维办公室 · A22、A23、A24

[场景入口](../../frontend/app/hooks/useScene.ts)将公司的实时快照交给[办公室](../../frontend/modules/office/application/office.ts)。WebGL 2 可用时默认使用 Blender 模型，缺少支持时使用软件渲染。员工数量和编辑状态不再决定渲染器。相机、姓名牌、拾取与拖动共用场景坐标。默认和复位视角显示全层，主办公区仍可从导览选择。

东翼和总经理办公室常驻三维场景，员工位置与导览切换只影响活动和取景。主办公区按布置边界与总经理办公室实际占地的最东端取景。向东扩建时随东翼外移，办公室搬入主区后沿用主区边界。房间、扩建区域和自建分区保留各自的近景。见[常驻与取景复验](../../docs/acceptance/office-manager.md#总经理办公室常驻--m9-a22)。

[总经理工位](../../frontend/modules/office/application/manager.ts)由场景在取景或画布大小变化时投影头顶位置。[小窗](../../frontend/app/views/ManagerPanel.tsx)复用名牌高度，隐藏名牌后仍可定位。优先放在头顶，空间不足时改到下方，人物不在镜头内时靠画布边缘。关闭时解除监听。员工和总经理共用[小窗定位](../../frontend/app/views/HeadPanels.tsx)。选中员工沿用名牌使用的姿态高度，移动或坐姿变化才重新通知位置。仅镜头变化时需要重新投影静止人物。

工位按 CEO 办公室的局部坐标选择办公桌后方最近的转椅。无椅时在室内找空地，避开地面家具和汇报点。没有足够空间时保留对话入口。人物与桌面分别命中聊天和派工。射线击中桌面以下被遮挡的身体时，优先检查实际桌面。布置时移除人物拾取，保留房间供编辑。人物独立于日常活动队列，随场景释放。[家具与朝向测试](../../tests/office-interior.test.mjs)

- [Blender 源场景](../../docs/assets/little-sun.blend)为项目原创，无外部贴图或第三方模型，现在只提供道具、植物和宠物；外壳、办公桌、抽屉柜、转椅和人物都由代码生成。仅改这些道具时需要 Blender 4.5 LTS。在仓库根目录执行 `blender --background --factory-startup --disable-autoexec --python-exit-code 1 --python scripts/export-showroom.py`，再执行 `npm run build:frontend`。
- [导出脚本](../../scripts/export-showroom.py)按父对象和支点拆分家具，在组件内部采样遮蔽，避免搬走桌子后地板残留旧阴影。压缩后的[内嵌数据](../../frontend/modules/office/application/showroom/asset.ts)由[解码器](../../frontend/modules/office/application/showroom/geometry.ts)离线读取。几何、材质由场景共享和释放，沿用 Three.js 与 fflate。
- [室内组件](../../frontend/modules/office/application/showroom/world.ts)依布局拼装地板、公共设施、家具与宠物。[设施支点](../../frontend/modules/office/application/amenities.ts)把原始模型转到当前中心和朝向，WebGL 与软件场景共用。茶水间灯光、桌面灯光和地面阴影跟随布置。复用[建造层](../../frontend/modules/office/application/layoutArt.ts)的房间、隔断与门洞。扩建时按新边界拼接水磨石地面、外墙与窗景。
- [路线](../../frontend/modules/office/application/showroom/routes.ts)沿用公司布局的寻路网格，以会议室门口衔接内部座位。[动作协调](../../frontend/modules/office/application/showroom/motion.ts)按员工编号绑定真实座位，依据任务占用、预留与会议成员决定返岗、参会和打字。换布局时作废旧路线。[姿态](../../frontend/modules/office/application/showroom/actor.ts)按路程驱动步态，平滑过渡到坐姿后交替按键。
- 手动演示仅改变画面，不创建业务事件。系统减少动态效果时关闭随机外出和日常打字。详见[动作与布局测试](../../tests/showroom.test.mjs)和[实机记录](../../docs/acceptance/showroom.md)。

[楼层坐标](../../shared/domain/office/floor.ts)将取景点、宠物垫、访客活动点、阻挡范围和会议座位从原始坐标映射到当前布局。参会者从实际门口进入，沿[室内路线](../../shared/domain/office/seating.ts)抵达对应椅子。转向和台阶高度在会议室局部坐标中计算。布局变更后清理旧路线，重新读取任务和会议状态。[迁移测试](../../tests/office-floor.test.mjs)比对四个朝向的模型位置与员工座位。

[会议动画](../../frontend/modules/office/application/showroom/motion.ts)按选题项目的角色顺序分配座位，沿用会议及等待决策阶段。会议室空闲时，新议程和新增发言可触发短时入场。手动预览只用空闲员工。外部路线在门口连接 10 厘米室内网格，错开过门时间，坐下前先转向。退场从当前位置逆向衔接门口。额外站位面向桌子，保留站姿。室内图只随家具列表变化而重算，整间旋转时只转换坐标。茶歇及洗手点由[楼层规则](../../shared/domain/office/floor.ts)计算。[动作验证](../../docs/acceptance/office-interior.md)

## 外观和动作 · A22、A23

[人物生成](../../frontend/modules/office/application/showroom/figurine.ts)完全用代码造型，不再从 Blender 导出数据提取部件。头骨沿用面部编辑的椭球和五官锚点，头发、五官、配饰、领口与衣身按外观选项生成并上色，合并成头和上身两个网格，裙摆随髋部转动。未定制员工使用同一生成器的六套默认外观，因此也有表情、口型和捏脸所需的面部区间。按[外观实测](../../docs/acceptance/office-appearance.md)查看每组预设。

[试装场景](../../frontend/modules/office/application/showroom/preview.ts)只组装人物和预览所需的家具。与现场共用 EmployeeFigure，调整身高时固定臀部坐标、脚底与键盘目标。外观变化按员工替换模型，保留行走进度、路线、会议座位与工位。预览覆盖期间暂停背景绘制，关闭时释放动画帧、监听器和预览上下文。换装释放私有几何和材质，共享模板随场景释放。无 WebGL 2 时显示头像并在办公室使用简化人物。

[面部编辑](../../frontend/modules/office/application/showroom/sculpt.ts)记录合批后的局部顶点范围。生成的头骨和五官本身足够细，不再额外细分。每次调节从局部初始坐标计算形变，依据脸型调整表面深度，用局部变换的逆转置更新法线。耳饰、眼部高光和睫毛随对应五官变动。预览只改精调时复用头部网格、姿态与材质。保留原有身体动作、工位和会议路线。

[拾取](../../frontend/modules/office/application/showroom/facePicking.ts)投影当前头部的部位中心与两个移动方向。指针按下时固定投影，拖动期间暂停动作，松开后恢复先前的播放状态。正面与斜前方支持直接拖动，背面、全身和双指手势保留镜头操作。[头像](../../frontend/modules/office/views/Portrait.tsx)与三维共享局部比例与偏移。详见[实测与边界](../../docs/acceptance/office-face.md)。

[图像入口](../../frontend/modules/office/application/photo/image.ts)在创建位图前检查格式和大小，按照片方向解码，最长边收至 1024 像素。单次 Worker 使用[固定模型](../../vendor/mediapipe/README.md)完成 128 像素人脸检测和 192 像素局部网格推理。按眼线矫正旋转，过滤多人和低置信结果。[参数映射](../../frontend/modules/office/application/photo/fit.ts)以面宽和面高归一化，减弱左右偏差并限制调整幅度。肤色、瞳色和发色取自局部采样，头发长度和刘海为近似。原风格使用外观参数，写实正脸额外返回本机曲面。渲染、动画、头像及预览与手动捏脸共用路径。资源变更须重跑[照片验收](../../docs/acceptance/office-photo.md)。

[朝向与融合](../../frontend/modules/office/application/photo/views.ts)使用眼线和两颊的三维方向估计偏航。正面使用原来的五官比例。侧向网格按面高归一化，投影到头部前向轴，参考局部基线估计起伏。接近侧面时仅用相邻多行一致的边缘小幅修正轮廓。斜侧更适合宽度，侧面更适合前后距离，先在单侧加权再平衡两侧。不同表情和视角会造成误差。

[三维形变](../../frontend/modules/office/application/showroom/contour.ts)在原有五官变形后对脸和五官统一施加平滑位移。细分后再登记顶点范围，保持发型和耳部隔离。保留原始顶点，滑杆重算局部法线，拾取按同一投影更新。细致五官用带顶点色的曲面并入头部，继续共用角色骨架、动作与光照。见[多角度实测](../../docs/acceptance/office-angles.md)。

### 照片写实 · A22、A23

[正脸重建](../../frontend/modules/office/application/photo/reconstruct.ts)在既有 Worker 内按 468 点网格的脸缘逐行采样，生成 384 × 448 的 sRGB 纹理，边界渐变到肤色。局部加权平面拟合深度，结合曲面先验补齐稀疏区域，得到 73 × 89 的静止顶点。发缝、侧边宽度、起伏和高光采样驱动[头发曲面](../../frontend/modules/office/application/showroom/strands.ts)。不保存原始坐标或照片。侧面用于融合七个轮廓量，不拼贴侧面像素。

[写实头部](../../frontend/modules/office/application/showroom/portrait.ts)共用员工头部变换和原配饰，局部形变以照片初始参数为基准，每次从静止曲面重算，纹理随网格运动。拾取按五官锚点投影。侧后脑和耳朵由几何补齐，长发随头旋转并叠加发尾摆动。[角色](../../frontend/modules/office/application/showroom/actor.ts)忽略卸载后到达的异步读取，离场释放专有几何、纹理和材质，不释放共享衣饰材质。降级、设备边界和复测见[写实验收](../../docs/acceptance/office-portrait.md)。

### 体型与表情 · A22、A23

[自然比例](../../frontend/modules/office/application/showroom/anatomy.ts)与原比例沿用同一工位、座椅、路线和动作时钟。按姿态求解肘膝关节，衣身和袖口独立造型。写实长发用分层曲面和渐细发束，发根保持在头部，发梢按姿态摆动。无布料或发丝碰撞求解。

[面部动作](../../frontend/modules/office/application/showroom/performance.ts)按员工分别维护眨眼相位和表情权重。共享几何使用每个实例自己的形变权重。写实头部用[眼唇轮廓](../../frontend/modules/office/application/photo/profiles.ts)定位纹理上的上下眼睑与嘴唇，局部着色配合眉、颊和下颌形变。旧资源从锚点估算。语音文件从播放链读取短时能量和频谱。朗读用本地语音事件校正文本时钟，静音预演只读台词。退出面板释放音频节点、对象地址和计时器。详见[验证记录](../../docs/acceptance/office-performance.md)。

### 合成语音与逐音素动画 · A22、A23

[本机语音控制器](../../backend/src/modules/speech/controller.ts)只通过本机网关的网页身份接收提取录音特征或合成短句的请求，独立站不提供此操作。单次请求最多 1 MiB，台词最多 48 个 UTF-16 单元，活动与等待共 4 个，串行推理。30 秒信号在推理前后检查，已进入原生计算时等其返回并丢弃取消结果。无网络合成、磁盘缓存或文本日志。可替换的[语音适配器](../../backend/src/modules/speech/kokoro.ts)核对固定模型摘要后，在内存将已存在的时长张量声明为输出，读取驱动声学解码器的整数帧长。每帧 600 个采样点，长度不匹配直接拒绝。响应包含 24 kHz 单声道 PCM16、音素及帧长，单段不超过 40 秒。

[播放链](../../frontend/modules/office/application/showroom/narration.ts)以实际音频输出时间定位采样点，[音素映射](../../frontend/modules/office/application/showroom/phonemes.ts)保留闭唇和停顿，合并声调与送气标记，在其他发音末尾最多提前 30 毫秒过渡。语音和表情用同一渲染时钟采样。按需预取下一段和下一位在场发言人的首句。汇报只使用到场后的既有气泡内容，会议优先。切换公司、隐藏页面和释放场景时清理语音。安装、降级和实测见[声音验收](../../docs/acceptance/office-speech.md)。

[音色转换](../../backend/src/modules/speech/openvoice.ts)与合成共用有界串行队列。用户确认本人录音授权后，浏览器提交 22.05 kHz 的单声道 PCM16。服务按 1024 点周期 Hann 窗、256 步长生成幅度谱，提取 256 维特征，按相同预处理转换合成片段。补齐末帧后按原始时长裁回 24 kHz。[语气规则](../../backend/src/modules/speech/delivery.ts)只控制表现层。前端对轻微音调曲线作反向时间映射，再用[波形分析](../../frontend/modules/office/application/showroom/prosody.ts)微调边界和音量包络，调节头、手和面部动作。见[本机复验](../../docs/acceptance/office-voiceprint.md)。

## 麦克风输入与打断

用户手动开麦，浏览器只允许本机入口。分段门限随底噪和外放状态调整，识别由 [Recognition](../../backend/src/modules/speech/recognition.ts) 管理短时流，Zipformer 适配器校验资源后在本机推断。每句有独立随机标识和连续包号，限制容量、时长与过期时间。仅最终文字能进入原操作。收音、音量、思考及播放时钟只在当前页面生效。开口时中止旧播报，清除预取和待播队列。骨架、眨眼、口型和动作继续由原表现层更新。听者轻微转头和点头，工作、行走与座位状态保持原语义。见[语音验收](../../docs/acceptance/office-intercom.md)。

## 异常与验证

人数不足或第二个站位被挡时保留原活动。[rooms.test.mjs](../../tests/rooms.test.mjs) 检查往返路线、等待、中断和宠物回应。[interface.test.mjs](../../tests/interface.test.mjs) 验证相机投影和布置复位，显卡渲染效果仍需实机核对。

## 跨层回归

- [前端外壳](../../docs/architecture/frontend-shell.md) · [shell-layers.test.mjs](../../tests/shell-layers.test.mjs)

按[楼层投影](../021-m21/plan.md)显示当前层员工。大厅和会议室共享[楼层顺序与手势](../../frontend/modules/office/application/floorStack.ts)。未扩建也可切层。固定、布置和打开房间小窗期间保留滚轮缩放。会议、茶歇、宠物与总经理工位沿用一层场景。

## 当前楼层的可坐家具

[座位目录](../../frontend/modules/office/application/seats.ts)依据家具支点、房间旋转与台阶高度给每把椅子和每个沙发座生成稳定标识，避开总经理的转椅。[选座标记](../../frontend/modules/office/application/seatPicker.ts)用当前相机投影座面，拖动期间取半径内最近的空座，键盘可以逐个聚焦。人物预览仅在绘制时临时改变位置，取消后沿用原路线。落座时清理旧路线，保留人物、会话与任务。会议优先，自动阅读避开已占用的沙发座。换回常驻工位后恢复日常走动。[验证与回退](../../docs/acceptance/office-seats.md)

## 项目会议室布置

[场景构建](../../frontend/modules/office/application/projectRoomScene.ts)按长桌、围坐或分组三种布局计算六个座椅支点与朝向。成员按入组顺序使用同一支点。[楼层坐标](../../frontend/modules/office/application/meetingPlan.ts)按房间数确定行列和过道，整层共用地板、窗户、后墙与正交相机。玻璃面板独立于实心窗框，软件渲染时保留框架和标线。空余位置用作等候区。

[场景生命周期](../../frontend/modules/office/application/office.ts)复用大厅画布和渲染器，进入时按需创建会议室场景，退出时释放几何体、玻璃材质与员工形象。平移和缩放时复用房间内容。超过八间时，远景采用简化的桌椅和人物，放大到每米至少 20 像素后，离画面中心最近的八间使用完整模型。房间不分配额外动画循环或 WebGL 上下文。大厅和 2F 的[邻层预览](../../frontend/modules/office/application/floorPreviews.ts)按实际会议室布局绘制简化桌椅和成员。会议室层下方预览大厅，上方预览已有的 2F。跨层带人时跳过平移动画，地面投影可直接接收松手。

## 办公楼层的第一、第三人称巡视 · A22

[office.ts](../../frontend/modules/office/application/office.ts) 保留正交相机的取景，与巡视共用场景、员工动作和渲染循环。进入巡视时使用透视相机，[patrolInterior.ts](../../frontend/modules/office/application/patrolInterior.ts) 补齐原来为俯视敞开的外墙和天花。退出后移除补面。会话内可恢复同一布局的上次位置，存档格式不变。

[patrol.ts](../../frontend/modules/office/application/patrol.ts) 从有员工的工位旁选择可站立位置，预留墙体门洞，按楼层、旋转后的工位和家具计算碰撞。长帧限制步长，分轴移动以沿墙滑行。巡视期间拖动改变朝向，暂停俯视的选座和跨层手势。打开电脑、页面失焦或退出会清空移动输入。切换至布置、会议室层或不支持透视的渲染器时沿用原操作。见[巡视验收](../../docs/acceptance/office-patrol.md)。

### 过道、视线和近距离交谈

巡视从有转身余量的工位侧面进入。移动按小步避让墙、家具与人物，Shift 加速仍逐步检查。拖动默认可用，按 F 才申请浏览器鼠标锁定，切换视角、离开页面或打开窗口时释放。双面名牌和调整后的显示器朝向只在巡视时启用。

[patrolAim.ts](../../frontend/modules/office/application/patrolAim.ts) 按摄像机射线与可见表面的第一次相交区分人和电脑，最远 4.8 个场景单位。提示低频更新，操作时立即命中检查。讨论指定交稿时再检查从镜头到这位员工面部的遮挡与距离。行走、离席或开会的同事不抢占原有动作。短暂侧目有冷却时间。正式交流时按镜头方向分配椅子转角和颈部转角，每帧在计算原有动作前扣除临时偏转。

对话取景不移动巡视站位。宽屏留出右侧，竖屏留出下方。关闭对话恢复原方向、缩放和投影。语音使用场景人物和原有发音时序，纯文字仅按本轮成功回复模拟口型。减少动态效果时关闭短暂侧目和文字口型。

### 巡视角色与视角切换

V 沿用俯视切换，C 和人称按钮在巡视内切换。两个巡视视角共用眼睛位置、碰撞、朝向和键盘输入，切换不重新入场。以实际行进距离计算步幅和摆臂幅度，碰墙、复位和减少动态效果时抑制空摆。视角选择只保留在当前页面，切换视角与楼层不写入公司存档。

[patrolPlayer.ts](../../frontend/modules/office/application/patrolPlayer.ts) 使用现有角色骨架、服饰与光照，随移动方向转身。肩后相机测量人物到镜头之间的可见表面，同时检查肩部两侧，立即缩短并缓慢恢复距离。过窄时暂回眼睛位置。交谈期间隐藏自身，沿用原有面对面取景。拾取先检查镜头下的可见表面，再从人物眼睛复核遮挡和 4.8 个场景单位的交互距离。自身不参与拾取和镜头碰撞。

[patrolHands.ts](../../frontend/modules/office/application/patrolHands.ts) 按截面创建手掌、手指、袖口与手表，左右手共享几何与材质。前景与办公室共用渲染器，在保留颜色的同时清除深度，画完恢复自动清屏设置。退出、切换楼层和销毁场景时回收人物、前景和配饰。无需加载网络模型或额外纹理。[验收记录](../../docs/acceptance/office-patrol.md#巡视角色与视角切换)

## 人物重设计 · A22、A23

2026-12-28。人物改为软陶公仔风格，全部在 [figurine.ts](../../frontend/modules/office/application/showroom/figurine.ts) 里用代码生成，旧的六个 Blender 头身和部件模板已删除，导出脚本不再导出它们，资源包相应变小。

- **比例**：头部缩到原来的 0.86 并落在颈上，约 2.3 头身；骨骼关节、坐高、键盘目标和鞋底位置不变，动作、入座和巡视碰撞照旧。
- **头部**：整颗头骨按面部椭球生成，正面与 [sculpt.ts](../../frontend/modules/office/application/showroom/sculpt.ts) 的 `surface()` 完全一致。眼睛是贴在皮肤上的彩绘镜片，含深色眼眶、暖色下虹膜、瞳孔和两点高光，椭圆眼另有上眼线和眼尾；腮红是边缘与肤色相同的渐变片；眉、嘴为两端收圆的锥形管。五官仍落在 [faceShape.ts](../../frontend/modules/office/application/faceShape.ts) 的锚点上，眨眼、口型、捏脸、轮廓和照片头像沿用原有坐标。
- **头发**：从头骨长出一整块发团，按发际线高度、厚度和从发旋放射的发纹生成。发纹间距与深浅不规则，每缕在发际线处收成圆润的发尖；侧分刘海把发旋移到右眉上方，中分刘海在中间高、两侧落到眉上。长发和波波头另加一圈带厚度的发帘，只覆盖脸颊之后；马尾是变径扫掠，丸子头带螺旋纹，卷发由大量小鼓包叠成。头发标记 `gloss`，在共享材质里更光滑。
- **服装**：上衣是带 A 字轮廓的车削体，开口直接画在顶点颜色上并做软边。开衫有 V 领滚边、内搭和纽扣，衬衫有领尖、门襟和胸袋，西装有沿 V 领的驳领、袋盖和扣子，卫衣有折在颈后的帽子、袋鼠兜和抽绳。罗纹下摆有竖向肋纹。
- **默认外观**：六套预设写在 [appearance.ts](../../shared/domain/office/appearance.ts) 的 `appearanceFor`，分别搭配不同发型、发色、肤色、上衣与下装，在俯视 100% 下也能靠发型和颜色区分。未定制员工按 look 取同一套值渲染，编辑器和公司助手也从这套值起步，打开编辑不会改变样子。同一预设的员工共用一份生成的头、身和裙摆几何，各自保留网格和表情权重。外观编辑器的肤色、发色、瞳色和服装色板换成与预设一致的新调色板。
- **四肢和鞋**：沿用锥形四肢、平底鞋面和薄鞋底，鞋底贴地。
- **头像与简化人物**：未定制员工的头像（[Avatar.tsx](../../frontend/modules/office/views/Avatar.tsx)）和无 WebGL 2 时的简化人物（[art.ts](../../frontend/modules/office/application/art.ts) 的 `person()`）都改从 `appearanceFor(look)` 取外观，和 3D 默认人物一致，不再用按编号手绘的旧图。
- **镜头**：巡视时不再额外缩小经典人物的头；编辑器特写按 `faceScale`（经典 0.86、自然体型 0.342）取景，判断自然体型改用 `naturalBody`。
- **成本**：头部约 1.9 万到 2.6 万顶点、3.6 万到 5 万三角形（旧头约 5 千顶点），带 5 个表情通道。发团中完全压在头骨里的三角形和顶点在生成时剔除。自然体型的衣裤和照片头像的发丝仍用原有系统，只跟随外观颜色。

退化面（扫掠两端、压平的嘴沿）上的法线改为背离部件中心，避免零长度法线。验证用[外观](../../tests/office-appearance.test.mjs)、[面部](../../tests/office-face.test.mjs)、[头像](../../tests/office-portrait.test.mjs)及巡视、楼层、展厅等用例；隔离断言改为与一个默认人物的头部比较，展厅资源检查不再要求旧头模型。

## 建筑重设计 · A22

2026-12-28。办公室改为“晴窗水磨石工作室”：暖灰水磨石地面、石灰墙配竖条白蜡木护墙、拱形青铜钢窗、建筑模型式的石色底座，家具以白蜡木、油灰色和鼠尾草绿为主，点缀陶土红、赭黄、墨蓝和孔雀绿。新几何都在 [atelier.ts](../../frontend/modules/office/application/showroom/atelier.ts) 里用代码生成，沿用原部件名、原点和尺寸，平铺、拾取、碰撞和着色器里的房间坐标不变。

- **地面**：`floor` 改为平板，材质在世界坐标里画水磨石：两种尺度的石子，颜色与胶结料混合以保持柔和，每两米一道黄铜分隔条，抛光面粗糙度 0.48。按世界坐标计算，扩建拼接处连续。
- **底座**：`base` 是浅石色压边、暖灰石材主体和深色踢脚三段。
- **北墙**：`wall` 的石灰面在 z −10.935，着色器只在这一面加石灰斑驳和向上的轻微提亮；前面是竖条白蜡木护墙、圆木压条、踢脚和檐口。巡视视角补齐的南墙和东墙（[patrolInterior.ts](../../frontend/modules/office/application/patrolInterior.ts)）用同样的护墙和配色，天花板梁改为白蜡木色。
- **西窗**：`windows` 是单个拱形开间（宽 11/6），青铜窗框、一根竖梃、两道横档和石灰拱肩，窗台为白蜡木，下方石灰矮墙；每间各占两端立柱的一半，相邻开间不重叠。[world.ts](../../frontend/modules/office/application/showroom/world.ts) 的 `glaze()` 按开间平铺窗框、按 11 米平铺城市背景，扩建、加层和会议室层的拱窗都保持比例。天空裁剪范围不变。
- **工位家具**：`worktop` 按最终尺寸建模（不再缩放），白蜡木桌面配四条外撇锥形腿和后横撑；`drawer` 为油灰色柜身、三个鼠尾草绿抽屉面和黄铜拉手；`chair0`–`chair5` 为五爪转椅，白蜡木弧形靠背壳，坐垫与靠垫分别用陶土红、孔雀绿、赭黄、鼠尾草绿、墨蓝和玫瑰色。座面高 0.6，入座位置与 `swivel` 名称不变。
- **其余道具**：Blender 道具的实例颜色在合并时按 `recolor` 映射到同一调色板，植物和宠物保留原色。隔断、卫生间、东翼栏杆、背景墙和共享色板（[fixtures.ts](../../frontend/demos/fixtures.ts)）同步换色；会议室层（[projectRoomScene.ts](../../frontend/modules/office/application/projectRoomScene.ts)）的玻璃框改为窗框同款青铜色，木作改为白蜡木色；加层（[floorScene.ts](../../frontend/modules/office/application/floorScene.ts)）的家具和白板同步换色。
- **主题**：`decorate()` 直接用主题色给水磨石底色着色；墙面只给带 `plaster` 标记的石灰面（北墙、窗下矮墙和拱肩）加主题色和石灰斑驳，北墙与西窗颜色一致，木作和青铜不变。默认主题不着色。水磨石只在循环外取一次屏幕导数，避免在分支里求导。
- **资源包**：导出脚本不再导出已生成的部件，`asset.ts` 去掉地面、底座、北墙、西窗、桌面、抽屉柜和六把椅子（456KB → 326KB，未重新运行 Blender，按导出脚本的压缩顺序裁剪）。

验证用[展厅](../../tests/showroom.test.mjs)、[室内](../../tests/office-interior.test.mjs)、[楼层](../../tests/office-floor.test.mjs)、[巡视](../../tests/office-patrol.test.mjs)、M21 主题、项目会议室等用例，以及 SwiftShader 下的俯视全景、放大和第一、第三人称巡视画面。

## 接触阴影 · A22

2026-12-27。场景原有的环境光遮蔽烘焙在 Blender 导出的顶点颜色里，后来摆放的家具和人物没有，近看像浮着。[contactShade.ts](../../frontend/modules/office/application/contactShade.ts) 只在主视图和巡视渲染完后各叠加一次，原有渲染、抗锯齿、色调映射和透明背景都不变。

- **深度与法线**：以全分辨率渲染视图空间法线和深度。每个物体临时换成与原材质同面向（正面、背面或双面）的法线材质，深度只写在画面实际画出的地方。玻璃、天空、网格线、精灵及其他半透明或不写深度的物体换成不绘制的材质，其子物体照常参与；人物脚下原有的半透明阴影圆片也在其中，不重复计算。这一遍暂停阴影贴图更新。
- **遮蔽估计**：在半分辨率下，用 14 个半球采样点按真实深度判断遮挡，兼容正交（俯视）和透视（巡视）相机。采样点与切平面保持距离，平整墙面不会自遮挡。透视相机的深度精度随距离下降，偏移量随深度放大，超过约 14 到 30 个单位的远处逐渐淡出；正交俯视相机离场景约 37 个单位，深度线性且全画面同一比例，不放大偏移也不淡出。
- **采样图案**：旋转采用 4 × 4 交错图案，合成时用恰好 4 × 4 的模糊抹平，不留颗粒。
- **合成**：透视按相对深度加权，正交按固定深度比例加权，读取全分辨率深度，暗部贴合真实轮廓。半分辨率估计用 8 位缓冲，不依赖浮点颜色缓冲。以正片叠底只压暗颜色、保留透明度，背景不变。强度 0.62，半径 0.3。

没有 WebGL 2 的软件渲染不创建该模块。缓冲随画布尺寸重建，并随办公室一起释放。验证用人物阵列页的遮蔽项直出图、俯视和第三人称画面比对，以及巡视、楼层、展厅、头顶菜单等用例。
