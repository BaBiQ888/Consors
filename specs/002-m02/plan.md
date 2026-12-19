# M2 单员工真实执行 · 技术设计

## 职责与边界

从一次私聊生成可编辑、下载和验收的 Markdown。员工只能读取本次授权的资料快照。离线可运行本地 Pi 摘编，模型写稿需要已配置的服务。

## 入口与依赖

[Delivery.tsx](../../frontend/modules/employees/views/Delivery.tsx) 收集员工、要求、资料与授权。[tasks.ts](../../frontend/modules/employees/application/tasks.ts) 的 `WorkQueue.start` 检查 M1 的人员占用和 M8 的个人权限，再由 [dispatch.ts](../../frontend/modules/platform/application/dispatch.ts) 选择页内执行或 M5 值班服务。

## 数据与接口

[共享执行逻辑](../../shared/domain/employees/pi.ts) 管理授权材料和工具调用。浏览器负责注入同源模型请求，服务端可使用自己的生成器。

[work.ts](../../shared/domain/platform/work.ts) 用 `Material` 表示输入，`Scope` 同时绑定公司、任务、员工和资料编号。`grant` 冻结快照，`Work` 保存步骤、尝试编号、稿件与用量。未授权资料只留在当前队列内存。

实现分层见[assignment.ts](../../frontend/modules/employees/application/assignment.ts)。

## 关键流程与设计取舍

等待授权时可补授权或取消。[pi.ts](../../frontend/modules/employees/application/pi.ts) 的 `runPi` 先让 Pi 执行 `read_source`，再按选项本地摘录或请求一次模型，退出时统一撤销读取权。重试沿用任务编号，换用新尝试编号，`settle` 忽略旧回执。

## 异常与验证

空资料、越权和中止均不能产出稿件。[pi.test.mjs](../../tests/pi.test.mjs) 分别替换四项授权标识并检查撤销，[interface.test.mjs](../../tests/interface.test.mjs) 比较下载内容并覆盖切换公司、失败重试和迟到响应。模型测试采用受控返回。

## 跨层回归

- [前端外壳](../../docs/architecture/frontend-shell.md) · [shell-layers.test.mjs](../../tests/shell-layers.test.mjs)

## 0.74.0 执行与资源约束

私聊采用收件人的员工编号，执行前检查当前尝试和权限。已取消的等待项不开始新轮次，旧网关迟到的结果不能覆盖重试。

[实现](../../frontend/modules/platform/application/dispatch.ts) · [设计与恢复](../../docs/architecture/local-sessions.md) · [local-sessions.test.mjs](../../tests/local-sessions.test.mjs)

## 0.79.0 短任务运行时

[短任务](../../shared/domain/employees/pi.ts)通过[驱动契约](../../shared/contracts/runtime/step-driver.ts)委托[Pi 适配器](../../shared/adapters/pi.ts)转换事件，平台控制调用顺序、授权、输入和结果。模型请求发出和返回时均核对资料授权。保留每次最多一次模型调用的兼容行为。见[替换和补丁记录](../../docs/architecture/pi-boundary.md)与[契约测试](../../tests/pi-boundary.test.mjs)。

## 与 M76 工作状态的关系

私聊回执保留原授权。合格回执可选择当前稿件，重新授权后由同一员工继续工作。见[统一设计](../076-m76/plan.md)、[实现](../../frontend/modules/employees/views/Delivery.tsx)与[复验用例](../../tests/work-transfer.test.mjs)。
