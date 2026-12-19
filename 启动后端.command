#!/bin/zsh -l
cd "${0:A:h}" || exit 1
exec node backend/start.mjs --api-only
