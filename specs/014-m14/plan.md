# M14 技能市场 · 技术设计

## 职责与边界

CEO 先安装技能，再按员工授权。内置工具处理本机文字，导入的指令文件仅供拼装文本。外部网页、应用和 MCP 调用必须先核对目标及本次参数。

## 入口与依赖

[SkillsPanel.tsx](../../frontend/modules/tools/views/SkillsPanel.tsx) 负责安装、授权、发送预览与结果转交。M13 通过 authorizedLocalTools 获取可调用的本地子集。M32 [local-adapters.ts](../../backend/src/modules/tools/local-adapters.ts) 提供本机适配器和入参检查。

## 数据与接口

[正文提取](../../shared/domain/tools/skills.ts) 中的 HTML 路径依赖 Document。网页用惰性模板解析，不把输入节点挂入当前页面，缺少文档环境时拒绝解析。

[skills.ts](../../shared/domain/tools/skills.ts) 用 Definition 区分工具类型。公司 M14Data 保存安装项、授权公司和员工编号，以及最近 24 条执行摘要。setGrant 调整名单，authorize 在使用前检查在职身份、授权归属和必要权限。

## 关键流程与设计取舍

授权安装后可在原入口派工时再次选择纯文字工具，详见[M69 授权规则](../069-m69/plan.md)。会议行动清单按原始行号识别同一行中用逗号分隔的多条周计划。手动操作与员工调用共用转换逻辑，分别保留面板摘要和工作单审计。

[registry.ts](../../backend/src/modules/tools/registry.ts) 的 handleTools 从服务配置生成目录。prepare 将公司、员工、连接配置、工具和参数绑定到两分钟有效的一次性确认。run 在发起调用前消费确认，MCP 重新核对工具名单和参数说明。

## 异常与验证

拒绝未配置目标、过期确认、参数替换及重放。中断后需核查外部结果。[m14.test.mjs](../../tests/m14.test.mjs) 用受控响应验证 JSON、SSE、授权撤销和同源网关。

## 跨层回归

- [共享状态和交接](../../docs/architecture/domain.md) · [domain-layers.test.mjs](../../tests/domain-layers.test.mjs)

## 0.79.0 工具传输资源回收

[接入层](../../backend/src/modules/tools/registry.ts)在异常类型、超限、MCP 会话无效及取消时主动舍弃响应，及时释放锁、计时器和监听器。保留一次性授权与外部结果不明时的核对要求。见[补丁记录](../../docs/architecture/tool-stream-cleanup.md)和[异常流测试](../../tests/tool-stream-cleanup.test.mjs)。

### 面板与公司助手共用工具运行步骤

技能市场面板和公司助手原先各写一遍工具运行：指令技能的提示词拼装与长度检查、连接器的 JSON 参数解析、请求组装、准备与执行、网页结果转纯文本、交付文件核对。现在这些步骤由[工具运行](../../frontend/modules/tools/application/toolRun.ts)提供，两边只保留各自的确认流程：面板先准备并展示确认、再次点击才执行；助手在预览阶段准备，用户确认后执行。准备得到的一次性随机数仍只能用于同一请求的一次执行。此前只有助手核对交付文件的编号、名称和摘要，现在面板也会核对，格式不符时报错而不是展示路径。复验：`m14`、`m32`、`business-resources`、`m46`、`m55`、`goals-resources`、`tool-revisions`、`m24`、`m21` 各自单独运行。

### 线上验收

内置工具名称和编号取自已注册的本机清单。安装连接器、员工授权、指令更新和回退分别使用连接器、已安装项或上一版的编号。验收启动本项目的真实本机适配器，绑定临时端口和临时交付目录，拒绝外接配置。通过对话探测、安装、授权和执行后核对收据、脱敏正文与归档文件的摘要。指令版本更新须保留前一版，回退后核对内容和授权。
