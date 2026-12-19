#!/bin/sh
set -eu

# Refuse to start an open station or silently fall back to the ephemeral directory.
[ "${CONSORS_STORAGE:-}" = postgres ] && [ "${CONSORS_CONTAINER:-}" = 1 ] || exit 1
CONSORS_CLOUD_INVITE="$(cat /run/secrets/consors_invite)"
case "$CONSORS_CLOUD_INVITE" in
  *[!0-9a-f]*) exit 1 ;;
esac
[ "${#CONSORS_CLOUD_INVITE}" -eq 64 ] || exit 1
export CONSORS_CLOUD_INVITE
exec node server/start.mjs --cloud
