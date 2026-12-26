# M4 交付与经验 · 技术设计

## 职责与边界

管理团队稿件的批注、修订、比较、指定版本批准与恢复。批准仅归档，正文与封面由用户下载。部门经验只保存 CEO 确认的开头写法，普通 Markdown 交付采用独立的文件版本记录。

## 入口与依赖

[ProjectFiles.tsx](../../frontend/modules/projects/views/ProjectFiles.tsx) 从 M3 项目读取正文和封面，用 [diff.ts](../../shared/domain/projects/diff.ts) 的 `compareLines` 比较两个版本。返工交给 [revisions.ts](../../frontend/modules/projects/application/revisions.ts) 的 `RevisionQueue`，可复用 M5 后台和 M8 编辑个人设置。

## 数据与接口

[浏览器派发](../../frontend/modules/platform/application/dispatch.ts) 负责发起执行。[共享交接规则](../../shared/application/dispatch.ts) 根据项目检查点和交付结果更新任务归属，供前台及后台回收使用。

[review.ts](../../shared/domain/projects/review.ts) 将 `Review` 挂在项目上，`Version` 保存父版本、正文与封面号，`Feedback` 记录修改要求。`Preference` 存在公司内，按编辑部门生效，并引用来源项目和批准版本。

## 关键流程与设计取舍

交付文件与目标项目复用正文预览。只读文件默认预览，待审文件默认编辑。预览按表头、分隔行和列数识别管道表格，代码围栏内保留文字。结束围栏须独占一行、符号相同且长度不短于起始围栏。正文、单元格和链接均作为文本显示。逐行批注模式保留源行定位。预览不改写保存、验收和下载使用的 Markdown。

`appendVersion` 从选中的父稿追加新版本，标题不变时沿用原封面。`approve` 记录实际选中的版本，`restoreVersion` 将旧稿作为新稿送审。`remember` 替换当前偏好，`revoke` 保留历史出处，仅影响今后立项。

## 异常与验证

返工未结束时不能批准，原团队有人离岗时不能直接恢复。[review.test.mjs](../../tests/review.test.mjs) 覆盖分支、标题变更、旧稿恢复和偏好撤销。[interface.test.mjs](../../tests/interface.test.mjs) 核对正文内容和封面标题、版本及下载回调。2026-12-19 已用 Chrome 下载批准版封面并独立解码。

## 跨层回归

- [前端外壳](../../docs/architecture/frontend-shell.md) · [shell-layers.test.mjs](../../tests/shell-layers.test.mjs)
- [共享状态和交接](../../docs/architecture/domain.md) · [domain-layers.test.mjs](../../tests/domain-layers.test.mjs)

## 0.74.0 执行与资源约束

返工沿用编辑的长期会话，批注、版本及授权只属于本次工作。用户手工修改不占用员工，封面交给设计师自己的会话。

[实现](../../frontend/modules/projects/views/RevisionForm.tsx) · [设计与恢复](../../docs/architecture/unified-sessions.md) · [session-ui.test.mjs](../../tests/session-ui.test.mjs)

## 0.75.0 批准版封面

下载取批准正文对应的封面版本。切换版本时废弃过期回调，空结果、异常和超时允许重试。Chrome 下载的 V1 封面与批准正文 V2 同标题。

[实现](../../frontend/modules/projects/views/usePngDownload.ts) · [设计](../../docs/architecture/cover-export.md) · [cover-export.test.mjs](../../tests/cover-export.test.mjs) · [实测样本](../../docs/acceptance/session-075.md)

## 与 M76 工作状态的关系

返工草稿保留当前批注，可再选目标行。派工不自动修改项目稿，也不触发返工提交。见[统一设计](../076-m76/plan.md)、[实现](../../frontend/modules/projects/views/RevisionForm.tsx)与[复验用例](../../tests/work-transfer.test.mjs)。

## 普通交付版本

[文件规则](../../shared/domain/projects/fileVersions.ts)以任务和尝试编号定位文件，旧正文按需视作 V1。修改时核对父版本、正文和版本数，过期草稿拒绝覆盖。批准前保留已发布正文，恢复复制历史正文为待审版本。归档索引用原交稿识别已采用文件。公司存档校验版本关系、内容和容量。[阅读器](../../frontend/modules/employees/views/DeliveryReader.tsx)复用逐行比较，历史随公司保存。[用例](../../tests/file-versions.test.mjs) · [回退](../../docs/acceptance/office-follow-up.md)
