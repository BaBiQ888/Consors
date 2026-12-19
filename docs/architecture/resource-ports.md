# M79.5 后端临时资源接口

## 使用场景与边界

同一服务中的两个公司可以使用相同的员工编号和任务编号。平台按已验证的客户端与公司生成空间，再指定员工，分别交给员工可用的缓存、唤醒队列、向量检索和对象暂存接口。切换公司或员工需要重新取得接口。调用者不能从请求体指定身份。每次执行前仍需核验工作版本、权限及预算。

[装配入口](../../backend/src/infrastructure/ports/index.ts)提供四个独立的异步接口，可逐项更换实现。[默认实现](../../backend/src/infrastructure/ports/in-process.ts)只在当前进程短期保留数据。关闭进程即清空。平台继续通过原有账本记录工作、费用和待核对操作，[员工记忆](memory-store.md)与[工作区文件](../../backend/src/modules/tools/workspace-store.ts)继续使用各自的持久化路径。此模块不决定员工的动作，也不会自动重放任何模型或插件调用。

## 接入与替换

调用 `openResourcePorts({ adapters, clock })`，用 `scope({ space, owner })` 取得一名员工的端口。每个操作接收一个参数对象，可带 `signal`。适配器收到冻结的身份和独立的参数对象。身份由服务注入，不从模型或浏览器接收。服务持有适配器的生命周期，`close()` 同步取消在途工作并释放所有本地资源。外部适配器应在自己的连接池中限制排队、处理超时和关闭，禁止绕过取消信号继续提交。

| 端口 | 场景 | 未来可选适配器 |
| --- | --- | --- |
| cache | 具名短文本，失效后回源核实 | Redis |
| queue | 传递可重查的内部工作编号与版本，工作执行前回查账本 | BullMQ |
| vectors | 在本次获准的编号内按同一模型与维度检索 | pgvector |
| objects | 暂存小块二进制内容，按内容摘要索引 | S3 兼容存储 |

远程实现需分别验证租户隔离、配额、原子写入、取消、故障恢复和清理。当前仅提供接口与本机实现。升级时无需迁移临时数据。回退前停止生产新消息，从持久化账本确认未完成的工作，切回旧入口后重新生成必要的缓存。

## 调用契约

```js
const resources = openResourcePorts()
try {
  const { queue } = resources.scope({ space, owner })
  await queue.offer({ id: wakeId, revision, ttlMs: 300_000 })
  const lease = await queue.claim({ leaseMs: 5000 })
  if (lease) {
    // 在现有会话调度器内重新核对状态与授权，仅登记可幂等的唤醒。
    await recordWakeIfCurrent(lease.id, lease.revision)
    await queue.complete({ id: lease.id, token: lease.token })
  }
} finally {
  resources.close()
}
```

`adapters` 按端口名接收已准备好的对象，例如 `{ cache: myCache }`。实现下表的方法和同步 `close()`。操作方法的第一个参数为冻结的 `{ space, owner }`，第二个参数为下表所列字段及取消信号。返回值可直接给出或通过 Promise 交付。缺省端口使用本机实现，显式传入不完整的对象会拒绝装配。只有成功装配后才转交关闭责任。

| 端口 | 操作与输入字段 | 返回和约束 |
| --- | --- | --- |
| cache | put(id, value, ttlMs)、get(id)、remove(id) | 写入成功为 true，读取文本或 undefined，删除返回是否命中。文本最多 8 KiB |
| objects | put(bytes, ttlMs)、get(id)、remove(id) | 写入 1 B 至 256 KiB 的 Uint8Array。入口复制字节并把 SHA-256 作为附加 id 传给适配器，返回相同 id。读取校验摘要后返回副本或 undefined，删除返回是否命中 |
| vectors | put(id, model, vector, ttlMs)、search(model, vector, allowed, limit)、remove(id) | 入口归一化 1 至 4096 维的非零向量。写入成功为 true，删除返回是否命中。检索只返回 `{ id, score }` 数组。允许编号最多 64 个，按余弦相似度降序，默认取 6 条，最多 10 条 |
| queue | offer(id, revision, ttlMs)、claim(leaseMs)、complete(id, token)、cancel(id, revision) | 返回消息状态、唯一租约或 undefined、完成是否成功、取消是否成功。租约字段为 id、revision、token、until。时间戳单位为毫秒 |

### 授权与重放

- `space` 使用平台提供的客户端与公司联合标识。员工、模型、工作版本和资源标识为 1 至 128 个 UTF-16 单元的非空白字符串，禁止控制字符。模型标识应带版本。缓存或向量 id 应绑定资料版本。授权撤回后，调用者须先移除相应读取权限，再清除失效资源。
- 检索按当次授权的编号逐一查找。同编号仍需限定空间与员工。只对模型和维度一致的向量计算分数。入口拒绝越权编号、重复、超限或非有限分数。业务读取正文前必须复核授权。接口不替用户授予记忆或文档访问权。
- 唤醒以空间、员工和事件编号去重。同一有效期内，重复提交同一版本只返回状态，换版本会冲突。每人同时至多一个有效租约，按入队顺序领取。租约最长 60 秒，且不能超过消息有效期。过期后可重新领取，连续三次超时进入 expired。完成或取消后进入 done 或 cancelled。其他状态为 queued 和 leased。终态在原始有效期内保留，失效令牌不能完成。超过有效期或进程重启时，业务幂等性仍由持久化记录保证。
- 对象在本员工范围内按内容去重，重复写入重设 TTL。相同内容共享一个暂存槽位，删除会同时使该范围内全部相同引用失效。调用者负责文档版本、引用关系和最终交付，暂存只适合可重建的小对象。

### 资源与异常

每端口最多 256 条、每公司空间最多 64 条。下表的字节数为有效载荷预算，不含 JS 对象、索引和运行时开销。写入检查替换后的净用量。超额拒绝写入，保留原值。TTL 必须为 1 毫秒到 24 小时的整数。单键读取按需回收，写入扫描本端口至多 256 条并释放失效内容。空闲时失效资源可留到下次访问或关闭，服务不创建后台计时器。

| 有效载荷 | 每空间 | 每端口总量 |
| --- | ---: | ---: |
| 缓存文本 UTF-8 字节 | 256 KiB | 1 MiB |
| 唤醒编号与版本 UTF-8 字节 | 32 KiB | 128 KiB |
| 向量按每维 8 B 计 | 1 MiB | 4 MiB |
| 二进制对象 | 2 MiB | 8 MiB |

每实例最多同时处理 32 个请求，超额立即拒绝。异步等待默认为 5 秒，可通过装配参数 `timeoutMs` 配置为 1 至 60,000 毫秒。超时会发送取消信号并结束本次等待。无响应的适配器仍占用名额直到返回，避免堆积更多后台请求。接口在转交前和收到回执后检查取消信号，适配器负责执行期间及时响应。取消产生 AbortError，已提交的操作仍需按编号确认。其他错误码包含 invalid、capacity、conflict、closed 和 unavailable。关闭取消未决操作，使旧引用失效，并逐个通知适配器清理。

[契约回归](../../tests/resource-ports.test.mjs)覆盖隔离、过期释放、容量、失效租约、对象副本、模型与资料过滤、替换适配器、迟到响应和关闭。单独运行 `make test FILE=tests/resource-ports.test.mjs`。
