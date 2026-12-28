#!/bin/sh
# Pass the browser origin and the loopback port published by Docker.
# Empty JSON stops at schema validation and cannot create a user or a session.
set -eu
origin=${1%/}
port=${2:-3876}
case "$origin" in
  https://*) ;;
  *) echo "Укажите внешний адрес https://домен:порт"; exit 2 ;;
esac
case "${origin#https://}" in
  ""|*[!a-zA-Z0-9.:-]*) echo "Нужен адрес без пути и параметров"; exit 2 ;;
esac
case "$port" in
  ""|*[!0-9]*) echo "Укажите числовой порт Docker"; exit 2 ;;
esac
probe_login() {
  printf '%s ' "$1"
  result=$(curl -q -sS --max-time 12 --noproxy '*' --header "Origin: $origin" \
    --header "Idempotency-Key: $(cat /proc/sys/kernel/random/uuid)" \
    --header 'Content-Type: application/json' --data '{}' \
    --write-out ' HTTP%{http_code}' "$2/api/v1/login") || { echo "Ошибка соединения или TLS"; return 1; }
  code=$(printf '%s' "$result" | grep -oE '"code"[[:space:]]*:[[:space:]]*"DAY_[A-Z_0-9]+"' | head -1)
  printf '%s %s\n' "${result##* }" "$code"
  case "$result" in *'"DAY_400"'*' HTTP400') return 0 ;; *) return 1 ;; esac
}
failed=0
probe_login "Docker" "http://127.0.0.1:$port" || failed=1
probe_login "HTTPS" "$origin" || failed=1
if [ "$failed" = 0 ]; then echo "Оба запроса дошли до проверки полей входа."; fi
exit "$failed"
