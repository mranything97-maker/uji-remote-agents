---
name: stickman-2d-in-3d
description: Playbook dan engine Three.js 3D sungguhan (v2) untuk membuat video animasi vertikal (1080x1920, 30 fps) bergaya stickman 2D-in-3D ala SEGMENT ZERO dengan diorama 3D asli (terrain, pohon, batu, shadow map, kabut atmosfer, kamera orbit/dolly), alur Voice-First (edge-tts id-ID + musik ambient + SFX + caption sinkron VO), grey draft 3D blockout, dan render headless WebGL ke MP4+AAC.
file_names:
    - scripts/package.json
    - scripts/scene.html
    - scripts/stickman3d.js
    - scripts/render.mjs
    - scripts/audio_pipeline.py
    - scripts/stickman_engine.py
---
# Skill: Stickman 2D-in-3D v2 (Three.js 3D Sungguhan + Voice-First Audio)

Skill ini adalah playbook produksi sekaligus engine **Three.js 3D sungguhan + pipeline audio Voice-First** untuk membuat video cerita vertikal (*YouTube Shorts / Instagram Reels / TikTok*) bergaya **stickman 2D-in-3D ala SEGMENT ZERO** secara deterministik lewat kode—tanpa AI video generator, tanpa Blender, dan tanpa GPU fisik (berjalan headless lewat Google Chrome WebGL 2.0 ANGLE SwiftShader).

### Skrip Engine v2 (`.agents/skills/stickman-2d-in-3d/scripts/`)
- `scripts/audio_pipeline.py` — **Tahap Voice-First**: mensintesis VO Bahasa Indonesia (`edge-tts`), mengunci durasi & timestamp tiap kalimat/caption ke `timing.json`, merangkai musik pad ambient (auto-ducked di bawah VO) + SFX aksi, lalu menghasilkan master audio stereo 48 kHz (`WAV` & `M4A/AAC`).
- `scripts/stickman3d.js` — modul **Three.js 3D**: terrain lembah heightmap 3D, pohon pinus/batu/rambu 3D, `DirectionalLight` + `HemisphereLight` + `PCFSoftShadowMap`, `FogExp2`, langit gradien + bulan + bintang + awan 3D, artefak kristal bercahaya (`PointLight` dinamis, light pillar, shockwave, partikel 3D), kelas karakter bersendi `Stickman3D`, dan evaluator koreografi cerita berbasis `timing.json`.
- `scripts/scene.html` — viewport `1080×1920` WebGL2 + 2D HUD canvas (vignette, opening title card 2 detik, badge grey draft, caption kontras tinggi sinkron VO).
- `scripts/render.mjs` — CLI renderer headless Node.js (`puppeteer-core` + Chrome WebGL2 + local HTTP server) yang mendukung bukti 1 frame uji (`--test-frame`), grey draft (`--mode grey`), pratinjau frame (`--frames-only`), dan streaming frame penuh langsung ke `ffmpeg` + mux audio AAC.
- `scripts/package.json` — dependensi Node (`three`, `puppeteer-core`).
- *(Arsip v1)* `scripts/stickman_engine.py` — engine pseudo-3D Pillow v1 dipertahankan sebagai pembanding historis.

---

## 1. Prinsip 3D Sungguhan (2D-in-3D Ala SEGMENT ZERO v2)

Setiap adegan v2 wajib menggunakan ruang 3D sejati dengan enam pilar berikut:

1. **Geometri Dunia 3D Asli (Bukan Lapisan 2D Datar)**
   - **Terrain Heightmap 3D**: `PlaneGeometry` yang dibentuk secara matematis (`getTerrainHeight(x, z)`) menjadi lantai lembah, jalur setapak berliku, dan tebing bukit kiri-kanan-belakang dengan *vertex color* & *flat shading* bergaya miniatur.
   - **Properti 3D**: pohon pinus 3D bertingkat (`ConeGeometry` + batang), batu faset 3D (`DodecahedronGeometry`), rambu kayu 3D bertekstur kanvas (`ZONA 0`), semak/bunga 3D, serta cincin puncak gunung jauh.
   - **Seluruh objek ditempatkan tepat di elevasi terrain `getTerrainHeight(x, z)`** agar tidak pernah melayang atau tenggelam.
