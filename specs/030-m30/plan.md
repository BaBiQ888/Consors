# M30 模型验收 · 技术设计

## 职责与边界

用固定虚构材料检验起草、缺少证据时求助以及补齐后的精确引用。仅借用员工的模型权限，不带入员工自定义提示词、工作文件或其他工具。逐项批准，每项最多提交一次。

## 入口与依赖

[ModelCheckPanel.tsx](../../frontend/modules/quality/views/ModelCheckPanel.tsx) 通过 [pi.ts](../../frontend/modules/employees/application/pi.ts) 核对 M33 模型路由，在本机账本读取公司额度，经 [duty.ts](../../backend/src/modules/workforce/application/duty.ts) 获取执行回执。[m30-check.mjs](../../scripts/m30-check.mjs) 提供独立核查入口，默认只预览。

## 数据与接口

[请求类型](../../shared/domain/employees/pi.ts) 描述模型输入和返回约定。页面只获取允许展示的路由，供应商密钥留在执行端。

[modelCheck.ts](../../shared/domain/quality/modelCheck.ts) 定义 cases、Approval 和 Check。checkTicket 重新校验员工权限、所选模型及样例，生成独立 Ticket。checkModel 校对回执编号、目标、人员、名称和执行类型。report 导出状态、用量和金额，不导出正文。

实现分层见[models.ts](../../frontend/infrastructure/transport/models.ts)。

## 关键流程与设计取舍

提交后只轮询。assess 在起草结果中核对地点和星期，缺料时要求求助且无引文，补料后只接受第一份文件第三行的票价原句。cost 优先显示核账值，包括零费用，缺少用量时保留未知状态。

## 异常与验证

断线、超时、取消或无关回执均停止本轮，留待核账，不自动重发。[m30.test.mjs](../../tests/m30.test.mjs) 使用受控 HTTP 验证逐项确认、错误引用、无额度、失败响应和独立报告。真实供应商计费另验。

## 跨层回归

- [共享状态和交接](../../docs/architecture/domain.md) · [domain-layers.test.mjs](../../tests/domain-layers.test.mjs)
- [服务入口和协议](../../docs/architecture/gateway.md) · [gateway-layers.test.mjs](../../tests/gateway-layers.test.mjs)
- [传输与凭据](../../docs/architecture/transport.md) · [transport-layers.test.mjs](../../tests/transport-layers.test.mjs)

## 0.75.0 模型检查与员工偏好

固定测试票据登记员工轮次，预留和发送时都省略个人风格。单票查询至多返回指定回执，避免拉取其他任务历史。

[实现](../../shared/domain/quality/modelCheck.ts) · [设计](../../docs/architecture/ledger-performance.md) · [m30.test.mjs](../../tests/m30.test.mjs) · [模型轮询](../../frontend/infrastructure/transport/models.ts)
