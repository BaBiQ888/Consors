# M110 组织、办公空间和云服务接入检查

[公司助手业务目录](../../frontend/modules/employees/application/business/index.ts)通过 [组织操作](../../frontend/modules/employees/application/business/organization.ts)登记下列十二个工作台模块。业务编号和动作名用于维护与复验，用户只描述目标。每轮由助手按实际目录和最近回执选择下一步。

## 面板和工具逐项对照

| 工作台 | 此前未接入的业务 | 可调用的操作和实际落点 | 仍由本人或宿主负责 |
| --- | --- | --- | --- |
| M20 员工生活 | 生日偏好、生活日历、互动与默契 | [calendar、preferences、interact](../../frontend/modules/employees/application/business/orgOffice.ts)调用 [生活规则](../../shared/domain/office/social.ts)，按员工、场景和本地日期去重 | 日历依赖设备日期和农历支持 |
| M21 公司扩张 | 楼层、装修、来访、房间服务 | [list、add、rename、decorate、fit、remove、visit、leave、train、search、tools](../../frontend/modules/employees/application/business/orgOffice.ts)调用[楼层规则](../../shared/domain/office/expansion.ts)，培训写人事档案、机房复核当前能力、图书馆按访客授权查原文 | 关闭在用楼层和带人改建会被拒绝 |
| M22 云端同步 | 认证、设备、快照历史、合并、巡检和跨设备工作 | [status、station、register、login、logout、devices、disconnect、list、history、export、push、pull、merge、inspect、queue、cancel](../../frontend/modules/employees/application/business/orgCloud.ts)复用[同步站](../../frontend/modules/platform/application/cloud.ts)与[三方合并](../../frontend/modules/platform/application/sync.ts)。[handoffs、share、unshare、handoff、evidence、approve](../../frontend/modules/employees/application/business/orgDevices.ts)沿用[设备交接客户端](../../frontend/modules/platform/application/deviceWork.ts) | 登录用独立凭据栏，密码和邀请码不作为工具参数。查看交接单按需刷新，未在对话启动常驻轮询 |
| M23 公司间协作 | 双边需求、报价、签约、引用、返工验收、转存 | [list、post、quote、sign、close、grant、revoke、extract、deliver、deliverExtract、review、transfer、download](../../frontend/modules/employees/application/business/orgPartnership.ts)使用[双边账本](../../shared/domain/collaboration/partnerships.ts)和[工作区事务](../../frontend/modules/organization/application/expansion.ts)，仅已验收的最新稿可转为文档、个人知识或下载 | 操作依据当前公司身份，合同无真实付款，不能代另一家公司签约 |
| M24 员工与技能 | 现有自定义招聘、授权工具不等同于已有模板 | [list、hire、install](../../frontend/modules/employees/application/business/orgOffice.ts)调用[模板复核](../../shared/domain/organization/marketplace.ts)，保留工位、历史使用和离职检查 | 扩建需明确核准，安装不会同时授权 |
| M25 行业模板 | 按行业建立新公司、首单草稿、切换公司 | [list、create、switch](../../frontend/modules/employees/application/business/orgOffice.ts)复用[模板和首单](../../shared/domain/office/industries.ts)创建独立存档，首单示例可作为后续派工素材 | 新建不改变发起身份，不自动付费派工。切换按唯一全名另行确认，后续请求使用新公司会话 |
| M40 云端任务 | 同步站摘录队列与交稿 | [list、create、stop、delete、document、download](../../frontend/modules/employees/application/business/orgCollaboration.ts)使用[账号队列](../../backend/src/modules/organization/application/job-service.ts)，转文档、下载前重读交稿 | 调度依赖同步站在线。交稿回填用 M41 submitJob |
| M41 多人协作 | 发起、邀请、角色、分配、讨论和逐版交稿 | [list、inspect、create、join、decline、invite、cancelInvite、revoke、assign、comment、submit、approve、return、delete、extract、submitJob、document、download](../../frontend/modules/employees/application/business/orgCollaboration.ts)使用[站点协作服务](../../backend/src/modules/organization/application/collaboration-service.ts)，提交云任务稿要求原单和授权版本一致 | 邀请须由收件账号决定，批准前显示交付内容。原料、讨论与逐稿正文仅向本人返回，验收后仅发起人可转入文档 |
| M59 企业组织 | 企业账号角色、部门、成员、邀请、离开及审计 | [roles、list、inspect、select、create、department、editDepartment、removeDepartment、invite、update、revoke、cancel、leave、join、decline、audit](../../frontend/modules/employees/application/business/orgEnterprise.ts)由[组织服务](../../backend/src/modules/organization/application/membership.ts)按版本和当前角色授权 | 本机公司的管理权不能用于取得账号组织权限，审计导出使用匿名代号 |
| M60 分布式调度 | 节点、队列、本站处理、撤销、交付 | [list、register、revoke、submit、local、cancel、download](../../frontend/modules/employees/application/business/orgEnterprise.ts)经[调度服务](../../backend/src/modules/organization/application/dispatch.ts)执行原句摘录或两厅核算，下载支持 Markdown、Word、Excel | 可由本人确认下载一次性节点密钥，仅在可信节点安装运行。下载未保存时核对并撤销原节点 |
| M61 订阅与计费 | 组织月度用量、试算、结账、上报与取消 | [estimate、summary、export、checkout、sync、cancel](../../frontend/modules/employees/application/business/orgEnterprise.ts)使用[当前计费修订](../../backend/src/modules/organization/application/billing.ts)，试算注明示例，实际金额看服务回执 | 支付需本人在核对过的托管页面完成。浏览器有可能拦截新窗口或文件下载 |
| M62 Mac 客户端 | 宿主状态、通知、服务连接、检查更新与隐藏 | [status、notifications、test、service、update、hide](../../frontend/modules/employees/application/business/organization.ts)核对[原生接口](../../mac/Consors.swift)来源和版本，设置通知前复核开关状态 | 公司助手在 Mac 的本机服务窗口中请求逐次核准。仅内置离线页可读原生状态。普通浏览器无 Mac 权限，系统通知、下载及安装授权仍由本人完成 |

