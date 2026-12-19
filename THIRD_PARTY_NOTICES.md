# 第三方来源与声明

Consors 自有代码的项目级许可证尚未选定。此页记录随仓库和构建物提供的第三方材料。维护者在对外分发前还需核对项目及素材授权。

| 组成 | 来源与版本 | 声明位置 |
| --- | --- | --- |
| 本地 Pi 运行子集 | @earendil-works/pi-agent-core 和 pi-ai 0.80.3 | [来源及本地适配](vendor/pi/README.md)、[MIT 原文](vendor/pi/LICENSE) |
| 浏览器运行子集 | playwright-core 1.62.1 | [LICENSE](vendor/playwright-core/LICENSE)、[NOTICE](vendor/playwright-core/NOTICE)、[其他声明](vendor/playwright-core/ThirdPartyNotices.txt)、[逐文件摘要](vendor/playwright-checksums.json) |
| React、React DOM、scheduler、Three.js、fflate、TypeBox | npm 包及固定版本见 [package-lock.json](package-lock.json) | 随使用这些依赖的构建物嵌入许可原文 |
| Lucide React 图标 | npm 包 lucide-react，含 Feather 来源部分 | 网页内嵌该包的完整许可声明 |

[构建脚本](scripts/build-meta.mjs)从本机已安装依赖及仓库读取原文，保留现有版权与许可标记。[发布脚本](scripts/release.mjs)校验浏览器子集并随适用包保留相关声明。源码构建依赖见 [package.json](package.json)。更新第三方组件时同步核对来源、固定版本、适配差异、上游声明及校验值，禁止仅为绕过检查改写摘要。
