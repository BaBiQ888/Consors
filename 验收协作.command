#!/bin/zsh -l
cd "${0:A:h}" || exit 1
if ! command -v node >/dev/null; then
  echo '请先安装 Node.js 22.13 或更高版本。'
  exit 1
fi
node scripts/check-collaboration.mjs
result=$?
if [[ -t 0 ]]; then
  read -r '?按回车键关闭窗口。'
fi
exit "$result"
