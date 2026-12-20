<!-- 由 scripts/specs.mjs 维护，请修改需求表、模块清单或验收表后重建。技术设计单独维护。 -->

# M96 浏览器自主操作、桌面控制与安全沙箱 · 验证任务

[需求规格](spec.md) · [技术设计](plan.md) · [总表](../README.md)

## 验证路径

遵守[分模块回归规范](../../agent.md)。按变更从下列文件中选择相关用例，一次只运行一个模块。构建按需单独执行。大型或跨模块文件须用 `--test-name-pattern` 指定场景。

在仓库根目录执行。将示例中的用例名和文件路径替换为本次复验范围。

```sh
node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs
```

- [tests/m96.test.mjs](../../tests/m96.test.mjs)
- [tests/chromium.test.mjs](../../tests/chromium.test.mjs)

## 逐项记录

### A162 匿名浏览与人工接管 · 本机通过

- [x] 核对本机行为。[模块测试](../../tests/m96.test.mjs)通过受控域名和浏览器端口核对同源、敏感输入框交还本人、取消及撤权时清理。[隔离复验](../../docs/acceptance/local-verification.md)用真实 Chrome 执行合成脚本，遇口令框先断开浏览器再请求本人接管，未传递正文或票据。
- 验证边界。仅合成登录页面，不执行真实登录
- [查看原始验收记录](../../docs/acceptance/M96-M96.md)

### A163 桌面与容器隔离 · 本机通过

- [x] 核对本机行为。[模块测试](../../tests/m96.test.mjs)通过临时目录核对文本隔离及同名保护，合成容器执行验证数字列、结果和清理请求。[隔离复验](../../docs/acceptance/local-verification.md)通过访达显示临时文件并拒绝覆盖，真实 Docker 只计算 10、23，返回 33 和 16.5 后无新增容器。
- 验证边界。仅本机文本文件及内置统计依赖
- [查看原始验收记录](../../docs/acceptance/M96-M96.md)

### A164 取消、撤权与不明回执 · 本机通过

- [x] 核对本机行为。[模块测试](../../tests/m96.test.mjs)覆盖受控取消、撤权、超时和关闭失败。对应流程会清理资源或暂停，旧确认不能复用。[隔离复验](../../docs/acceptance/local-verification.md)验证启动中取消后 Chrome 主进程退出，可再次打开，运行中的 Docker 容器中止后已移除且票据不能重用。
- 验证边界。撤权与超时通过受控驱动验证，未模拟宿主机掉电
- [查看原始验收记录](../../docs/acceptance/M96-M96.md)
