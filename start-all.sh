#!/data/data/com.termux/files/usr/bin/bash
# start-all.sh — Jalankan semua service inti HomeServer di Termux

termux-wake-lock 2>/dev/null || true

# Jalankan SSH Server (port 8022)
if command -v sshd >/dev/null 2>&1; then
  pgrep -x sshd >/dev/null || sshd
fi

# Jalankan Web Terminal (ttyd port 7681) jika terpasang dan belum ada di PM2
if command -v ttyd >/dev/null 2>&1; then
  pm2 describe web-term >/dev/null 2>&1 || pm2 start ttyd --name web-term -- -W -p 7681 bash
fi

# Jalankan FileBrowser (port 8089) jika terpasang dan belum ada di PM2
if command -v filebrowser >/dev/null 2>&1; then
  pm2 describe file-browser >/dev/null 2>&1 || pm2 start filebrowser --name file-browser -- -a 0.0.0.0 -p 8089 -r "$HOME/storage/shared" -d "$HOME/filebrowser.db"
fi

# Jalankan PhoneDash Panel (port 2290)
pm2 describe phonedash >/dev/null 2>&1 || pm2 start "$HOME/phonedash-server.js" --name phonedash

pm2 start web-term file-browser phonedash 2>/dev/null || true
pm2 save
