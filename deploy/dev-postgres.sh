#!/bin/sh
set -eu
umask 077
cd "$(dirname "$0")/.."
root=$(pwd -P)
dir="$root/.consors/pg-dev"
secrets="$dir/secrets"
# Different checkouts must not share a volume, even on the same Docker host.
project="consors-pg-dev-$(printf '%s' "$root" | cksum | cut -d' ' -f1)"
compose() {
  docker compose --env-file /dev/null -p "$project" -f deploy/compose.dev.yaml "$@"
}

case "${1:-}" in
  pg-up|dev-pg|pg-test|pg-shell|pg-stop) ;;
  *) echo '请使用 make pg-up、dev-pg、pg-test、pg-shell 或 pg-stop。' >&2; exit 2 ;;
esac
host=${DOCKER_HOST:-}
if [ -n "${DOCKER_CONTEXT:-}" ] || [ -z "$host" ]; then
  host=$(docker context inspect --format '{{.Endpoints.docker.Host}}')
fi
case "$host" in
  unix://*|npipe://*) ;;
  *) echo '请先选择本机 Docker 上下文。' >&2; exit 1 ;;
esac
if [ "$1" = pg-stop ]; then
  compose stop database
  exit 0
fi
docker version --format '{{.Server.Version}}' >/dev/null
mkdir -p "$dir/office"
if [ ! -d "$secrets" ]; then
  mkdir "$secrets"
  for key in admin database; do
    openssl rand -hex 32 > "$secrets/$key"
    # The container's postgres user needs read access inside the private directory.
    chmod 0444 "$secrets/$key"
  done
fi
for key in admin database; do
  if [ ! -f "$secrets/$key" ] || [ -L "$secrets/$key" ] ||
      [ "$(wc -c < "$secrets/$key")" -ne 65 ] || ! grep -Eq '^[0-9a-f]{64}$' "$secrets/$key"; then
    echo '开发库密码文件不完整，请检查原密码备份。' >&2
    exit 1
  fi
done
compose up -d --wait --wait-timeout 90 database
case "$1" in
  pg-up) echo 'PostgreSQL · 127.0.0.1:55432 · consors_app · consors' ;;
  pg-shell) compose exec database psql -X -U consors_app -d consors ;;
  pg-test)
    # Read the password after starting the clean shell. Never put it in argv.
    exec env -i PATH="$PATH" sh -ec '
      password=$(cat .consors/pg-dev/secrets/database)
      export CONSORS_TEST_DATABASE_URL="postgresql://consors_app:$password@127.0.0.1:55432/consors_test"
      exec node scripts/test-module.mjs tests/storage.test.mjs "^M79[.]5 PG"
    '
    ;;
  dev-pg)
    # Both Node entry points load .env.local relative to the working directory.
    cd "$dir/office"
    exec env -i PATH="$PATH" CONSORS_PORT=4499 CONSORS_API_PORT=4498 \
      CONSORS_STORAGE=postgres CONSORS_DATABASE_URL=postgresql://consors_app@127.0.0.1:55432/consors \
      CONSORS_DATABASE_PASSWORD_FILE="$secrets/database" node "$root/scripts/develop.mjs"
    ;;
esac
