#!/usr/bin/env bash
# 把 Mapillary Client Token 寫進專案根目錄的 .env（不會顯示在畫面上，也不會留在 shell 歷史）
# 用法：bash tools/set-token.sh          只寫入
#       bash tools/set-token.sh --check  寫入後向 Mapillary 驗證一次
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ENV_FILE="$ROOT/.env"
KEY="MAPILLARY_TOKEN"

printf '貼上 Mapillary Client Token（輸入不會顯示），按 Enter：'
IFS= read -rs TOKEN
printf '\n'

# 去掉頭尾空白與引號
TOKEN="$(printf '%s' "$TOKEN" | tr -d '\r\n' | sed -e 's/^[[:space:]"'\'']*//' -e 's/[[:space:]"'\'']*$//')"

if [ -z "$TOKEN" ]; then
  echo '沒有輸入內容，未寫入。' >&2
  exit 1
fi
case "$TOKEN" in
  MLY\|*\|*) ;;
  *) echo '提醒：格式不像 Client Token（通常是 MLY|數字|英數字串），仍會寫入。' >&2 ;;
esac

# 保留 .env 其他內容，只換掉這一行
TMP="$(mktemp "$ROOT/.env.tmp.XXXXXX")"
trap 'rm -f "$TMP"' EXIT
chmod 600 "$TMP"
if [ -f "$ENV_FILE" ]; then
  grep -v "^${KEY}=" "$ENV_FILE" > "$TMP" || true
fi
printf '%s=%s\n' "$KEY" "$TOKEN" >> "$TMP"
mv "$TMP" "$ENV_FILE"
trap - EXIT
chmod 600 "$ENV_FILE"

echo "已寫入 ${ENV_FILE}（權限 600，token 長度 ${#TOKEN}）"

if [ "${1:-}" = "--check" ]; then
  # token 放在標頭，不放進網址
  CODE="$(curl -s -o /dev/null -w '%{http_code}' --max-time 20 \
    -H "Authorization: OAuth $TOKEN" \
    'https://graph.mapillary.com/images?bbox=120.909,24.688,120.911,24.690&limit=1&fields=id')" || CODE='000'
  if [ "$CODE" = "200" ]; then
    echo '驗證成功：Mapillary 接受這組 token。'
  else
    echo "驗證失敗：HTTP ${CODE}（token 已寫入，但 Mapillary 沒有接受，請確認貼的是 Client Token）。" >&2
    exit 2
  fi
fi
