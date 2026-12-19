# M5 值班回执分页与 M29 协作顺序

[持续运行](../../specs/005-m05/plan.md) · [后台团队](../../specs/029-m29/plan.md) · [账本同步](ledger-performance.md) · [分页用例](../../tests/ledger-history.test.mjs)

## 谁可以读什么

秘书简报的「历史回执」供当前公司查阅。页面通过[独立请求](../../frontend/infrastructure/transport/dutyHistory.ts)访问同源 `POST /api/duty`，沿用页面凭据和客户端身份。请求只接受 `client`、`company`、`action`、`view`、`limit` 和 `cursor`。前四项必填。首屏可使用以下参数，示例中的身份只用于说明格式。

```json
{
  "client": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "company": "studio",
  "action": "sync",
  "view": "history",
  "limit": 20
}
```

[值班入口](../../backend/src/modules/workforce/application/duty.ts)校验身份后直接进入[历史查询](../../backend/src/modules/workforce/application/history.ts)。写命令、确认收件、待收编号及同步版本字段均会得到 HTTP 400。查询不改变整账版本、已有授权、预算或未收交付。空公司返回 `{"jobs":[],"nextCursor":null}`。

## 响应字段与大小

每页仅返回 `jobs` 和 `nextCursor`。各条摘要的字段与[前端读取约定](../../frontend/modules/platform/application/briefing.ts)一致。

| 字段 | 用途 |
| --- | --- |
| `id`、`status`、`updated` | 回执编号、执行状态、最后更新时间。已提前停止的任务可能只有这三个字段 |
| `owner`、`target`、`kind` | 可选的员工和业务目标编号、任务类别。名称由当前公司的页面解析 |
| `called`、`reserved` | 模型调用时间和是否仍占用预算。无调用时可能没有时间 |
| `actual`、`estimate`、`reserveUSD` | 实际、估算和预留金额，单位为微美元。保留实际金额零元，估算或预留为 null 时表示未知 |

摘要不返回回执消息、模型名称、模型用量明细、交付物、员工偏好、供应商凭据或账本版本。五个标识类字段都限于 64 个 ASCII 字符，五个时间或金额字段为非负安全整数或允许的空值，预留状态为布尔值。即使包含全部字段、最长游标和 JSON 标点，50 条摘要的响应体也不超过 64 KiB。通过字段白名单与最大条数限定大小，避免为计量重复序列化响应。

## 翻页与更新

- 服务端从最近入队的任务向前读取。下一页原样传入上一页的 `nextCursor`。返回值为 `null` 表示已到末页。首屏省略 `cursor`，每页默认 20 条，接受 1 至 50 的整数，末页可少于指定条数。
- 游标至多 108 个 ASCII 字符。服务端用当前连接的临时密钥、公司空间和末条编号计算签名。服务无须保留每个访客的翻页状态，也不向调用方暴露跨公司的全库行号。客户端把游标视为不透明字符串，不能用它代替页面凭据。服务重启、游标被改动、跨客户端或公司、对应回执已删除，均返回 HTTP 400，刷新第一页即可重新获取。
- 新任务从刷新后的第一页出现。更新旧回执的补账金额或执行状态不会移动其入队位置。跨页期间状态和金额以各次查询时为准。历史浏览不提供某一时刻的账务快照，不能按浏览页累加费用。预算、审批、核账和导出仍使用原有同步路径。
- 页面只保留本页摘要及有界的返回路径。更换公司、离开历史或翻页时中止旧请求，并忽略迟到的响应。旧服务若忽略 `view` 返回整账，页面拒绝将其作为历史页使用。升级或回退时保持前后端版本匹配。

## 查询与写入代价

[SQLite 账本](../../backend/src/modules/workforce/persistence/ledger.ts)用 `runs(space,id)` 复合主键定位上一页的末行。后续查询按 `space = ? AND rowid < ?` 访问既有 `duty_history(space)` 索引。SQLite 普通表的二级索引包含 rowid，可按倒序直接定位。首屏单独准备查询，避免用可空条件影响范围定位。一次最多读取请求条数加一行，额外一行仅用于判断是否还有后续页。只读编号与回执列，逐条构造摘要。票据、检查点、交付正文和授权绑定列均不参与查询。

[团队更新](../../backend/src/modules/workforce/application/teams.ts)曾经替换同号回执，SQLite 会给新行分配新位置，使尚未读取的记录跳至已读页。现在按空间和回执编号冲突更新原行。预算更新触发器在原事务内减去旧值并加上新值，预留转调用、估价转实账时均只计一次。已存在的旧记录保留升级时的相对顺序。无需迁移表或为翻页重复创建索引。

分页仅限制历史浏览的请求和响应开销。原有整账首次同步、失效回退、浏览器存档和启动时预算汇总仍受历史规模影响。不会自动删除历史回执或压缩数据库文件。

## 验证

按[项目规范](../../agent.md)分别执行以下专项。使用独立临时数据库、合成公司和受控模型响应。样本只覆盖本机读写和协议，未验证长时间真实供应商负载。

| 变更范围 | 单独执行的命令 | 重点 |
| --- | --- | --- |
| M5 查询 | `node --test --test-concurrency=1 --test-name-pattern='^M5 ' tests/ledger-history.test.mjs` | 旧账本查询计划、响应体积、只读、插入与补账、跨空间和重启、字节上限 |
| M29 团队 | `node --test --test-concurrency=1 --test-name-pattern='^M29 ' tests/ledger-history.test.mjs` | 团队回执更新的位置、额度预留、调用、估价和零元实账 |

2026-12-19 由主 Agent 按上表分两次运行，M5 通过 4 项，M29 通过 1 项。向本公司写入 20,000 条历史和 1 条带待收交付的回执，另在不同空间写入一条记录。使用网关请求处理器直接提交 HTTP 请求，默认返回 20 条摘要，响应正文 2,883 字节。含最大宽度字段的 50 条摘要和 108 字符游标也通过 64 KiB 上限断言。续页的 SQLite 查询计划为 `SEARCH runs USING INDEX duty_history (space=? AND rowid<?)`，无需临时排序。上述字节数与样本字段有关，不代表首次整账同步的响应大小。
