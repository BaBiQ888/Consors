# 组织协作与计费的事务边界

适用 M22、M31、M40–M42、M59–M61。组织属于同步站登录账号。公司快照、游戏内订阅和员工编号都不能赋予组织权限。交付成功、账单计量以及支付回执各有自己的判定依据。

## 入口和责任

| 入口 | 接收及返回 | 依赖与边界 |
| --- | --- | --- |
| [同步站](../../backend/src/modules/organization/station.ts) | 会话、公司存档、协作和企业命令 | 组装数据库与应用服务，验证会话后传入账号，关闭时停止任务计时器 |
| [企业服务](../../backend/src/modules/organization/enterprise.ts) | 企业命令与登录身份 | 组织服务提供当前权限，调度服务报告交付，账本仅接受内部计量。节点与回调各走独立入口 |
| [组织](../../backend/src/modules/organization/tenants.ts) | 组织、邀请、部门与成员 | 以组织版本拒绝陈旧写入，成员变更和失效任务清理共用事务 |
| [调度](../../backend/src/modules/organization/workers.ts) | 派单、节点密钥、领取和交付 | 仅接受预定义文本规则。每个节点同一时刻最多持一份有效租约 |
| [订阅](../../backend/src/modules/organization/billing.ts) | 试算、周期用量、结账与回执 | 只有所有者、财务能操作账单。前端无权自报用量或声明付款成功 |

## 分层依赖

模块根目录的 station、enterprise、tenants、workers、jobs、hub、collaboration 是各子域的装配文件，负责打开数据库并组合应用服务。`application/` 下的同名文件只有一两行，转发这些装配文件，保留给测试和随包脚本的旧导入路径，不含业务逻辑。新代码直接引用模块根目录的装配文件。

- 领域层定义角色能力、组织事件、调度操作、租约判定与套餐规则。纯业务计算无需网络或数据库。
- 应用层按命令协调用户会话、快照读写、组织成员、任务领取、计费和回调，显式注入时钟、仓储与支付端口。
- 持久化层管理 SQLite 表、索引、事务、按组织隔离的查询和条件更新。所有服务复用同一个数据库连接，保持已有表名与字段。
- 支付适配层负责签名、价格核验、结账链接、远端请求及数据转换。网络交互只在本地事务之外执行。测试注入受控的传输函数。

### 代码索引

| 范围 | 领域与应用 | 存储和外部适配 |
| --- | --- | --- |
| 会话与快照 | [会话](../../backend/src/modules/organization/application/sessions.ts)、[公司存档](../../backend/src/modules/organization/application/snapshots.ts)、[存档边界](../../backend/src/modules/organization/domain/snapshot.ts) | [站点建库](../../backend/src/modules/organization/persistence/station.ts)、[会话仓储](../../backend/src/modules/organization/persistence/session-store.ts)、[快照与历史](../../backend/src/modules/organization/persistence/snapshot-store.ts) |
| 组织与审计 | [授权策略](../../backend/src/modules/organization/domain/membership.ts)、[成员用例](../../backend/src/modules/organization/application/membership.ts) | [成员仓储](../../backend/src/modules/organization/persistence/membership-store.ts) |
| 节点与任务 | [租约和执行规则](../../backend/src/modules/organization/domain/dispatch.ts)、[调度用例](../../backend/src/modules/organization/application/dispatch.ts) | [节点与队列](../../backend/src/modules/organization/persistence/queue-store.ts)、[事务与保存点](../../backend/src/modules/organization/persistence/transaction.ts) |
| 订阅与计量 | [套餐规则](../../backend/src/modules/organization/domain/billing.ts)、[账单操作](../../backend/src/modules/organization/application/billing.ts)、[回调对账](../../backend/src/modules/organization/application/payment-events.ts) | [账本仓储](../../backend/src/modules/organization/persistence/ledger-store.ts)、[支付适配](../../backend/src/modules/organization/adapters/stripe.ts) |

## 跨模块不变量

1. 登录账号来自通过验证的会话。节点通过密钥摘要反查所属组织，回调通过验签后的订单号或订阅号关联账本。三类身份互不替代。
2. 组织内按派单人和请求编号进行去重。同号不同正文拒绝，不同组织允许同号。撤销角色时同步清理节点和任务，即刻恢复身份也不能复活旧授权。
3. 节点领取后，服务端保留租约摘要。过期或撤销后可被同组织的新节点接管。旧租约不能交稿。服务端重算正文，首次交付、用量及审计一并提交或回滚。重复回执不多计量。
4. 订阅操作要求当前版本和明确批准。用量报价锁定本批事件，超时重试沿用事件编号与幂等键。已结束周期和超过重试窗口的事件留待人工核对。每次访问支付平台前后复查会话和角色。
5. 支付回调按原始字节验签并查当前订阅，写入前再次核对组织版本与事件编号。订单、客户、订阅或发票不匹配时整笔回滚。

## 故障处理与决策

- 同一服务实例中，同一组织已有待确认账单写操作时，并发写入收到 409。其他组织可继续操作，账单读取也不会阻塞。进程重启和跨进程的重试仍依赖持久化事件编号与支付平台幂等键。站点不会在等待支付响应时长期占用 SQLite 写锁。
- 过期结账回调将订单清理和事件编号写入放在同一事务。写入失败时保留原订单供下次验证，重复通知不再修改版本。停站后请求、节点和回调入口统一返回 503。
- 跨组织交付、并发用量确认、事件写入失败回滚、关闭站点和独立领域规则均见[分层回归](../../tests/organization-layers.test.mjs)。

## 兼容与复验

保持命令名、错误码、响应、节点协议、数据库结构与计量单位不变。服务升级前停止写入并备份数据库，回退时使用兼容版本及对应备份。回执未知的请求必须先核账，避免重放。

从源码根目录执行以下回归，测试使用临时站点、合成资料与受控支付响应，不接触真实商户。

```sh
node --test --test-concurrency=1 tests/organization-layers.test.mjs
```

本轮另用临时数据库在 0.72.1 创建组织、派单和领取，改用分层版本接管过期租约并交付，再由 0.72.1 重开验证用量只增加一次。前后 SQLite 表与索引定义一致。

A41、A50、A59 的实体跨机接续和 A80 的测试商户核账仍须在相应环境复验。
