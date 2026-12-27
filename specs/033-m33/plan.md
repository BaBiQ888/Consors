# M33 多模型路由 · 技术设计

## 职责与边界

员工按公开别名选择后续请求的模型，页面可比较同一组 Token 的价格并核对目的地。切换只修改员工偏好，不重发历史材料，不接管暂停中的订单。
[生成策略](../../backend/src/application/generation-policy.ts)负责授权和工具选择。[组装入口](../../backend/src/generation.ts)注入模型路由与传输，旧入口仍导出相同的生成函数。

## 入口与依赖

[ModelsPanel.tsx](../../frontend/modules/employees/views/ModelsPanel.tsx) 读取员工配置和最近回执。M30 模型验收与 M29 后台团队均通过 [gateway.ts](../../backend/src/http/gateway.ts) 选择已配置模型，服务端负责实际连接与密钥使用。

## 数据与接口

[models.ts](../../shared/domain/employees/models.ts) 的 ModelRoute 仅含别名、模型、目的站和单价。quote 按输入输出分别计价，economical 排除未知报价和指定的失败别名。[model-routes.ts](../../backend/src/providers/model-routes.ts) 使用 readRoutes 解析服务配置，routeFor 查找精确路由，publicRoutes 移除路径与凭据。

实现分层见[generation.ts](../../backend/src/generation.ts)（装配文件，[application/generation.ts](../../backend/src/application/generation.ts) 只是兼容出口）、[settings.ts](../../backend/src/providers/settings.ts)、[chat-completions.ts](../../backend/src/providers/chat-completions.ts)。

## 协议与本机连接

[协议清单和地址规则](../../shared/contracts/model-protocols.ts)由页面与后端共用。选择协议后按模型 ID 和 Base URL 生成实际资源地址，保留代理路径，仅官方源省略版本时补版本。拒绝未知协议、携带认证信息的 URL、查询串、片段、非回环 HTTP 与不匹配的末尾资源。业务命令只能选别名，不能写地址、请求头或凭据。

[连接表单](../../frontend/modules/employees/views/ModelConnections.tsx)通过[同源传输](../../frontend/infrastructure/transport/models.ts)访问 `POST /api/model-connections`。只向本机服务注册，沿用页面令牌及同源校验，限制 16 KiB。`list` 只读脱敏摘要，`save`、`prices`、`default`、`remove` 需要用户确认和当前版本。应用层[合并连接](../../backend/src/application/model-connections.ts)，环境别名只读，首个本机连接补空缺默认值，合计 24 项。列表只在进入配置时加载，不随账本轮询。单服务进程内串行替换，版本不提供跨进程文件锁。

`list` 的 `priceUpdates: true` 声明单独修改单价的能力。`prices` 只接受操作名、当前版本、确认标记、本机别名和一对有效报价或 `null`。服务端按别名合并原私有记录，复用配置校验、写入、令牌轮换和重启逻辑。拒绝修改环境连接、未知别名和附带其他字段的命令。历史账单保持原值，新请求重新核对价格和授权。[单价测试](../../tests/connection-prices.test.mjs)覆盖原子保存与隔离。