2. **Pencahayaan 3D & Bayangan Asli (*Real Shadow Maps*)**
   - Wajib mengaktifkan `renderer.shadowMap.enabled = true` dengan `THREE.PCFSoftShadowMap`.
   - Gunakan `DirectionalLight` utama dengan frustum bayangan terfokus (`1024×1024`, bias terkalibrasi agar bebas *shadow acne*), dipadukan `HemisphereLight` dingin (biru-ungu/slate) sehingga bayangan tetap bernuansa dingin dan tidak hitam mati.
   - Tambahkan `PointLight` dinamis pada objek cerita (mis. kristal) agar cahaya memantul secara nyata ke terrain, batu, pohon, dan tubuh karakter.
3. **Atmosfer & Kedalaman 3D**
   - Gunakan `THREE.FogExp2` agar pegunungan dan pepohonan jauh menyatu halus ke horizon senja.
   - Lengkapi dengan kubah langit gradien (*custom `ShaderMaterial`*), bulan berpendar, bintang, dan awan 3D yang bergerak pelan.
4. **Kamera 3D Mengorbit & Mendolly Sungguhan**
   - Kamera `PerspectiveCamera` wajib menggunakan FOV ramah potret 9:16 (`54°–59°`) dan melakukan kombinasi **dolly-in/out**, **orbit melingkari subjek (`angle` berubah signifikan sehingga pohon, rambu, dan gunung berotasi dalam paralaks 3D nyata)**, serta **crane up/down**.
   - **Aturan Anti-Clipping Terrain**: selalu pastikan `camera.position.y >= getTerrainHeight(camX, camZ) + 2.0` agar kamera tidak pernah menembus bukit saat mengorbit.
5. **Karakter Stickman 2D-in-3D Bersendi (`Stickman3D`)**
   - **Proporsi Khas**: kepala bulat besar, torso tunik berwarna, lengan/kaki garis gelap bersendi (bahu, siku, pinggul, lutut, telapak/tangan bulat) yang **semuanya melempar bayangan 3D asli (`castShadow = true`)** + *ground contact shadow* lembut di bawah kaki.
   - **Wajah 2D Ekspresif di Ruang 3D**: mata oval putih besar, pupil terarah, alis, dan mulut dinamis (`neutral`, `curious`, `surprised`, `speaking`, `amazed`, `happy`) dirender tajam pada `CanvasTexture` di sisi depan kepala, ditambah *inverted-hull black toon outline* pada kepala, torso, tangan, dan topi/beanie/syal 3D agar terbaca seperti kartun 2D yang hidup di panggung 3D dari sudut orbit mana pun.
6. **Grey Draft 3D Blockout (`--mode grey`)**
   - Mode `grey` mengubah seluruh material menjadi tanah liat abu-abu netral studio (*clay matte*), langit/kabut abu-abu datar, tanpa efek partikel/glow, namun tetap mempertahankan pencahayaan + bayangan 3D + sudut kamera + caption untuk validasi *staging* sebelum render final.

---

## 2. Alur Produksi Voice-First (6 Tahap Wajib)

Ikuti urutan ini secara disiplin agar visual, caption, dan suara 100% sinkron:

### Tahap 1 — Cerita 1 Kalimat & Naskah VO (3–4 Kalimat)
Rumuskan premis 1 kalimat (*lokasi + karakter + penemuan + interaksi + payoff*), lalu tulis **3–4 kalimat narasi Bahasa Indonesia** yang alami diucapkan (total ~15–17 detik bicara + 2 detik judul pembuka = **18–20 detik total**).

### Tahap 2 — VOICE FIRST (`audio_pipeline.py`) — Kunci Timing Sebelum Render!
**JANGAN merender video sebelum audio VO selesai dibuat dan durasinya terkunci.**
1. Jalankan `audio_pipeline.py` menggunakan `edge-tts` suara Indonesia (`id-ID-ArdiNeural` atau `id-ID-GadisNeural`).
2. Skrip otomatis:
   - Mengukur durasi pasti setiap kalimat VO, menyusun jeda napas alami (`~0.45s`), dan menulis `timing.json`.
   - Memecah tiap kalimat menjadi beat caption 1–2 baris yang **terikat langsung ke timestamp mulai & selesai VO**.
   - Menurunkan *landmark* aksi 3D (`discovery_start`, `friend_start`, `touch_time`, `explode_time`, `levitate_time`) langsung dari timeline VO.
   - Mensintesis **musik pad ambient lembut** (otomatis *ducking* di bawah suara VO) + **SFX aksi** (mis. ping sentuhan & ledakan kilau kristal tepat di `explode_time`), lalu mencampurnya menjadi `master_audio.wav` & `master_audio.m4a`.

