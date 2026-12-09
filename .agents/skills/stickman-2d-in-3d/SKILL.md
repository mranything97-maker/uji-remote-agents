---
name: stickman-2d-in-3d
description: Playbook dan engine Python untuk membuat video animasi vertikal (1080x1920, 30 fps) bergaya stickman 2D-in-3D ala SEGMENT ZERO menggunakan diorama pseudo-3D berlapis parallax, kamera dolly/pan/orbit, bayangan tanah, mood cahaya, alur grey draft ke final render (Pillow + imageio-ffmpeg).
---

# Skill: Stickman 2D-in-3D (Gaya SEGMENT ZERO)

Skill ini adalah playbook produksi sekaligus engine Python yang dapat dipakai ulang untuk membuat video cerita vertikal (*Shorts / Reels*) bergaya **stickman 2D-in-3D ala SEGMENT ZERO** secara deterministik lewat kode—tanpa AI video generator, tanpa Blender, dan tanpa GPU.

Skrip engine pendukung tersedia di:
- `scripts/stickman_engine.py` — renderer diorama pseudo-3D (`Pillow`), karakter stickman bersendi + ekspresi + kostum, mood cahaya, mode `grey` draft vs `final`, overlay judul & caption, serta encoder H.264 (`imageio-ffmpeg`).

---

## 1. Prinsip Visual Inti (2D-in-3D Ala SEGMENT ZERO)

Setiap adegan wajib memenuhi enam pilar visual berikut agar terlihat sinematik, konsisten, dan tidak datar:

1. **Karakter Stickman 2D-in-3D yang Ekspresif**
   - **Proporsi**: Kepala bulat/oval besar (~35–45% dari tinggi figur), torso ringkas (*bean/tunic* berwarna untuk pembeda peran), lengan dan kaki garis hitam tegas bersendi (siku & lutut menekuk alami), tangan bulat.
   - **Wajah Terbaca di Layar HP**: Outline hitam tebal, mata oval putih besar dengan pupil mengarah ke objek/lawan bicara, alis melengkung, mulut dinamis (`neutral`, `curious`, `surprised`, `speaking`, `amazed`, `happy`).
   - **Kostum & Aksi Terpisah**: Gunakan aksesoris siluet sederhana (topi petualang, beanie, syal, kacamata bulat) agar dua karakter mudah dibedakan seketika tanpa memperumit anatomi.
