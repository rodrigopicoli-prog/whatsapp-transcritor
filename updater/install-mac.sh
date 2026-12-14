#!/bin/bash
# Instala o atualizador do "Transcritor de Áudios do WhatsApp" no Chrome do Mac (uma vez só).
set -e
DIR="$(cd "$(dirname "$0")/.." && pwd)"
HOST="$DIR/updater/host.py"
EXT_ID="pidngapiefcmmjbpcfhcgmildkghegkd"
NAME="net.picoli.transcritor_updater"

command -v git >/dev/null || { echo "❌ git não encontrado. Rode: xcode-select --install"; exit 1; }
command -v python3 >/dev/null || { echo "❌ python3 não encontrado. Rode: xcode-select --install"; exit 1; }
chmod +x "$HOST"

for BASE in "$HOME/Library/Application Support/Google/Chrome" "$HOME/Library/Application Support/Google/Chrome Beta" "$HOME/Library/Application Support/Chromium"; do
  [ -d "$BASE" ] || continue
  mkdir -p "$BASE/NativeMessagingHosts"
  cat > "$BASE/NativeMessagingHosts/$NAME.json" <<JSON
{
  "name": "$NAME",
  "description": "Atualizador do Transcritor de Áudios do WhatsApp",
  "path": "$HOST",
  "type": "stdio",
  "allowed_origins": ["chrome-extension://$EXT_ID/"]
}
JSON
  echo "✅ Atualizador registrado em: $BASE"
done

echo ""
echo "Pasta da extensão: $DIR"
echo "Agora, no Chrome: chrome://extensions → Carregar sem compactação → escolha a pasta acima."