### Tahap 3 — Bukti Jalur Headless (`--test-frame`)
Sebelum render panjang, wajib jalankan `--test-frame` untuk memastikan Chrome headless WebGL 2.0 + shadow map berfungsi dan mencetak info renderer + waktu per frame.

### Tahap 4 — Grey Draft 3D (`--mode grey --frames-only`)
Render frame grey draft (`renders/sz2-frame-grey.png`) dan periksa secara visual:
1. Apakah kamera bebas dari clipping terrain?
2. Apakah kedua stickman, objek cerita, dan bayangan 3D terbaca dalam safe zone 9:16?
3. Apakah caption tidak menabrak karakter?

### Tahap 5 — Pratinjau 3 Frame Final & Render Penuh + Mux Audio
1. Render dulu 3 frame final (`--frames-only`: `awal`, `tengah`, `akhir`) dan inspeksi visual untuk menyempurnakan pencahayaan, ekspresi, pose, dan partikel.
2. Jalankan render penuh `render.mjs --mode final --timing ... --audio ... --output ...`: setiap frame `1080×1920` dialirkan langsung ke `ffmpeg` (`libx264`, `yuv420p`, `30 fps`) dan dimux dengan audio `AAC` (`48 kHz`, stereo, `192 kbps`).

### Tahap 6 — Verifikasi Teknis & Quality Gate
Verifikasi MP4 keluaran menggunakan `ffprobe` (pastikan stream video **dan** stream audio ada, codec cocok, durasi video ≈ durasi audio) serta inspeksi ulang 4 frame PNG (`grey`, `awal`, `tengah`, `akhir`).

---

## 3. Spesifikasi Teknis Video & Audio

### Video
| Parameter | Nilai Wajib | Catatan |
| :--- | :--- | :--- |
| **Resolusi** | `1080 × 1920` px | Vertikal 9:16 (Shorts / Reels / TikTok) |
| **Framerate** | `30 fps` | Deterministik via `window.renderAt(i / 30)` |
| **Durasi Uji** | `18 – 20 detik` | 540 – 600 frame (judul pembuka 2.0 detik) |
| **Video Codec** | `libx264` (`H.264`), `yuv420p` | Kompatibel universal iOS/Android/web |
| **Kualitas** | `CRF 18`, `-movflags +faststart` | Tajam untuk garis toon 3D & caption |
| **Renderer** | Three.js WebGL2 (`PCFSoftShadowMap`, `ACESFilmicToneMapping`) | Chrome headless `--use-gl=angle --use-angle=swiftshader` |

### Audio (Wajib Ada di v2)
| Parameter | Nilai Wajib | Catatan |
| :--- | :--- | :--- |
| **Codec & Format** | `AAC` (`mp4a`), `48000 Hz`, Stereo (`2 ch`), `192 kbps` | Dimux langsung ke kontainer MP4 |
| **Voice-Over (VO)** | `edge-tts` Bahasa Indonesia (`id-ID-ArdiNeural` / `id-ID-GadisNeural`) | Dominan & jernih di tengah (center) |
| **Musik Latar** | Pad ambient sintetis lembut (stereo, harmoni hangat) | *Auto-ducking* (~-8 dB ekstra) saat VO berbicara |
| **Efek Suara (SFX)** | Crystalline ping + warm sub-bloom + sparkle arpeggio | Sinkron tepat pada `touch_time` & `explode_time` |
| **Sinkronisasi** | Durasi audio & video identik (±0.05 detik), bebas clipping (peak ≤ -1 dBFS) | Diverifikasi lewat `ffprobe` |

