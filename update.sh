#!/data/data/com.termux/files/usr/bin/bash
set -e

echo "=========================================="
echo "  Android2Server Updater"
echo "=========================================="

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$SCRIPT_DIR"

echo "[1/3] Mengambil pembaruan dari GitHub..."
git pull

echo "[2/3] Memperbarui file PhoneDash..."
mkdir -p "$HOME/phonedash/public"
cp "$SCRIPT_DIR/phonedash/server.js" "$HOME/phonedash-server.js"
cp "$SCRIPT_DIR/phonedash/public/index.html" "$HOME/phonedash/public/index.html"
cp "$SCRIPT_DIR/start-all.sh" "$HOME/start-all.sh"
chmod +x "$HOME/start-all.sh"

echo "[3/3] Me-restart service..."
pm2 restart phonedash
pm2 save

echo "Update selesai!"
