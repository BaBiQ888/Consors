# M55 插件中心 · 技术设计

## 职责与边界

允许用户安装第三方声明式文本处理清单，按版本批准权限，逐次同意读取所选文本。插件只能组合 SDK 支持的操作，不能提交任意代码。

## 入口与依赖

[PluginsPanel.tsx](../../frontend/modules/tools/views/PluginsPanel.tsx) 接收 M53 转来的正文。作者通过 [m55-sdk.mjs](../../shared/plugins/m55-sdk.mjs) 的 definePlugin 定义清单与示例。用户核对输出后，在权限范围内下载或转交 M56。

## 数据与接口

[plugins.ts](../../frontend/modules/tools/application/plugins.ts) 的 openPluginCenter 按公司读取安装快照并返回 PluginCenter。每条记录保存清单和状态。inspect 比较版本及新增权限，confirm 写入安装或升级结果，change 负责停用、启用、撤权和移除。

## 关键流程与设计取舍

清单须通过结构、能力及示例检查，拒绝直接导入低版和同版本内容替换。[M83](../../docs/architecture/tool-install.md) 支持从留存的上一版复核回退，换版清空可用员工名单。authorize 绑定选定的文本，返回只能执行一次的函数。结果的 release 再读当前存储并核对下载或转交权限。材料、结果及运行授权均不随安装记录保存。

## 异常与验证

其他窗口撤权或升级会使先前的执行许可和结果失效。存储损坏时阻止加载。[m55.test.mjs](../../tests/m55.test.mjs) 验证 SDK 自检、第三方导入、逐次授权、禁止重放、撤权和超长交接。

隔离实测按本次导出的声明生成只变更补丁版本的合成附件。更新、回退和停用后读取浏览器实际保存的插件版本与状态。清理前在已有正常安装的隔离资料中加入一条格式受损的输入，核对插件中心自行识别隔离，清理后保留正常安装。验收不得填入安装结果、插件编号、工具决定或隔离标记。
