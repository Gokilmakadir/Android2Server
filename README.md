# Android2Server

Ubah HP Android bekas menjadi **Home Server** ringan di **Termux** (non-root) dengan dashboard web monitoring, web file manager, dan web terminal terintegrasi.

![Dashboard Preview](screenshots/dashboard.jpg)

## Fitur Utama

- **Deteksi Perangkat Otomatis**: Nama merk & model HP otomatis terbaca dari `getprop` Android (menyesuaikan perangkat masing-masing).
- **System Monitoring Real-time**:
  - CPU Usage + grafik live 60 detik
  - RAM & Storage usage
  - Suhu & status baterai (via `termux-battery-status`)
  - **Ping Live** (`1.1.1.1`) & tombol **⚡ Tes Speed** (Cloudflare Download/Upload Mbps)
- **Manajemen Service (PM2)**:
  - Start / Stop / Restart service langsung dari browser
  - Lihat logs tiap service langsung di modal popup
  - Otomatis mendeteksi service tambahan jika kamu menambahkan aplikasi lain ke PM2 nanti
- **3 Tab Inti yang Rapi**:
  - **🏠 Home**: Ringkasan sistem & kontrol service
  - **📁 Files**: Integrasi FileBrowser (`:8089`)
  - **💻 Terminal**: Web Terminal ringan dengan dukungan warna ANSI, `Ctrl+A` khusus area terminal, tombol `Copy`, shortcut cepat (`pm2 list`, `baterai`, `storage`, `ram`), serta mode `ttyd` (`:7681`)

![Terminal Preview](screenshots/terminal.jpg)

---

## Prasyarat

1. HP Android (disarankan Android 10+)
2. Install **[Termux](https://f-droid.org/packages/com.termux/)** dari F-Droid (bukan Play Store)
3. Install **[Termux:API](https://f-droid.org/packages/com.termux.api/)** dari F-Droid (opsional, untuk pembacaan baterai & suhu yang lebih lengkap)

---

## Cara Instalasi di Termux

Buka aplikasi **Termux** di HP, lalu jalankan perintah berikut:

```bash
pkg update -y && pkg install -y git
git clone https://github.com/Gokilmakadir/Android2Server.git
cd Android2Server
chmod +x install.sh
bash install.sh
```

Untuk memperbarui ke versi terbaru di kemudian hari:

```bash
cd ~/Android2Server
bash update.sh
```

---

## Daftar Port Default

| Service | Port | Keterangan |
| :--- | :--- | :--- |
| **Android2Server Panel** | `2290` | Dashboard utama (`phonedash`) |
| **FileBrowser** | `8089` | Web File Manager |
| **Web Terminal** | `7681` | Terminal interaktif (`ttyd`) |
| **SSH Server** | `8022` | Akses remote SSH (`sshd`) |

---

## Cara Menambahkan Service Sendiri (Modular)

Proyek ini sengaja hanya menyertakan layanan inti (**Panel**, **Files**, dan **Terminal**) agar tetap ringan. Kamu bisa menambahkan service lain (misalnya bot Telegram, media server, gallery, atau API gateway) ke PM2 secara mandiri, dan panel akan otomatis mendeteksi proses PM2 baru tersebut di daftar **SERVICES**.

```bash
pm2 start ~/aplikasi-kamu/index.js --name nama-service
pm2 save
```

---

## Catatan Keamanan

- Jangan pernah mengunggah token API, password pribadi, file `.env`, atau database (`filebrowser.db`) ke repository publik.
- Jika ingin membuka akses ke internet (di luar Wi-Fi rumah), disarankan menggunakan VPN pribadi (seperti Tailscale) atau menambahkan autentikasi tambahan pada reverse proxy.
