#!/data/data/com.termux/files/usr/bin/bash
set -e

echo "=========================================="
echo "  Android2Server Installer (Termux)"
echo "  Panel (:2290) · Terminal · Files (:8089)"
echo "=========================================="

echo "[1/5] Meminta izin akses storage..."
termux-setup-storage || true

echo "[2/5] Memperbarui paket Termux..."
pkg update -y
pkg install -y nodejs-lts openssh ttyd termux-api curl wget

echo "[3/5] Menginstall PM2..."
if ! command -v pm2 >/dev/null 2>&1; then
  npm install -g pm2
fi

echo "[4/5] Menginstall FileBrowser (jika belum ada)..."
if ! command -v filebrowser >/dev/null 2>&1; then
  pkg install -y filebrowser 2>/dev/null || {
    echo "FileBrowser tidak tersedia di pkg, mencoba download binary arm64..."
    ARCH=$(uname -m)
    if [ "$ARCH" = "aarch64" ] || [ "$ARCH" = "arm64" ]; then
      FB_URL=$(curl -s https://api.github.com/repos/filebrowser/filebrowser/releases/latest | grep "browser_download_url.*linux-arm64.tar.gz" | cut -d '"' -f 4 | head -n 1)
      if [ -n "$FB_URL" ]; then
        curl -L "$FB_URL" -o /tmp/fb.tar.gz
        tar -xzf /tmp/fb.tar.gz -C "$PREFIX/bin" filebrowser
        chmod +x "$PREFIX/bin/filebrowser"
        rm -f /tmp/fb.tar.gz
      fi
    fi
  }
fi

echo "[5/5] Menyalin file PhoneDash & mengaktifkan service..."
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$HOME/phonedash/public"
cp "$SCRIPT_DIR/phonedash/server.js" "$HOME/phonedash-server.js"
cp "$SCRIPT_DIR/phonedash/public/index.html" "$HOME/phonedash/public/index.html"
cp "$SCRIPT_DIR/start-all.sh" "$HOME/start-all.sh"
chmod +x "$HOME/start-all.sh"

bash "$HOME/start-all.sh"

IP=$(ip route get 1.1.1.1 2>/dev/null | awk '{for(i=1;i<=NF;i++) if($i=="src") print $(i+1)}')
echo ""
echo "=========================================="
echo "  Instalasi Selesai!"
echo "  Buka Dashboard: http://${IP:-127.0.0.1}:2290"
echo "  FileBrowser   : http://${IP:-127.0.0.1}:8089"
echo "  Web Terminal  : http://${IP:-127.0.0.1}:7681"
echo "=========================================="
