# M116 桌面分发与更新服务 · 技术设计

## 职责与边界

桌面下载站服务于首次安装和已启用更新的桌面客户端。没有员工身份、公司存档、模型密钥或授权接口。站点独立于本机 API、同步站、网页和离线版，客户端沿用 M115 检查偏好、系统签名校验、安装确认、备份和任务保护。产品版本由项目元数据决定，构建号单独递增。

## 入口与依赖

[构建入口](../../scripts/build-desktop.mjs)在原生系统完成平台签名，Mac 的 [候选目录](../../scripts/desktop-signing.mjs)在镜像签名公证后生成。[签署工具](../../scripts/sign-desktop-update.mjs)从标准输入读取离线密钥。分发站只使用 Node 标准库与项目契约，无运行时 npm 安装。入口在[装配模块](../../backend/src/bootstrap/distribution.ts)，[部署参数](../../deploy/distribution.env.example)只含公开配置，TLS 在独立反向代理终止。

## 数据与接口

- [签名规则](../../backend/src/modules/distribution/protocol.ts)复用 M115 的 Ed25519 和[清单](../../backend/src/infrastructure/updates/manifest.ts)。分发凭据另签固定用途、发布者、原始更新清单的 Base64、首次安装文件的大小和 SHA-256。更新清单约束应用、版本、平台、有效期、包摘要和 HTTPS 目录。安装器和更新包各不超过 256 MiB，外层凭据不超过 8 KiB。两层都做字段、长度和签名校验。
- [控制器](../../backend/src/http/distribution.ts)只开放固定目录内的 GET 与 HEAD。空路径渲染[下载页](../../frontend/distribution.html)，readyz 展示可用状态与过期时间，SHA256SUMS 汇总当前制品。文件路径由已核验版本推导，支持单段字节范围。查询参数、未知路径和写入均拒绝。无用户参数回显、Cookie、外部脚本、客户端上传或业务访问日志。
- 两个平台各一个当前凭据，最多同时处理 16 个请求，最多 64 条连接。请求头限时 10 秒，收请求 15 秒，空闲 30 秒，传输总时长 180 秒，退出等待最多 15 秒。异常断开关闭文件句柄。[站外复核](../../backend/src/infrastructure/updates/probe.ts)串行读回每份清单与每个安装文件，单次限时 120 秒，不接受重定向。

## 关键流程与设计取舍

[分发服务](../../backend/src/modules/distribution/service.ts)注入文件仓库及时间。通过本机 CLI 明确选择平台和候选目录。[文件仓库](../../backend/src/infrastructure/updates/distribution-files.ts)使用独占目录锁和同卷暂存，文件复制后校验，按固定名无覆盖落盘，最后原子替换当前凭据。只对历史版本比较使用其签发时间，过期不降低版本下界。相同版本只能用同一批文件延长有效期。失败不切换，孤立文件不会被公开，重试时重新核验。停发标记独立于新版本，恢复时须重新验证。

站点每次核对凭据与文件身份。首次或变更时计算文件摘要，同一身份的并发请求共享一次校验。普通文件、单链接、设备、inode、变化时间、修改时间、大小和签名摘要共同约束缓存。校验和下载使用打开的文件描述符。签名机、离线密钥保管人和拥有写权限的发布者属于信任边界。服务进程只读，不能代替系统签名审查。保留旧包供审计与恢复，不自动删除。清理、密钥轮换和停发限制见[操作说明](../../docs/M116.md)。

## 异常与验证

[分发集成](../../tests/desktop-distribution.test.mjs)用合成包测试签名、发布、下载、范围请求、过期及异常。[桌面协议](../../tests/desktop-updates.test.mjs)复验原客户端路径。[Mac 自检](../../tests/desktop-mac.test.mjs)和 [Windows 安装](../../tests/desktop-windows.test.mjs)核对宿主。正式验证需要真实平台身份和独立站点，见[验收记录](../../docs/acceptance/M116-M116.md)。
