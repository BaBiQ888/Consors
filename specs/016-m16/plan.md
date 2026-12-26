# M16 智能会议 · 技术设计

## 职责与边界

主持人按议题组织提案、反驳、回应与补充，可点名、插话、暂停或记录暂缓理由。模型只提供发言，由 CEO 决定是否派工及由谁交付。

## 入口与依赖

[MeetingsPanel.tsx](../../frontend/modules/collaboration/views/MeetingsPanel.tsx) 驱动连续讨论并控制中断。发言遵循 M8 [agent.ts](../../shared/domain/employees/agent.ts) 的员工权限。会议纪要可交给 M13 协作、M15 收录或 M18 编辑。

## 数据与接口

[meetings.ts](../../shared/domain/collaboration/meetings.ts) 用 Agenda 创建 Meeting，按 Issue 保存发言和决议。convene 记录参会人身份及带行号的资料摘录。Turn 带有公司和会议编号、议题序号、发言序列和请求计数。

## 关键流程与设计取舍

remainingSpeakers 只列本轮未发言者，CEO 插话不占员工轮次。按议题授权后，beginTurn 检查权限并计入本场申请次数，finishTurn 再查人员、权限与序列。暂停或切换议题会中断等待，已发请求仍可能计费。离线、未授权或额度不足时可以记意见或暂缓，不生成员工台词。decide 在同一次公司更新中生成待验收工作单并记录关联编号。

## 会议口型

办公室[发言显示](../../frontend/modules/office/application/showroom/meetingSpeech.ts)只观察未结束会议的新增发言，按员工标识匹配当前出席者，入座后才显示。初始化不回放记录，离场、换会或中断时清理。手动演示使用预演台词，独立于真实会议。动画不调用模型、不写会议、不改变参会资格或发言顺序。[定向验证](../../docs/acceptance/office-performance.md)

开启扬声器后，新增员工发言按观察顺序进入[播放队列](../../frontend/modules/office/application/showroom/meetingSpeech.ts)。等待最多 12 条，溢出时淘汰最早等待项。到场后按本人音色读前 400 字符，切段不产生新的业务发言。主持人插话、换会、静音或离场时中止，已关闭声音期间的发言不补读。听众依据发言人的三维坐标转头。预演只使用固定示例，不构造业务回执。见[复验记录](../../docs/acceptance/office-speech.md)。

会议与当面汇报使用员工已保存的基础声线和本机音色引用。预取按首段所属台词、基础声线和音色引用匹配。合成失败清掉扬声器状态并提示。语气与肢体动作仅随播放更新，手动表情优先，既不写入会议消息，也不改变授权、到场或议程。见[本机复验](../../docs/acceptance/office-voiceprint.md)。

## 麦克风输入与打断

当前议题使用语音插话时，检测到开口就暂停讨论和当前朗读。仅当前话题的终稿可调用 interject。接下来只在原按人模式已有本题授权且满足发言条件时请求一次 speak，消费授权。撤销或切换议题会中断等待。排队朗读按播放会话隔离，过期片段不会在下一轮恢复。见[语音验收](../../docs/acceptance/office-intercom.md)。

## 异常与验证

每题最多三轮，每场最多十二次模型请求。已决议题拒绝再次派工。[m16.test.mjs](../../tests/m16.test.mjs) 验证发言顺序、插话、配额、迟到答复与决议恢复。

[办公室画面](../../frontend/modules/office/application/showroom/motion.ts)仅观察当前公司的新议程与发言变化，短时展示实际可用成员就座。关闭议题、选题会、布局切换和真实任务优先。读取旧记录不会触发演出。动画不创建发言、任务、权限或预留，不改变会议数据。见[隔离测试](../../tests/office-interior.test.mjs)。

## 跨层回归

- [共享状态和交接](../../docs/architecture/domain.md) · [domain-layers.test.mjs](../../tests/domain-layers.test.mjs)

## 0.74.0 执行与资源约束

模型按发言人进入值班服务。0.100.2 起保留旧脚本发言的历史归属和未完成的登记，不再生成新的本地发言。

[实现](../../frontend/modules/platform/application/speechReceipts.ts) · [设计与恢复](../../docs/architecture/local-sessions.md) · [local-sessions.test.mjs](../../tests/local-sessions.test.mjs)

## 0.75.0 单票回执与写入增量

独立任务可只读取或确认本张票据。公司同步携带有效版本时，补账、停止等写命令在执行后返回变更。首次读取、跨公司或待收编号变化时重建基线。

[实现](../../backend/src/modules/workforce/application/duty.ts) · [设计](../../docs/architecture/ledger-performance.md) · [ledger-performance.test.mjs](../../tests/ledger-performance.test.mjs)

## 与 M76 工作状态的关系

先处理会议中未提交的意见，再按议题生成草稿。保留原发言登记，派工不代表拍板。见[统一设计](../076-m76/plan.md)、[实现](../../frontend/modules/collaboration/views/MeetingsPanel.tsx)与[复验用例](../../tests/work-transfer.test.mjs)。

## A35 参会资格与记录定位

[会议室](../../frontend/app/views/MeetingPage.tsx)按公司列出选题项目和智能会议。打开记录只传公司、来源类型与会议编号。[会议视图](../../frontend/modules/collaboration/views/MeetingsPanel.tsx)仅在当前公司查到该编号时打开，不自动开会、调用模型或将记录复制到新会议。

[参会资格](../../shared/domain/collaboration/meetings.ts)区分能否加入讨论和能否承担本地交付。选题会中仅参与讨论或等待拍板的员工可以受邀。正在准备发言、团队生产、任务执行或停用时显示相应原因。原项目占用仍约束本地交付，实际发言继续复核身份、授权和员工执行位置。参会不授予原项目资料的访问权。未增加会议存档字段或服务命令。

[资格测试](../../tests/project.test.mjs)检查讨论、发言及生产三种情形。[定位测试](../../tests/entry-chat.test.mjs)从会议室回到非最新会议，核对没有重复记录或额外发言。

## 公司助手线上验收

目录分别说明本人意见、员工发言、决议交办与原始纪要。发言需单独确认并使用员工模型，决议整理另须本地摘录授权。复测核对员工发言正文、决议、待验收交付及删除会议后工作留存。[分项结果与限制](../../docs/acceptance/M110-online.md)

## 自选成员的项目组讨论

[会议室群聊](../../frontend/modules/office/views/RoomChat.tsx)在对应桌面上方打开，默认只留言。同一房间浏览项目和布置时保留本次讨论。切换房间或返回大厅会取消当前请求，未发送的草稿只在本次进入会议室层期间按房间保留。点名或全组回复由[讨论用例](../../frontend/modules/office/application/roomDiscussion.ts)按用户选择发起，每名受邀者最多一轮，使用会议发言权限、员工队列和项目或房间预算。每次调用前和写入时复查公司、可写状态、房间版本、项目版本和受邀员工的模型与权限，取消后不接收迟到回复。中断保留已保存的消息，未完成的调用不自动重发。

每室至多 200 条，输入只带当前组最近 12 条消息，每条最多 1800 字。变更成员、关联或解除项目时将 sharedFrom 前移到当前末尾。私聊、项目附件、其他会议室历史和先前成员范围的消息不随发言请求转发。
