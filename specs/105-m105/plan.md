# M105 知识、记忆与资料访问

## 职责与边界

公司助手按用户要求管理共享资料的读者、适用项目和有效期。获准员工根据每轮目标和观察自己决定是否检索。普通员工、个人记忆、插件和检索结果均不能授权。复制员工不复制会话与读者资格。个人记忆只按另行确认的本人引用进入工作单，知识工具不读取个人记忆或浏览器知识正文。

## 入口与依赖

- [公司助手契约](../../shared/contracts/company-assistant.ts)声明 knowledge_list 与 knowledge_manage。[知识工具](../../frontend/modules/employees/application/companyKnowledge.ts)复用[管理员入口](../../frontend/modules/knowledge/views/ServerLibrary.tsx)的回环限制、项目版本和本人会话。凭据由当前对话中的独立输入提供，操作预览、模型观察和回执均不带凭据。
- [管理用例](../../backend/src/modules/knowledge/application/operator.ts)验证独立管理员身份、服务空间、公司及读者会话。[目录](../../backend/src/modules/knowledge/application/catalog.ts)核对版本、期限、项目与限额。[只读检索](../../backend/src/modules/employees/application/knowledge-tools.ts)沿用 M98 的逐轮证据复核。依赖 M79、M90、M98、M104。

## 数据与接口

[知识库 SQLite](../../backend/src/modules/knowledge/adapters/sqlite.ts)在 sources 增加 expires，取 Unix 毫秒，0 表示长期。只读兼容 9801，首次写入在立即事务中加列并切换至 9802，失败回滚。读者索引按空间、公司、员工和会话筛选，再通过资料主键复核项目编号、来源版本和到期时间。版本核对、替换读者和更新期限一次提交，旧服务拒绝新库。升级前停服备份独立知识库。回退时先关闭知识检索，恢复原服务和备份，重新核对所有授权和撤销记录后再启用。

目录按偏移量每页最多传递 32 条元数据。[即时派工](../../frontend/modules/employees/application/companyOrders.ts)另行核对本单私人记忆目录。模型仅见资料编号、标题、短版本、读者名、范围、期限和授权状态。每份最多 16 名读者、4096 字及 48 行。put 收录或替换全文，grant 只替换读者和范围，revoke 清空读者并保留原文，delete 删除。部门按当前在岗名单展开，员工须有原文核查、模型和有效会话。任一读者不合格就拒绝整批。授予资料访问和批准派工分别核对。

## 关键流程与设计取舍

1. 助手按需查目录或提出操作。页面保留待确认命令，展示资料、完整读者、项目和期限。提交前检查连接、公司、读者与来源快照。任一详情变动均需重新核对。每次服务调用超时十秒，已发未明确认的命令只能查目录核实。
2. 目标项目使用 team 来源及 goalProjectVersion，正文返工使用 revision 来源和当前版本。两者按 M81 的公司、来源、编号、版本组合计算摘要，不接受模型自填项目版本。员工只能在相同项目和版本读取项目限定知识。
3. 员工工具按会话、权限、授权有效期和任务来源出现。保存出处时只记资料编号、版本和位置。检索、引用定位、下一轮准备和采用结果前重新校验。修改授权即换版本，撤权或到期后旧引用失效。已经发送至模型或写进交付的内容无法撤回。

## 异常与验证

A185、A186 见[助手与真实本机知识服务的合成用例](../../tests/company-knowledge.test.mjs)，覆盖范围、期限、跨项目与换版隔离、撤权、凭据变化和旧库迁移。相邻的[员工检索和管理回归](../../tests/knowledge.test.mjs)覆盖在途撤权、会话隔离、管理入口和原文保护。证据与未覆盖环境见[验收记录](../../docs/acceptance/M101-M110.md)。
