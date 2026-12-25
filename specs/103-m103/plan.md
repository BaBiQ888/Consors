# M103 统一能力目录与配置

## 职责与边界

我想给任何在岗员工安排职责，配置工作模型和适合岗位的工具。基础能力、可信内置文字工具、已装技能、插件及 MCP 共用标识。模型只能选已有连接，不接触密钥。

## 入口与依赖

接入[业务入口](../../frontend/modules/employees/application/companyTools.ts)。依赖 M8、M14、M33、M55、M69、M83、M102，按[分阶段计划](../../docs/roadmap/M101-M110.md)集成。

## 数据与接口

检索实际工具、查看依赖、选择模型并配置个人能力。命令只处理发起公司内已核准的对象，结果回到发起上下文。

capability_list 从基础权限、[文字工具和技能](../../shared/domain/tools/skills.ts)、[公司插件](../../frontend/modules/tools/application/plugins.ts)及已安装 MCP 动态组合目录。capability_inspect 返回员工的模型别名、连接可用性、独立开关、扩展资格与持续选用状态。只给模型名称、编号与条件，不传连接密钥、技能正文或插件实现。沙箱连接不进入通用授权。

capability_install 仅接受可信本地定义。capability_set 可在开启时安装，核对定义和依赖，插件依赖必须对同一员工生效。employee_update 只接受已有模型别名、跟随公司或仅本地。旧 Profile 缺少 chat、autonomous 时沿用 draft_markdown。分别改动后独立校验，模型聊天、写稿、即时接单与周期授权各走原执行入口。

## 关键流程与设计取舍

A181 可检查员工实际授权、配置与依赖，未安装或不存在的能力不得虚报可用。保留现有入口，先让工具和原入口共用业务规则，再调整可见菜单。

## 异常与验证

A182 能安装白名单内置项，分配现有扩展及模型，拒绝未知参数、无效依赖和不可用连接。模块验证见[用例](../../tests/company-capabilities.test.mjs)，验收状态见[记录](../../docs/acceptance/M101-M110.md)。