## Mac 上的使用条件

启动同版可信本机服务并配置公司模型，从 Mac 菜单连接本机服务。向此窗口中的公司助手描述“开启离线工作台未读提醒”“发送测试提醒”“检查签名更新”或“收起当前服务窗口”。确认助手预览后，Mac 会独立询问是否仅允许这次操作。请求只携带固定动作，未获受理回执时请先核对客户端。检查更新获受理不代表已下载或安装。

内置离线主窗口没有模型凭据，保留原生菜单和首次连接确认。本机服务窗口采用临时会话，不读取离线通知设置、公司存档或更新配置。普通浏览器、旧版和版本不一致的客户端无法发起系统操作。参见 [M62 设计](../../specs/062-m62/plan.md)。

## 读写和恢复

- 本机编辑在公司草稿执行，最终保存前仍需核对可写状态和当前版本。跨公司操作另在独立副本上检验，确认时重读双方共享合同，在一次工作区保存中完成。跨公司授权原文保留在委托方。
- 列表仅传所需字段。生活回忆按员工展示最近十条，模板历史最近二十次。多人协作每页二十项。云任务和合同受原服务及领域保留上限约束。云端快照沿用单份 8 MiB 限制。正文通过本人核准内容或文件传入，工作单及快照全文、设备绑定、会话、节点密钥、支付链接不写入模型观察。
- 同步站请求按原账号、同源服务和当前组织复核。单次服务操作限十五秒，Mac 离线桥单次响应限十秒，服务窗口另有本人核准对话框。停止或连接异常不会自动重发。云端冲突先查询当前版本，合并或拉取时仅创建新副本。外部操作成功后回退页面不会撤销其后果。
- 未增加数据库、存档字段、依赖或额外常驻任务。回退时恢复上一版前端、工具目录及对应服务构建，原工作台继续使用既有记录。若此前已建节点、已分享工单或已变更订阅，先核对原站记录及需要撤回的授权。

## 验证

按模块单独运行 `npm run test:module -- tests/business-organization.test.mjs`。[测试](../../tests/business-organization.test.mjs)使用合成公司、内存 SQLite 同步站和模拟原生桥和模拟客户端核准回执，覆盖模板、生活、来访、协作、预算计量和权限变化。未做实际支付、外部用户邀请、实体多设备授权、原生更新安装或长期跨网执行。整体结果和回退条件见[公司助手验收](../acceptance/M101-M110.md)。
