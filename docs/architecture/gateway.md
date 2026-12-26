# HTTP 网关设计

## 范围与数据归属

网关负责在本机兼容模式、本机值班模式和独立同步站之间选择可用入口，把浏览器、工作节点、支付回调的输入交给对应业务。员工任务、额度、云端账号、节点租约和支付事件由各自的服务持久化。网关在进程内记录本轮直接生成和临时市集验收的占用状态。每个监听器另行管理在途请求数和字节预留，具体限额、连接中断与回收验证见[服务端资源与并发设计](./service-resources.md)。重启前应等待请求完成。

[组合入口](../../backend/src/http/gateway.ts) 装配本次启用的服务、传输函数和本机验收函数，同时向旧调用者保留配置、页面、模型及 HTTP 导出。[模型装配入口](../../backend/src/generation.ts)将[生成策略](../../backend/src/application/generation-policy.ts)和供应商组合，值班服务只接收注入的生成函数。前端引用 [同源接口表](../../shared/contracts/api.ts)，不读取供应商配置。

## 模块与依赖

```mermaid
flowchart TD
  socket["Node HTTP 监听器"] --> limit["路径检查与字节限制"]
  limit --> protocol["协议处理"]
  protocol --> entry{"入口"}
  entry -->|GET| session["公开会话"]
  session --> dto["JSON 响应"]
  session --> renderer["前端页面渲染"]
  entry -->|POST| guard["身份与命令校验"]
  guard --> dispatch["已装配的业务用例"]
  dispatch --> local["工具、值班与员工服务"]
  dispatch --> cloud["同步、节点和支付服务"]
  dispatch --> model["生成策略与权限"]
  model --> provider["供应商传输"]
```


| 模块 | 最小输入 | 责任及输出 |
| --- | --- | --- |
| [节点监听](../../backend/src/http/listener.ts) | Node HTTP 请求、运行模式、请求处理器 | 拦截未知原始路径和超长字节流，连接中断时传递取消信号。把请求交给 Fetch 标准处理器，写回状态、响应头和正文 |
| [路由策略](../../backend/src/http/routes.ts) | 同源接口表、已装配的服务 | 统一声明入口、身份类别、字节上限及启用条件。监听器和直接调用共用同一上限 |
| [协议处理](../../backend/src/http/handler.ts) | Request、路由表、用例 | 校验来源及授权、[限制原始字节](../../backend/src/http/body.ts)、解析命令、映射业务错误为受限响应。支付回调交付完整原始字节 |
| [页面输出](../../backend/src/http/page.ts) | 离线页面、当前模式的公开信息 | 为同源页面写入能力标识、短期令牌和模型目的地。隐藏供应商密钥及租户路径 |
| [命令分发](../../backend/src/application/command-handlers.ts) | 业务命令、连接取消信号、注入的服务 | 将命令交给值班、同步、工具和执行服务。由[适配器装配入口](../../backend/src/actions.ts)按需载入工具模块，直接生成具有单请求互斥 |
| [生成用例](../../backend/src/application/generation-policy.ts) | 员工、授权范围、原文与目标、模型配置 | 校验直接请求，选择获准模型和工具，整理任务内容与系统指令。与后台值班共用输入编码和费用估算依据 |
| [启动配置](../../backend/src/providers/settings.ts) | 服务端环境变量 | 解析端口、模型路由与单价，生成本次页面令牌。仅启动阶段读取 |
| [本机连接](../../backend/src/application/model-connections.ts) | 同源页面令牌、配置版本和人工确认 | 管理环境配置以外的协议和连接，只回传摘要，常规 SQLite 模式变更时轮换页面令牌。见 [M33](../../specs/033-m33/plan.md) |
| [模型传输](../../backend/src/providers/chat-completions.ts) | 固定路由、已授权消息、工具声明及传输函数 | 处理请求超时、供应商返回格式、工具选择、Token 计量和结果不明状态。该层不决定员工权限 |

## 路由、权限与字节预算

配置了离线页面的进程通过 [共享渲染器](../../shared/contracts/session.ts) 将公开会话写入 HTML。以空页面参数 null 启动的 API 进程只返回同一份公开会话 JSON，供前端进程通过受控的同源入口使用。两者均禁止缓存，调用方不得记录此凭据。

