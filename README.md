# Consors

Consors 是一款 AI 团队经营游戏。你在 3D 办公室里招聘员工、布置工位，既能私聊一位员工请他整理资料，也能让几位同事并行协作。收到稿件后，你可以逐行批注、退回修改或验收。

**书店开放日到底能约多少人？** 初稿写了 36 人，确认稿却写了 28 人。把记录交给团队，看看谁发现了分歧，谁接手复查，最终采用了哪条依据。

<p align="center">
  <img src="docs/assets/office-m24.png" width="480" alt="Consors 中的山雀编辑部，员工在各自的工位上工作">
</p>

## 试试第一单

在 Apple Silicon Mac 上可试用[自带本机服务的桌面版](docs/M111.md)，支持[导入 Web 公司和恢复本机工作区](docs/M112.md)、[菜单栏待办与文件另存](docs/M113.md)。[Windows 11 x64 本地试用包](docs/M114.md)提供系统托盘、后台工作和可选通知。两端的[签名和升级说明](docs/M115.md)列出了安装前检查与恢复方法。[分发与更新服务](docs/M116.md)可独立部署，当前试用包未配置在线更新。以下为 Web 版启动方法。

安装 Node.js 22.13 或更高版本。使用源码时，先在仓库根目录执行 `npm ci` 和 `npm run build`。完整运行包可直接解压使用。运行 `make dev`，没有 Make 时可用 `node scripts/develop.mjs`。

1. 打开[本机办公室](http://127.0.0.1:4399/)，[为员工接入模型并设置预算](docs/guides/models.md)。
2. 点「对话」，告诉[公司助手](docs/guides/company-assistant.md)「找一位能核对资料的员工，没有就招一位。核对书店开放日名额，初稿为 36 人，最新确认稿为 28 人。说明差异和采用依据。」
3. 核对派工内容和模型去向，确认执行。员工根据进展选择工具、找同事或提问。可以在对话中跟进，或在「工作」看进度、在「成果」核对交稿。右上角「…」保留原工作台和完整界面。

一次授权可能产生多次模型调用费用。你可以在工作进度中停止任务。

只想先逛逛办公室？下载并解压仓库后双击 [Consors.html](Consors.html) 即可离线体验。

[使用指南](docs/guides/start.md) · [文档目录](docs/README.md) · [版本记录](docs/history/versions.md) · [参与开发](CONTRIBUTING.md)
