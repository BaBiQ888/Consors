# M8 员工 AI 设置与自主处理 · 技术设计

## 职责与边界

按员工配置模型、提示词及五项工具权限。自主处理每次只选择一个获准动作。分工建议只生成建议稿，转为团队任务前须由 CEO 重新授权。

## 入口与依赖

[AgentSettings.tsx](../../frontend/modules/employees/views/AgentSettings.tsx) 编辑个人配置。M2 私聊、M3 点名和正文、M4 返工各自读取执行者的设置。M5 根据所选模型预留预算。M6 提供引用校验，M7 承接分工建议。

## 数据与接口

[agent.ts](../../shared/domain/employees/agent.ts) 的 `Profile` 保存在 `Staff.agent`。模型字段为空字符串时跟随公司，为具体名称时固定选择，为 `null` 时仅限本地。`Work.auto` 单独保留当轮可选工具及决策，历史回执不会修改个人权限。

## 关键流程与设计取舍

`validateAccess` 在执行前检查权限。正式界面的自主处理只允许模型按 `toolNames` 选择工具。[decide.ts](../../shared/domain/employees/decide.ts) 的本地选择逻辑保留给兼容调用。`checkedCall` 复查名称和参数后，`runDecision` 产出正文、引文、建议或补资料请求。手动选择的本机摘录和核查独立执行。

## 异常与验证

禁用模型、工具越权、非法参数和越界引用均须停止。已发出的调用仍需记账。[agent.test.mjs](../../tests/agent.test.mjs) 采用受控模型验证权限和报价，[interface.test.mjs](../../tests/interface.test.mjs) 核对点名者、写稿人和返工人各自的请求。

## 跨层回归

- [前端外壳](../../docs/architecture/frontend-shell.md) · [shell-layers.test.mjs](../../tests/shell-layers.test.mjs)

## 0.74.0 执行与资源约束

查看员工详情时只请求该员工摘要。只有本人确认的工作偏好可以持续复用，不能从任务正文推断授权或自动学习。

[实现](../../frontend/modules/employees/views/SessionNotice.tsx) · [设计与恢复](../../docs/architecture/session-ui.md) · [session-ui.test.mjs](../../tests/session-ui.test.mjs)

## 0.79.0 短任务运行时

[短任务](../../shared/domain/employees/pi.ts)通过[驱动契约](../../shared/contracts/runtime/step-driver.ts)委托[Pi 适配器](../../shared/adapters/pi.ts)转换事件，平台控制调用顺序、授权、输入和结果。模型请求发出和返回时均核对资料授权。保留每次最多一次模型调用的兼容行为。见[替换和补丁记录](../../docs/architecture/pi-boundary.md)与[契约测试](../../tests/pi-boundary.test.mjs)。

## 与 M76 工作状态的关系

智能处理和资料核查仅在适用回执上另开草稿。原模型、工具和资料授权均不继承。见[统一设计](../076-m76/plan.md)、[实现](../../frontend/modules/employees/views/WorkTransfer.tsx)与[复验用例](../../tests/work-transfer.test.mjs)。
