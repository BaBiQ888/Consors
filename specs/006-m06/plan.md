# M6 核查与办公室反馈 · 技术设计

## 职责与边界

员工只核查 CEO 选中的一至四份资料，交回带文件名和原始行号的摘引。检索可以定位依据，事实真伪仍由人核对。光照与工位提示独立于任务计时。

## 入口与依赖

[AuditFiles.tsx](../../frontend/modules/knowledge/views/AuditFiles.tsx) 选择资料，M2 的 `runPi` 负责读取。M5 记录请求和补资料状态，M8 自主工具复用核查参数规则。[LightPicker.tsx](../../frontend/modules/office/views/LightPicker.tsx) 控制办公室时段。

## 数据与接口

[audit.ts](../../shared/domain/knowledge/audit.ts) 的 `pack` 仅打包文件名和文本，`unpack` 检查格式。`Work.citations` 保存核查卡，独立于可编辑正文。[studio.ts](../../frontend/modules/office/application/studio.ts) 的 `periodAt` 按手动选项或本机小时决定光照，`deskSignal` 返回动作及目标编号。

## 关键流程与设计取舍

本地按关键词选行，同一文件内去重，跨文件同句保留各自出处。模型路径仅允许选择行号或申请补资料。`choice` 校验指令，`report` 从授权快照取回原句，空行也计入行号。证据不足时原任务等待补充。工位优先提示预算与阻塞，再提示验收。

## 异常与验证

重复、越界或空白行不得出稿。[audit.test.mjs](../../tests/audit.test.mjs) 验证多文件、换行、非法指令与提醒，[duty.test.mjs](../../tests/duty.test.mjs) 验证无效返回仍记录已发请求，[interface.test.mjs](../../tests/interface.test.mjs) 验证改稿后仍能查看摘引。

## 0.79.0 短任务运行时

[短任务](../../shared/domain/employees/pi.ts)通过[驱动契约](../../shared/contracts/runtime/step-driver.ts)委托[Pi 适配器](../../shared/adapters/pi.ts)转换事件，平台控制调用顺序、授权、输入和结果。模型请求发出和返回时均核对资料授权。保留每次最多一次模型调用的兼容行为。见[替换和补丁记录](../../docs/architecture/pi-boundary.md)与[契约测试](../../tests/pi-boundary.test.mjs)。
