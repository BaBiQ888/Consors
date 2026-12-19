# M32 工具与应用 · 技术设计

## 职责与边界

本机按需启动行动项核查、Markdown 归档和全天日历文件生成。核查只读取提交的文字。归档写到服务所在电脑，日历不添加参会人、提醒或发送动作。

## 入口与依赖

M14 [技能市场](../../frontend/modules/tools/views/SkillsPanel.tsx) 读取连接、安装工具并按员工授权。[registry.ts](../../backend/src/modules/tools/registry.ts) 的 handleTools 负责目录协商、参数确认和执行。核查转归档只预填材料，要求同一员工拥有归档权并重新确认。

## 数据与接口

[local-adapters.ts](../../backend/src/modules/tools/local-adapters.ts) 的 startAdapters 建立回环端点，每个端点使用独立临时令牌。checkAdapterInput 校验字段、长度和日期。prepare 产生两分钟内有效的一次性 nonce，绑定公司、人员、工具、参数和配置。run 校验后消耗它。

## 关键流程与设计取舍

deliver 按公司摘要分目录，通过内容摘要定位文件。已有归档应先验明正文再复用，首次提交用临时文件和硬链接原子发布，并发遇到同名文件时校验内容后返回重复回执。calendar 转义正文，按 UTF-8 字节折行。

## 异常与验证

参数或目录模式变化、凭据失效与原文件被改写均不能静默继续。[m32.test.mjs](../../tests/m32.test.mjs) 用本机 HTTP 和临时目录验证二次授权、并发及重启去重、哈希、闰日和日历无收件人。

## 跨层回归

- [服务入口和协议](../../docs/architecture/gateway.md) · [gateway-layers.test.mjs](../../tests/gateway-layers.test.mjs)
- [传输与凭据](../../docs/architecture/transport.md) · [transport-layers.test.mjs](../../tests/transport-layers.test.mjs)

## 0.79.0 工具传输资源回收

[接入层](../../backend/src/modules/tools/registry.ts)在异常类型、超限、MCP 会话无效及取消时主动舍弃响应，及时释放锁、计时器和监听器。保留一次性授权与外部结果不明时的核对要求。见[补丁记录](../../docs/architecture/tool-stream-cleanup.md)和[异常流测试](../../tests/tool-stream-cleanup.test.mjs)。
