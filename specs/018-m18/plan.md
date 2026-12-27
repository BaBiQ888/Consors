# M18 专业办公 · 技术设计

## 职责与边界

本机编辑文档、工作簿和演示文稿，导出当前内容并支持重新读入。公司存档保留版本和批注。文件往返以正文、表格及幻灯片内容为准，复杂样式和宏不在保留范围内。

## 入口与依赖

[DocumentsPanel.tsx](../../frontend/modules/projects/views/DocumentsPanel.tsx) 可从工作单及 M4 [review.ts](../../shared/domain/projects/review.ts) 的当前项目版本取材，将正文和待处理批注交给 M16。人员离岗时由 M17 移交未结批注。

## 数据与接口

压缩包与 XML 在浏览器读取。[表格解析](../../shared/domain/projects/tabular.ts) 共享分隔符处理和行列形状检查，供其他只读表格的任务复用。

[documents.ts](../../shared/domain/projects/documents.ts) 以 Content 区分三类内容。DeskFile 持有版本和批注。saveRevision 核对期望版本数，恢复历史稿时追加新版并记录父版本。addNote 关联版本与审阅人，toggleNote 切换处理状态。

## 关键流程与设计取舍

[documentsRead.ts](../../frontend/modules/projects/application/documentsRead.ts) 的 readFile 读取受限的压缩包部件及内部关系，忽略外部资源。calculate 只重算五种区域聚合函数。[documentsWrite.ts](../../shared/domain/projects/documentsWrite.ts) 的 writeOffice 生成 Office 文件及公式缓存。演示标题内换行写为段内换行，避免重读时把第二行移入正文。

## 异常与验证

版本冲突拒绝覆盖，循环依赖和越界引用显示错误。[m18.test.mjs](../../tests/m18.test.mjs) 校验三类文件的 XML、内部链接、内容往返、公式及批注转交。

## 0.75.0 旋转附件导出

提交编码后立即清空旋转用的临时画布尺寸，过期回调不能触发下载或覆盖新状态。

[实现](../../frontend/modules/projects/views/usePngDownload.ts) · [设计](../../docs/architecture/cover-export.md) · [cover-export.test.mjs](../../tests/cover-export.test.mjs)

## 本机复验

写出内联文本时转义形如 `_xHHHH_` 的字面序列，包括共享下划线的重叠序列。读取共享及内联文本时仅还原一次下划线转义。数值和公式沿用工作簿规则。 [验证记录](../../docs/acceptance/local-follow-up.md)

公司助手按当前标题片段筛选本公司文件，保留同名项和实时版本，不暴露正文。省略标题仍列出全部文件。材料清单保持独立。读取、批注、修订、转交和会议按编号与版本再次核对。导入附件和创建文稿各用对应入口。派给员工时由本机装载所选版本原文，验收分别核对接单、发出的版本和员工交付。恢复旧版保留后续历史。

### 复制工作单

材料清单和公司工单查询共用同一个本地任务标识。复制时也接受办公交付目录给出的带版本标识，仅在本公司仍有对应已验收稿且稿次相同的情况下读取。过期版本不会自动改用新稿。操作建独立文档，原稿和验收状态不变。
