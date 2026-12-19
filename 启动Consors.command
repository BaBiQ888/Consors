#!/bin/zsh -l
cd "${0:A:h}" || exit 1
if ! command -v node >/dev/null; then
  echo '请先安装 Node.js 22.13 或更高版本。双击 Consors.html 也可直接体验离线版。'
  exit 1
fi
exec node backend/start.mjs --open