完整编辑不回填原路径或密钥。页面向用户指出阻塞勾选的字段，填写或清除后撤销本次确认。已存在密钥时须重新输入或明确选择移除。旧服务不声明单价更新能力，页面保留完整编辑并提示升级，不将缺少凭据的改价操作降级为整条覆盖。见[保存复验](../../docs/acceptance/model-connections.md#保存连接与修改单价)。

[本机文件](../../backend/src/infrastructure/storage/model-connections.ts)最多 192 KiB，拒绝链接、外部所有者及过宽权限，0600 临时文件写完同步后同目录替换。只保存本机追加项，写入失败不修改运行态。密钥明文保存在启动目录，配置只适合可信的本机单用户。数据库无变更，业务备份不含此文件。默认 SQLite 服务同步替换路由表并轮换页面令牌，读取请求体后再次检查令牌。独立工作进程或开放应用使用启动快照，提示重启后生效。`CONSORS_MODEL_SETUP=off` 可停用并跳过读取。

[后端协议转换](../../backend/src/providers/protocols.ts)按服务端选择生成鉴权头、非流式单轮文本和工具声明，把原生输出、截断和用量交给原有平台校验。普通生成和[员工决策](../../backend/src/modules/employees/adapters/decision-model.ts)复用该层。不同协议保留各自的认证与响应格式，不探测、不降级、不自动重试。新增协议需扩展共享协议清单、资源规则、后端编码及解码和对应契约测试。禁止将可执行模板放进用户配置。

变更时按员工工单、周期任务和后台队列各自的绑定复核别名、服务地址、协议、上游模型、密钥和单价。已发送的请求使用原报价结算，后续轮次授权失效时停止。评测的专有缓存参数只对 Chat 路由开放。

## 关键流程与设计取舍

approvalKey 绑定公司、人员、原配置、目标路由和回执状态，switchModel 二次核对。新路由未指定密钥时不继承默认凭据，同一服务下的多个模型可共享密钥，跨站误配相同凭据须在启动时阻止。

## 异常与验证

仅本地员工、忙碌成员、已失效授权和不可用别名均不能直接切换。[m33.test.mjs](../../tests/m33.test.mjs) 用两套回环 HTTP 服务核对密钥隔离、报价、故障切换、后台分工和变更后队列失效。

[协议矩阵](../../tests/model-protocols.test.mjs)覆盖五类原生请求、回执、计量和异常。[连接联调](../../tests/model-connections.test.mjs)通过表单、独立本机 API、模拟上游和 SQLite 核对首配、令牌变更、员工决策及账本。[验收与回退](../../docs/acceptance/model-connections.md)。

### 后端连接错误

[传输适配器](../../backend/src/providers/response.ts)识别连接被拒、域名解析、证书校验和连接超时。只传递分类，[应用层](../../backend/src/application/model-provider.ts)给出固定提示。错误文本、主机、代理地址和凭据不进入回执。HTTP 响应、主动取消、平台时限和未知错误沿用旧规则。连接失败不能推断费用，保留已登记的请求和人工核账入口。见[断线恢复复验](../../docs/acceptance/model-connections.md#连接失败与恢复)。

## 跨层回归

- [服务入口和协议](../../docs/architecture/gateway.md) · [gateway-layers.test.mjs](../../tests/gateway-layers.test.mjs)
- [传输与凭据](../../docs/architecture/transport.md) · [transport-layers.test.mjs](../../tests/transport-layers.test.mjs)

## 模型适配器迁移

[应用层](../../backend/src/application/model-provider.ts)声明 ModelProvider，持有旧直连入口的互斥状态。模型别名与授权仍由原生成用例准备。供应商传输负责请求格式、工具白名单与用量解析，[响应读取](../../backend/src/providers/response.ts)在 90 秒期限内复用[字节与结构限制](../../shared/contracts/bytes.ts)。[HTTP 请求体](../../backend/src/http/body.ts)复用同一字节读取方法，保留原始字节。模型不可用、返回内容无效或结果不明时不自动改用其他服务。

[适配器契约测试](../../tests/model-provider.test.mjs)在进程内替换供应商与传输，覆盖互斥、异常、终止、拒绝未知工具、响应结构及目标隔离。[网关](../../tests/gateway.test.mjs)和[资源用例](../../tests/service-resources.test.mjs)核对原调用与清理语义。[独立运行测试](../../tests/split.test.mjs)只使用后端 ESM 与运行依赖。进程内验证不能代替真实端口。见[验收记录](../../docs/acceptance/backend-typescript.md)。

## macOS 独立 API 的进程归属

[维护入口](../../scripts/macos-api.mjs)把现有 `--api-only` 入口交给当前图形登录会话管理，应用层仍从同一工作目录读取连接、SQLite 和授权状态。作业标识由后端入口、规范化工作目录和端口共同决定。私有描述文件放在该工作目录的 `.consors/` 内，环境字段仅写 API 端口。进程由 launchd 保活并限制启动频率，不需要后台轮询或无界日志。前端不负责启动后端。

接管现有进程须由操作者显式指定 PID。先核对所属用户、目录、命令和端口，用独立空库完成一次启停，再复核身份并请求原服务正常退出。查询失败或无法确认身份时保留原服务。启动检查核对作业路径、监听 PID 和本机会话，读取上限 256 KiB，不记录凭据。服务重启后页面重新获取授权，恢复中的未知模型调用继续待核对。无新增表、索引或外部接口。停用和回退见[操作说明](../../docs/guides/macos-api.md)，验证见[常驻服务测试](../../tests/macos-api.test.mjs)与[验收记录](../../docs/acceptance/macos-api.md)。

## 模型中心的布局与统一切换

页面只有三块：全公司模型、给某位员工单独指定、模型连接。查看不发起模型请求，预算按钮直达「预算与用量」。2026-12-27 去掉了单次请求比价与 Token 估算、两处核对勾选框、主页面的环境变量说明和「查看员工模型与预算」入口；单价在每个模型上直接显示。

- **全公司模型**：每个模型显示目的地、单价和在用人数。选中后确认一次，[统一规则](../../shared/domain/employees/models.ts)把所有能调用模型的员工固定到该模型，跳过仅限本地和有进行中任务的员工并点名。之后在服务端允许时把它设为本机默认模型，使总经理、公司助手和新员工跟随；默认模型影响本机所有公司，切换会令本公司排队或等待额度的任务需要重新派，确认卡会写明。服务端拒绝或需要重启时如实说明默认模型未变。设了金额上限而模型无单价时提示调用会被拒绝。员工先于默认值改动，因此默认值切换失败也不会有人跟随一个没变的默认。
- **单独指定**：选员工和模型后点保存，沿用 approvalKey 防止旧页面覆盖。仅限本地、后台任务未结束或账本未同步时不能改。最近一次请求失败时说明没有自动重发。
- **模型连接**：列表常显，添加或修改时才出现表单。协议切换自动填官方地址；改协议或地址会清空已输入的密钥。修改时 [keep](../../backend/src/application/model-connections.ts) 让留空的地址和密钥沿用原值：原密钥只对同一来源沿用，空白密钥不会删除原密钥，也不会跟随新的服务商；服务不回显地址或密钥。旧服务未声明 keepUpdates 时仍须重填。名称与单价收在「更多设置」。保存与移除都由按钮直接确认，移除在原行再确认一次。

参见[统一切换与单独指定](../../tests/m33.test.mjs)、[连接表单与沿用](../../tests/model-connections.test.mjs)和[预算导航](../../tests/entry-private.test.mjs)。

## 公司助手对话回执

模型连接保存、切换默认、删除和改价都核对新版本与目标别名。按操作验证脱敏后的协议、模型、来源、密钥有无及报价，保留本人密钥授权。旧清单或回执不符时中止续办。见[回执复验](../../tests/goal-receipts.test.mjs)和[逐项验收与限制](../../docs/acceptance/M110-dialogs.md)。

## 区分额度耗尽

生成请求收到 403 时，仅读取不超过 8 KiB 的错误 JSON。仅明确的免费额度耗尽返回固定的额度提示，其他 403 仍显示未授权。不上送错误原文，不自动付费、重试或换模型。通过[错误分类检查](../../tests/online-guards.test.mjs)核对顶层和嵌套提示、普通拒绝、超长正文及敏感信息隔离。见[线上现象与复验边界](../../docs/acceptance/M110-online.md)。

## Gemini 的业务字段与配额

在生成请求时，适配器把业务执行参数声明为有上限的键值列表。返回时检查唯一字段名、非空文本及长度，再序列化给既有校验器。保留旧对象字符串，其他模型和非业务工具沿用原协议。不能解析的生成保留用量。拒绝消息只提取配额时段，日限额优先，不显示上游正文。服务不自动切换供应商或重发业务。路由估价回传输入及输出词元数，没有可比较的单价时说明无法估算，保留空报价。

用 `tests/online-guards.test.mjs` 核对字段边界和拒绝提示，再按[线上记录](../../docs/acceptance/M110-online.md)指定独立连接。回退适配器与提示后重建服务即可，无密钥迁移。
