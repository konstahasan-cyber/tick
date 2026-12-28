#!/bin/sh
set -eu
cd "$(dirname "$0")"
umask 077
if [ -e .env ]; then echo "Файл .env уже существует. Существующие настройки сохранены."; exit 1; fi
if [ "$#" -ne 2 ]; then echo "Запуск: sh prepare.sh planner.example.org admin@example.org"; exit 1; fi
docker compose version >/dev/null
tmp=$(mktemp .env.new.XXXXXXXX)
trap 'unlink "$tmp"' EXIT
if command -v node >/dev/null 2>&1 && node -e 'process.exit(Number(process.versions.node.split(".")[0])>=18?0:1)'; then
  node scripts/prepare-server.mjs "$1" "$2" > "$tmp"
else
  docker run --rm --network none -i -v "$PWD/.env.example:/app/.env.example:ro" -w /app node:24.16.0-bookworm-slim node --input-type=module - "$1" "$2" < scripts/prepare-server.mjs > "$tmp"
fi
grep -q '^SETUP_CODE=.' "$tmp" && grep -q '^VAPID_PRIVATE_KEY=.' "$tmp" || exit 1
ln "$tmp" .env
docker compose config -q
echo "Создан закрытый .env. При необходимости укажите OPENAI_API_KEY и OPENAI_LIMIT. Инструкция по запуску в SERVER.md."