2. **Diorama Pseudo-3D dengan Lapisan Parallax**
   - Bangun ruang dalam 5 kedalaman terpisah:
     1. **Langit & Benda Langit** (gradien vertikal + matahari/bulan + bintang/kabut horizon).
     2. **Awan & Bukit Jauh** (2–3 lapis pegunungan dengan faktor paralaks meningkat dari jauh ke dekat dan *atmospheric haze*).
     3. **Bidang Tanah Perspektif** (poligon tanah, jalur setapak berliku, dan kontur permukaan yang diproyeksikan dari koordinat 3D `(X, 0, Z)`).
     4. **Properti & Karakter Z-Sorted** (pohon, batu faset, papan kayu, objek cerita, dan stickman diurutkan dari `z_cam` terjauh ke terdekat — *Painter's Algorithm*).
     5. **Efek Cahaya & Partikel** (glow radial, *bounce/rim light* di karakter, gelombang cahaya, partikel melayang, *vignette* halus).
3. **Skala Kedalaman Perspektif**
   - Setiap objek di koordinat dunia `(X, Y, Z)` diproyeksikan oleh kamera 3D `(cam_x, cam_y, cam_z, yaw, pitch, focal)`:
     - `scale = focal / z_cam`
     - Karakter yang berjalan dari jauh (`Z` besar) ke dekat (`Z` kecil) **harus membesar secara otomatis** mengikuti `scale`, bukan berukuran tetap.
4. **Bayangan Tanah (*Ground Contact Shadow*) Wajib**
   - Setiap karakter dan properti **wajib** memiliki elips bayangan tanah lembut tepat di `(X, 0, Z)` sebelum figur digambar.
   - Warna bayangan harus bernuansa gelap dingin (biru-ungu/slate semi-transparan), **bukan hitam pekat mati**, agar karakter bergaris hitam tetap kontras dan tidak terlihat melayang.
5. **Kamera Kontinyu (Dolly / Pan / Orbit / Zoom)**
   - Hindari kamera diam membeku. Gunakan interpolasi halus (*ease-in-out / smoothstep*) antar keyframe kamera:
     - **Establishing Wide + Push-in**: membuka diorama dan menarik perhatian masuk.
     - **Dolly-in / Closer**: memperbesar ekspresi saat penemuan atau reaksi penting.
     - **Pan / Orbit (`Round`)**: menggeser sudut pandang saat karakter kedua masuk, menonjolkan paralaks bukit di latar belakang.
     - **Pull-back + Crane Up**: klimaks/payoff untuk memperlihatkan skala penuh diorama.
6. **Mood Cahaya Bercerita**
   - Pilih salah satu preset mood (atau transisi halus antar mood): `golden_hour`, `dusk`, `daylight`, `foggy_night`, `storm`.
   - Jaga kontras hangat-dingin (mis. cahaya hangat/cyan-emas melawan bayangan biru-ungu) sehingga fokus cerita langsung tertuju pada subjek utama.

---

## 2. Alur Produksi (5 Tahap Standar)

Ikuti urutan ini setiap kali membuat video baru:

### Tahap 1 — Cerita 1 Kalimat
Rumuskan cerita dalam **1 kalimat utuh** yang memuat: *lokasi + karakter + pemicu/penemuan + interaksi/eskalasi + payoff visual*.
- Contoh: *"Di lembah senja berkabut, seorang stickman menemukan kristal aneh bercahaya di tanah, lalu memanggil temannya—dan saat disentuh, kristal itu melayang menerangi seluruh diorama."*

### Tahap 2 — Shot List & Timing
Pecah cerita menjadi 4–6 shot (total 15–20 detik untuk video uji, atau 30–60 detik untuk Short penuh) dalam tabel terstruktur:

| Shot | Waktu | Durasi | Gerak Kamera | Aksi Karakter & Dunia | Caption |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 0 (Judul) | 0.0–2.0s | 2.0s | Wide push-in pelan | Diorama hidup, objek samar berdenyut | Title Card 2 detik |
| 1 (Hook) | 2.0–6.0s | 4.0s | Dolly-in + pan kiri | Karakter A masuk, menemukan objek, kaget | 1–2 beat pendek |
| 2 (Interaksi) | 6.0–10.5s | 4.5s | Orbit/pan kanan | A melambai, B datang dari belakang (skala membesar) | 2 beat (narasi + dialog) |
| 3 (Eskalasi) | 10.5–14.5s | 4.0s | Close dolly-in | Keduanya meneliti, A menyentuh, gelombang cahaya | 2 beat dramatis |
| 4 (Payoff) | 14.5–18.0s | 3.5s | Pull-back + crane up | Objek melayang terang, keduanya mendongak kagum | 1–2 beat penutup |

### Tahap 3 — Grey Draft (`--mode grey`)
Sebelum merender visual penuh, **wajib uji staging dalam mode `grey`**:
- Mode `grey` mengganti seluruh properti dan karakter dengan blok primitif polos dan langit/bukit abu-abu datar.
- Render 3–5 frame sampel atau klip cepat untuk memverifikasi:
  1. Apakah karakter berada dalam *safe zone* 9:16?
  2. Apakah perbedaan skala kedalaman & paralaks terasa jelas?
  3. Apakah caption tidak menabrak wajah karakter atau objek penting?

### Tahap 4 — Render Frame Penuh (`--mode final`)
- Jalankan skrip produksi dengan `mode="final"` menggunakan `DioramaRenderer` (`Pillow`, 1080×1920, 30 fps).
- Ekspor sekaligus minimal 3 frame PNG pemeriksaan: **awal**, **tengah**, dan **akhir**.

### Tahap 5 — Encode MP4 H.264 & Verifikasi
- Alirkan frame RGB langsung ke binary `ffmpeg` dari `imageio-ffmpeg` (tanpa menumpuk ratusan file PNG sementara).
- Verifikasi file MP4 keluaran (`ffprobe` / `ffmpeg -i` atau inspeksi metadata): resolusi tepat `1080x1920`, `30 fps`, codec `h264`, pixel format `yuv420p`, durasi tepat sesuai target, ukuran wajar.
- Periksa secara visual 3 frame PNG (awal/tengah/akhir) untuk memastikan tidak ada glitch visual.

---

## 3. Spesifikasi Render Teknis

| Parameter | Nilai Wajib | Catatan |
| :--- | :--- | :--- |
| **Resolusi** | `1080 × 1920` px | Vertikal 9:16 (YouTube Shorts, Instagram Reels, TikTok) |
| **Framerate** | `30 fps` | Smooth dan ringan dirender CPU |
| **Durasi Video Uji** | `15 – 20 detik` | 450 – 600 frame (judul pembuka 2.0 detik di awal) |
| **Video Codec** | `libx264` (H.264) | Kompatibel universal di semua pemutar & platform |
| **Pixel Format** | `yuv420p` | Wajib agar dapat diputar di iOS, Android, dan web |
| **Kualitas (`CRF`)** | `18` – `20` | Tajam untuk garis vektor & caption, ukuran file tetap ramping |
| **Faststart** | `-movflags +faststart` | Pemutaran instan saat streaming |
| **Safe Zone UI** | Kiri/Kanan ≥ `80 px`, Atas ≥ `160 px`, Bawah ≥ `260 px` | Menghindari tombol Like/Comment/Judul platform |

---

## 4. Aturan Caption & Judul Pembuka

### Judul Pembuka (2.0 detik pertama)
- Muncul di atas diorama yang **sudah bergerak** (bukan layar hitam kosong), lalu memudar keluar halus pada detik `1.7–2.0`.
- Terdiri dari: badge label singkat (opsional), judul utama bold besar (`74–88 px`), dan subjudul 1 baris.

### Caption Per Adegan
- **Font**: Sans-serif tebal (`DejaVuSans-Bold.ttf` atau `LiberationSans-Bold.ttf`), ukuran `66–80 px`.
- **Panjang**: 2–5 kata per beat, maksimal 2 baris, rata tengah.
- **Warna**:
  - **Putih bersih (`#FFFFFF`)** untuk narasi standar.
  - **Kuning emas (`#FFD93D`)** untuk dialog langsung, kejutan, atau penekanan klimaks.
- **Kontras Wajib**: `stroke_width = 7` berwarna hitam gelap (`#0D0F16`) + *drop shadow* offset `(0, 6)` agar 100% terbaca di atas langit terang, tanah gelap, maupun efek glow.
- **Posisi**: Rata tengah horizontal di kisaran `y = 1480 – 1560 px` (~77%–81% tinggi frame), di atas area aman bawah UI.
- **Animasi Masuk**: *Pop-in* singkat (`0.14 detik`) berupa pergeseran naik halus (~14 px) + fade-in agar terasa hidup namun tidak mengganggu bacaan.

---

## 5. Cara Memakai Skrip Pendukung

Engine tersedia di `.agents/skills/stickman-2d-in-3d/scripts/stickman_engine.py`.

### Menjalankan Render Demo / Uji Langsung
```bash
# 1. Uji cepat Grey Draft (hanya 3 frame pemeriksaan)
python3 .agents/skills/stickman-2d-in-3d/scripts/stickman_engine.py \
  --mode grey \
  --frames-only \
  --out-dir renders

# 2. Render video final 1080x1920 @ 30fps + 3 frame PNG (awal/tengah/akhir)
python3 .agents/skills/stickman-2d-in-3d/scripts/stickman_engine.py \
  --mode final \
  --output renders/segment-zero-uji.mp4 \
  --frame-awal renders/sz-frame-awal.png \
  --frame-tengah renders/sz-frame-tengah.png \
  --frame-akhir renders/sz-frame-akhir.png
```

### Mengimpor Engine untuk Cerita Baru
Impor `Camera3D`, `DioramaRenderer`, `MOODS`, `StickmanSpec`, `CaptionBeat`, dan `render_video` dari `scripts/stickman_engine.py`, lalu definisikan fungsi `scene_builder(t, duration)` yang mengembalikan state kamera, daftar properti, karakter, efek, judul, dan caption untuk waktu `t` (detik).

---

## 6. Checklist Kualitas (Quality Gate)

Centang seluruh poin sebelum menyatakan video selesai:

- [ ] **Resolusi & Codec**: Terverifikasi `1080x1920`, `30 fps`, `H.264` (`yuv420p`), durasi sesuai target.
- [ ] **Judul Pembuka 2 Detik**: Terbaca jelas di atas diorama bergerak, lalu transisi keluar mulus.
- [ ] **Parallax & Gerak Kamera**: Bukit belakang, jalur tanah, dan properti bergeser dengan kecepatan berbeda saat kamera *dolly/pan/orbit*.
- [ ] **Kedalaman & Skala**: Karakter yang bergerak maju/mundur pada sumbu `Z` membesar/mengecil secara perspektif alami.
- [ ] **Bayangan Tanah**: Setiap stickman dan properti menapak tanah dengan *ground contact shadow* (tidak melayang).
- [ ] **Ekspresi & Diferensiasi**: Kedua stickman mudah dibedakan (warna/aksesoris) dan ekspresi wajahnya sesuai emosi adegan.
- [ ] **Caption Aman & Kontras**: Tidak terpotong margin kiri/kanan, tidak menutupi wajah karakter, kontras tinggi (stroke hitam + shadow), dan sinkron per adegan.
- [ ] **Inspeksi Visual 3 Frame**: Frame `awal`, `tengah`, dan `akhir` telah dibuka dan diperiksa secara langsung.