仅首页接受 GET，其他入口要求 POST。以下行按共享接口名称索引。普通页面必须携带同源 Host、Origin、当前页面令牌和 JSON 内容类型。工作节点和支付回调显式拒绝页面令牌及浏览器来源标头，两者分别由节点服务鉴权和支付服务验签。独立同步站即使误注入本机服务，也不开放本机接口或其页面能力标识。混合配置不颁发页面凭据，防止 M31 把有本机服务的实例判作合格的独立站。

| 入口 | 开放范围 | 上限 |
| --- | --- | ---: |
| generate | 本机未装配值班服务（兼容入口，见下文） | 160000 字节 |
| duty、tools、browser、apps、embeddings、recipe、runtime | 本机已装配值班服务 | 160000 字节 |
| harness | 本机值班且具备自主员工服务 | 1 MiB |
| desktop | 本机值班 | 2 MiB |
| market | 本机值班 | 1 KiB |
| dynamic、workspace | 本机值班 | 512 KiB |
| cloud | 已装配同步服务 | 17 MiB |
| worker、webhook | 对应的同步服务方法可用 | 256 KiB |

## 兼容入口与退役条件

官方入口都会装配值班服务：Web 双进程、组合启动、工具版、桌面端和 Docker 均经 [services](../../backend/src/bootstrap/services.ts) 装配，独立同步站在注册本机命令前返回。所以直连生成 `generate` 在正式运行中不会注册，页面也不再请求它：单文件版的模型任务直接提示改用本机服务或资料摘录，有本机服务时模型任务一律进入值班队列。

保留它只为两类调用方：一是自行组装网关、不传值班服务的嵌入方，经 [actions](../../backend/src/application/actions.ts) 与 [generation](../../backend/src/application/generation.ts) 两个兼容出口引用；二是[网关测试](../../tests/gateway.test.mjs)，用它检验来源、会话、字节上限和上游错误映射。根目录的 [generation.ts](../../backend/src/generation.ts) 与 [actions.ts](../../backend/src/actions.ts) 是装配文件，要引用供应商和工具适配器，按分层规则不能移进 application。

满足以下两条后一并删除直连路由、DirectGenerationService、directGenerator 和两个兼容出口：网关安全用例改用值班路由覆盖同样的来源、会话、上限与错误映射；版本记录提前一个版本说明嵌入方改为传入值班服务。

## 用例追踪与失败处理

1. 本机兼容模式收到生成请求后，先检查页面授权和任务字段。模型路由来自服务配置，外部输入不能覆盖地址、密钥或权限。等待读取请求体时可能已有另一请求先行，进入生成用例前再次核对互斥状态，完成或异常时释放。并发直接生成返回 409，同步操作可以继续。
2. 本机值班模式关闭直接生成接口。页面提交工作单时由持久化服务记录预算与派发结果。供应商传输失败时保留结果不明标志，不在网关重发。拒答、截断或非获准的工具返回失败，已取得的用量仍交业务层核对。
3. 独立同步站将节点命令和回调原文分开处理。HTTP 层只检查签名头是否存在与长度，签名真实性、幂等及入账由支付服务负责。错误响应不回显支付原文、节点凭据或服务堆栈。
4. 服务关闭、路由缺失或方法不符返回 404。页面授权失效返回 403。超出上限的请求在读流阶段即停止，返回 413。解析失败不调用任何外部服务。

## 验证与变更

[分层回归](../../tests/gateway-layers.test.mjs) 使用随机回环端口，比对直接调用与真实 HTTP 的授权、字节预算、回调原文、并发与取消。现有 [模型与浏览器边界回归](../../tests/gateway.test.mjs) 同时保留。模型响应、节点和商户均由本地替身提供，真实供应商扣费和商户回调需单独联调。

可在仓库根目录执行 `node --test --test-concurrency=1 tests/gateway-layers.test.mjs`，检查接口、会话和独立站识别。

新增接口要更新共享路径、路由策略与业务分发，核对运行模式、授权类别、输入上限、负责持久化的服务和拒绝路径。变更未修改存档结构、账本格式或服务启动参数。回退时先停止当前服务，再使用与原数据兼容的上一版本运行包，结果不明的外部调用需人工核对。