### Aturan Judul & Caption
- **Opening Title Card (`0.0–2.0s`)**: diletakkan di zona langit atas (`y ≈ 200 px`) di atas diorama 3D yang sudah bergerak, memudar keluar mulus saat kalimat VO pertama dimulai.
- **Caption Sinkron VO**: sans-serif tebal (`68 px`), 1–2 baris, rata tengah di safe zone bawah (`y ≈ 1520 px`), stroke hitam `14 px` + drop shadow, warna putih (`#FFFFFF`) untuk narasi dan kuning emas (`#FFD93D`) untuk penekanan/dialog/klimaks, dengan *pop-in* `0.14s` mengikuti timestamp `timing.json`.

---

## 4. Perintah CLI Lengkap

```bash
# 0. Instalasi dependensi (otomatis tersedia bila environment.json sudah dijalankan)
pip install --quiet edge-tts imageio-ffmpeg numpy
npm --prefix .agents/skills/stickman-2d-in-3d/scripts install --no-audit --no-fund

# 1. Tahap VOICE FIRST — hasilkan VO Indonesia + ambient pad + SFX + timing.json
python3 .agents/skills/stickman-2d-in-3d/scripts/audio_pipeline.py \
  --out-dir renders/.tmp/audio \
  --voice id-ID-ArdiNeural \
  --rate "+6%"

# 2. Bukti jalur headless WebGL (1 frame uji)
node .agents/skills/stickman-2d-in-3d/scripts/render.mjs \
  --mode final \
  --timing renders/.tmp/audio/timing.json \
  --test-frame renders/.tmp/test-proof.png

# 3. Tahap GREY DRAFT 3D Blockout
node .agents/skills/stickman-2d-in-3d/scripts/render.mjs \
  --mode grey \
  --timing renders/.tmp/audio/timing.json \
  --frames-only \
  --frame-grey renders/sz2-frame-grey.png

# 4. Render penuh 1080x1920 @ 30fps + Mux Audio AAC + 3 Frame PNG pemeriksaan
node .agents/skills/stickman-2d-in-3d/scripts/render.mjs \
  --mode final \
  --timing renders/.tmp/audio/timing.json \
  --audio renders/.tmp/audio/master_audio.wav \
  --output renders/segment-zero-uji-v2.mp4 \
  --frame-awal renders/sz2-frame-awal.png \
  --frame-tengah renders/sz2-frame-tengah.png \
  --frame-akhir renders/sz2-frame-akhir.png

# 5. Verifikasi stream video + audio dengan ffprobe
ffprobe -v error -show_entries format=duration,size:stream=codec_type,codec_name,width,height,r_frame_rate,pix_fmt,sample_rate,channels,duration -of default=noprint_wrappers=1 renders/segment-zero-uji-v2.mp4
```

---

## 5. Checklist Kualitas v2 (Quality Gate)

- [ ] **Bukti Headless WebGL**: Frame uji `--test-frame` berhasil dengan WebGL 2.0 + `Shadows: true` tanpa error konsol.
- [ ] **Scene 3D Sungguhan**: Terrain heightmap 3D, pohon/batu/rambu 3D, kabut `FogExp2`, dan bayangan asli `PCFSoftShadowMap` terlihat jelas di permukaan tanah.
- [ ] **Kamera Orbit/Dolly 3D**: Kamera benar-benar mengorbit & mendolly mengelilingi scene tanpa pernah menembus terrain.
- [ ] **Karakter 2D-in-3D Bersendi**: Kepala bulat besar + mata oval ekspresif + outline hitam tegas + kostum 3D + sendi bergerak alami + bayangan tanah asli.
- [ ] **Alur Grey Draft → Final**: Frame `sz2-frame-grey.png` telah dirender dan dibandingkan langsung dengan frame final (`awal`, `tengah`, `akhir`).
- [ ] **Voice-First & Audio Lengkap**: VO Bahasa Indonesia (`edge-tts`) jernih, musik pad ambient lembut di bawah VO, SFX kristal sinkron momen menyala, dan caption mengikuti timing VO (`timing.json`).
- [ ] **Verifikasi `ffprobe`**: Video `h264` `yuv420p` `1080×1920` `30 fps` **dan** Audio `aac` `48000 Hz` stereo terdeteksi dengan durasi cocok (`18–20 detik`).
