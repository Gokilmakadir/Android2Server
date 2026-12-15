# Changelog

## [1.0.0] - 2026-12-15
### Added
- Web Dashboard (`phonedash` port `2290`) dengan deteksi merk & model HP otomatis (`getprop`).
- Monitoring CPU (grafik live 60 detik), RAM, Storage, Baterai, Suhu, dan Ping Live (`1.1.1.1`).
- Fitur **⚡ Tes Speed** terintegrasi menggunakan Cloudflare Speedtest (Download & Upload Mbps).
- Manajemen service PM2 (`Start`, `Stop`, `Restart`, dan `Logs`) langsung dari browser.
- Tab **Files** terintegrasi dengan FileBrowser (`:8089`).
- Tab **Terminal** dengan ANSI color parser, `Ctrl+A` khusus area terminal, tombol `Copy`, preset cepat (`pm2 list`, `baterai`, `storage`, `ram`), serta mode `ttyd` (`:7681`).
- Skrip `install.sh`, `start-all.sh`, dan `update.sh` untuk instalasi & pembaruan cepat di Termux.
