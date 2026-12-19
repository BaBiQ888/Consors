# M100 开放平台 SDK 2.0、多应用授权与开发者生态

[需求](spec.md) · [使用和迁移](../../docs/M100.md) · [验收](../../docs/acceptance/M100-M100.md)

## 职责与边界

受信任的本机应用可以独立获得一名员工的有限操作权。应用只提交目标、证据和用户决定。动作选择由原员工根据当前工单作出，不开放模型路由、私有记忆、知识库、工具注册、公司快照或代批能力。

## 入口与依赖

[SDK](../../sdk/consors.mjs) 区分 v1 和 v2，使用同一有界传输与错误映射。[路由](../../backend/src/http/routes.ts)和[监听器](../../backend/src/http/listener.ts)限制字节与认证头，[网关](../../backend/src/http/handler.ts)先验证机器身份再读正文。[服务装配](../../backend/src/bootstrap/services.ts)不把应用授权传给工具或数据库工作线程。

## 数据与接口

[配置读取](../../backend/src/bootstrap/open-apps.ts)只在启动和显式重载时打开本机私有文件，检查属主、权限和 128 KiB 上限，完成后立即关闭。[应用目录](../../backend/src/application/open-apps.ts)至多 16 个应用，仅保留令牌摘要。每个应用最多 64 个内存事件，工单代号使用进程随机密钥和应用名计算，避免记录原始标识。操作与回执复用 [v1 校验](../../backend/src/application/open-work.ts)，无新表、迁移或后台连接。

## 关键流程与设计取舍

1. 校验请求版本、应用与员工是否匹配令牌绑定，未授权操作在员工入口前拒绝。工具和员工权限由原平台复核。
2. [员工命令](../../backend/src/modules/employees/application/open-work.ts)按客户端、公司、应用、员工、外部单号计算原有根单键。协议版本不参与工单寻址。共享员工会话，应用不共享工单正文和版本。订阅使用按单增量读取，不建立事件积压队列。
3. [重载](../../backend/src/start.ts)先完整验证，随后原子替换授权集合。未变应用保留授权对象，变更应用旧请求在入队前及返回时复核。重载前已提交的写操作不自动撤销。审计窗口在同应用换密钥时保留，不承担持久账本职责。

## 异常与验证

故障关闭、回退与迁移步骤见操作说明。运行 [v2 模块测试](../../tests/open-apps.test.mjs)覆盖同号工单、共享会话、凭据轮换、真实进程热重载、坏配置与权限拒绝。用 [v1 HTTP](../../tests/open-api.test.mjs)、[SDK 联调](../../tests/sdk-integration.test.mjs)及[分离部署](../../tests/split.test.mjs)检查兼容、订阅中断和网页隔离。受控模型与回环服务不验证公网部署。
