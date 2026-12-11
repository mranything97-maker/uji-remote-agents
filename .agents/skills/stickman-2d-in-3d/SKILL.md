---
name: stickman-2d-in-3d
description: Playbook dan engine Three.js 3D sungguhan (v2) untuk membuat video animasi vertikal (1080x1920, 30 fps) bergaya stickman 2D-in-3D ala SEGMENT ZERO dengan diorama 3D asli (terrain, pohon, batu, shadow map, kabut atmosfer, kamera orbit/dolly), alur Voice-First (edge-tts id-ID + musik ambient + SFX + caption sinkron VO), grey draft 3D blockout, dan render headless WebGL ke MP4+AAC.
file_names:
    - scripts/package.json
    - scripts/scene.html
    - scripts/stickman3d.js
    - scripts/krakatau3d.js
    - scripts/render.mjs
    - scripts/audio_pipeline.py
    - scripts/audio_pipeline_krakatau.py
    - scripts/stickman_engine.py
---
# Skill: Stickman 2D-in-3D v2 (Three.js 3D Sungguhan + Voice-First Audio)

Skill ini adalah playbook produksi sekaligus engine **Three.js 3D sungguhan + pipeline audio Voice-First** untuk membuat video cerita vertikal (*YouTube Shorts / Instagram Reels / TikTok*) bergaya **stickman 2D-in-3D ala SEGMENT ZERO** secara deterministik lewat kode—tanpa AI video generator, tanpa Blender, dan tanpa GPU fisik (berjalan headless lewat Google Chrome WebGL 2.0 ANGLE SwiftShader).

### Skrip Engine v2 (`.agents/skills/stickman-2d-in-3d/scripts/`)
- `scripts/audio_pipeline.py` — **Tahap Voice-First (`full`/`short`)**: mensintesis VO Bahasa Indonesia (`edge-tts`), mengunci durasi & timestamp tiap kalimat/caption ke `timing.json`, merangkai musik pad ambient (auto-ducked di bawah VO) + SFX aksi, lalu menghasilkan master audio stereo 48 kHz (`WAV` & `M4A/AAC`).
- `scripts/audio_pipeline_krakatau.py` — **Tahap Voice-First (Mode Peristiwa Sejarah `krakatau`)**: membaca 13 file segmen VO (`vo/seg01..13.wav`, fallback otomatis ke `edge-tts id-ID-ArdiNeural`), menormalisasi RMS + trim/pause identik, dan menghasilkan `master_audio.wav`, `master_audio.m4a`, serta `timing.json` dengan 13 landmark (`asap_awal`..`penutup`), caption per segmen, dan kartu fakta overlay.
- `scripts/stickman3d.js` — modul **Three.js 3D**: terrain lembah heightmap 3D, pohon pinus/batu/rambu 3D, `DirectionalLight` + `HemisphereLight` + `PCFSoftShadowMap`, `FogExp2`, langit gradien + bulan + bintang + awan 3D, artefak kristal bercahaya (`PointLight` dinamis, light pillar, shockwave, partikel 3D), kelas karakter bersendi `Stickman3D`, dan evaluator koreografi cerita berbasis `timing.json`.
- `scripts/krakatau3d.js` — modul **Three.js 3D Mode Peristiwa Sejarah `krakatau`**: terrain pesisir dataran tinggi `120×144` bilinear (`KRAKATAU_HEIGHT_GRID`), laut Selat Sunda, Gunung Krakatau + kolom abu Plinian + cincin gelombang kejut, burung menjauh, dinding tsunami, 5 rumah panggung pesisir kosong, lampion memorial, prop globe + kabut sulfur + gelombang kejut atmosfer ≥7×, serta kemunculan Anak Krakatau (1927).
- `scripts/scene.html` — viewport `1080×1920` WebGL2 + 2D HUD canvas (vignette, opening title card, kartu fakta sejarah overlay, kartu refleksi penutup, badge grey draft, caption kontras tinggi sinkron VO).
- `scripts/render.mjs` — CLI renderer headless Node.js (`puppeteer-core` + Chrome WebGL2 + local HTTP server) yang mendukung bukti 1 frame uji (`--test-frame`), frame per beat (`--beat-frames-dir`), sekuens frame (`--sequence`), grey draft (`--mode grey`), pratinjau frame (`--frames-only`), dan streaming frame penuh langsung ke `ffmpeg` + mux audio AAC.
- `scripts/package.json` — dependensi Node (`three`, `puppeteer-core`).
- *(Arsip v1)* `scripts/stickman_engine.py` — engine pseudo-3D Pillow v1 dipertahankan sebagai pembanding historis.

---

## 1. Prinsip 3D Sungguhan (2D-in-3D Ala SEGMENT ZERO v2)

Setiap adegan v2 wajib menggunakan ruang 3D sejati dengan enam pilar berikut:

1. **Geometri Dunia 3D Asli (Bukan Lapisan 2D Datar)**
   - **Terrain Heightmap 3D**: `PlaneGeometry` beresolusi tinggi (minimal `120×144` segmen) yang dibentuk dari grid vertex heightmap bersama (`getTerrainHeight(x, z)` memakai interpolasi bilinear atas grid vertex yang sama dengan mesh terrain) menjadi lantai lembah, jalur setapak berliku, dan tebing bukit kiri-kanan-belakang dengan *vertex color* & *flat shading* bergaya miniatur.
   - **Properti 3D**: pohon pinus 3D bertingkat (`ConeGeometry` + batang), batu faset 3D (`DodecahedronGeometry`), rambu kayu 3D bertekstur kanvas (`ZONA 0`), semak/bunga 3D, serta cincin puncak gunung jauh.
   - **Seluruh objek ditempatkan tepat di elevasi permukaan mesh `getTerrainHeight(x, z)`** agar tidak pernah melayang atau tenggelam.
2. **Pencahayaan 3D & Bayangan Asli (*Real Shadow Maps*)**
   - Wajib mengaktifkan `renderer.shadowMap.enabled = true` dengan `THREE.PCFSoftShadowMap`.
   - Gunakan `DirectionalLight` utama dengan peta bayangan `2048×2048`, bias & `normalBias` terkalibrasi (bebas *shadow acne*), serta **texel snapping** pada target cahaya mengikuti pusat aksi agar bayangan tidak berenang (*shadow swimming*), dipadukan `HemisphereLight` dingin (biru-ungu/slate) sehingga bayangan tetap bernuansa dingin dan tidak hitam mati.
   - Tambahkan `PointLight` dinamis pada objek cerita (mis. kristal) agar cahaya memantul secara nyata ke terrain, batu, pohon, dan tubuh karakter.
3. **Atmosfer & Kedalaman 3D**
   - Gunakan `THREE.FogExp2` agar pegunungan dan pepohonan jauh menyatu halus ke horizon senja.
   - Lengkapi dengan kubah langit gradien (*custom `ShaderMaterial`*), bulan berpendar, bintang, dan awan 3D yang bergerak pelan.
4. **Kamera 3D Mengorbit & Mendolly Sungguhan**
   - Kamera `PerspectiveCamera` wajib menggunakan FOV ramah potret 9:16 (`54°–59°`) dan melakukan kombinasi **dolly-in/out**, **orbit melingkari subjek (`angle` berubah signifikan sehingga pohon, rambu, dan gunung berotasi dalam paralaks 3D nyata)**, serta **crane up/down**.
   - **Aturan Anti-Clipping Terrain**: selalu pastikan `camera.position.y >= getTerrainHeight(camX, camZ) + 2.0` agar kamera tidak pernah menembus bukit saat mengorbit.
5. **Karakter Stickman 2D-in-3D Bersendi (`Stickman3D`)**
   - **Proporsi Khas & Ground Clamp Kaki Wajib**: kepala bulat besar, torso tunik berwarna, lengan/kaki garis gelap bersendi (bahu, siku, pinggul, lutut, telapak/tangan bulat) yang **semuanya melempar bayangan 3D asli (`castShadow = true`)** + *ground contact shadow* lembut di bawah kaki. Setiap frame setelah pose diterapkan, posisi dunia kedua kaki dihitung dan root karakter diangkat/disesuaikan via **ground clamp** agar kaki stance terendah tepat menyentuh permukaan terrain (dikecualikan saat pose melompat/*jump arc*).
   - **Wajah 2D Ekspresif di Ruang 3D**: mata oval putih besar, pupil terarah (dengan kuantisasi halus + hysteresis anti-pop), alis, dan mulut dinamis (`neutral`, `curious`, `surprised`, `speaking`, `amazed`, `happy`) dirender tajam pada `CanvasTexture` di sisi depan kepala, ditambah *inverted-hull black toon outline* pada kepala, torso, tangan, dan topi/beanie/syal 3D agar terbaca seperti kartun 2D yang hidup di panggung 3D dari sudut orbit mana pun.
6. **Grey Draft 3D Blockout (`--mode grey`)**
   - Mode `grey` mengubah seluruh material menjadi tanah liat abu-abu netral studio (*clay matte*), langit/kabut abu-abu datar, tanpa efek partikel/glow, namun tetap mempertahankan pencahayaan + bayangan 3D + sudut kamera + caption untuk validasi *staging* sebelum render final.

---

## 2. Prinsip Kehalusan Gerak

Pelajaran utama dari transisi prototipe v2 ke produksi cerita penuh (`45–60 detik`) adalah bahwa **3D sungguhan saja tidak cukup jika gerak masih kaku atau framing terlalu jauh/gelap**. Setiap adegan wajib menerapkan enam prinsip kehalusan gerak berikut:

1. **Siklus Jalan & Lari Biomekanis (Anti-Kaku & Anti-Foot-Sliding)**
   - **Fase langkah terikat jarak tempuh**: hitung `walkPhase` dari jarak perpindahan aktual (bukan sekadar `t * const`) dan blend `intensity` ke `0` saat karakter berhenti agar kaki tidak pernah meluncur (*foot-sliding*).
   - **Koordinasi seluruh tubuh**: kaki melangkah bergantian, lengan berayun **berlawanan arah** dengan tekukan siku alami, lutut menekuk saat fase ayun (*swing recovery*) & mendarat, pergelangan kaki (*ankle pitch*) miring alami saat *heel-strike/toe-off*.
   - **Bobbing & Counter-Twist**: pinggul naik-turun pada frekuensi ganda (`-cos(2 * phase)`) mengikuti puncak *mid-stance*, disertai goyangan pinggul lateral halus, *counter-twist* bahu berlawanan dengan pinggul (`torsoYaw`), serta kepala yang sedikit miring dan mengangguk mengikuti irama langkah (`headRoll`, `headPitch`).
2. **Transisi Pose Selalu Di-Ease + Antisipasi Sebelum Aksi Besar**
   - **Zero Pose Snapping**: jangan pernah mengganti pose dengan `if/else` diskret. Representasikan setiap pose sebagai kamus sudut sendi lengkap (`hipY`, `torsoPitch/Yaw/Roll`, `head`, `leg/knee/ankle`, `arm/elbow`) lalu interpolasikan mulus dengan `smootherstep` / `easeInOutCubic` via `blendPose(poseA, poseB, alpha)` selama `0.30–0.65 detik`.
   - **Prinsip Antisipasi**: sisipkan pose *crouch/coil* singkat (`0.22–0.35 detik`, pinggul sedikit turun, lutut menekuk, lengan tertarik) sebelum aksi besar (memanggil/melambai, mulai berlari, menerjang melindungi kristal, atau melompat senang) agar gerak terasa berbobot dan ekspresif.
3. **Gerak Idle Hidup (Tidak Pernah Membeku)**
   - Saat karakter diam, aktifkan napas halus (`hipY` & skala dada `breathScale` sinusoidal pelan ~`2.3 rad/s`), ayunan rileks lengan, kedipan mata periodik alami (~setiap `3.5 detik`, kecuali saat mata melebar kaget/takjub), serta sesekali menoleh pelan melihat sekitar.
4. **Ekspresi Dinamis, Pelacakan Pupil 3D & Lip-Sync Dialog**
   - Ekspresi wajah berubah halus mengikuti beat cerita (`neutral` → `curious` → `surprised` → `worried` → `determined` → `amazed` → `happy` / `relieved`), lengkap dengan rona pipi hangat saat lega/senang.
   - **Pupil mengikuti objek 3D**: hitung vektor 3D lokal dari kepala karakter ke posisi target (`crystalPos`, teman, atau titik jejak cahaya) sehingga rotasi kepala dan pergeseran pupil benar-benar tertuju pada objek yang dilihat.
   - **Animasi mulut berbicara (*lip-sync*)**: saat karakter berdialog di `timing.json` (`speaking_windows`), gerakkan bukaan mulut dengan ritme suku kata multi-frekuensi sambil tetap mempertahankan ekspresi mata & alis.
5. **Kamera Spline Kontinyu, Framing Lebih Dekat & Properti Foreground**
   - **Kamera C1-Kontinyu**: gunakan interpolasi *cubic Hermite / Catmull-Rom spline* (`sampleSplineKeys`) melintasi keyframe kamera sehingga dolly, orbit, dan crane mengalir halus tanpa jeda/hentakan kecepatan antar segmen.
   - **Framing Potret 9:16 Lebih Dekat & Penuh**: gunakan `radius ≈ 6.2–8.2` dan `FOV 44°–48°` dengan target dan ketinggian kamera selalu **relatif terhadap elevasi tanah lokal `getTerrainHeight(tx, tz)`** (pastikan `smoothstep` pada heightmap memakai arah naik `edge0 < edge1` agar lembah tidak terangkat). Isi area foreground bawah dengan rumput 3D bergoyang, batu kecil, semak, dan bunga liar agar karakter tampak besar dan separuh bawah frame tidak pernah kosong.
   - **Pencahayaan Senja Lebih Cerah & Bebas Shadow Acne**: padukan langit gradien senja aprikot-ungu-indigo dengan `HemisphereLight` lavender-biru (`~1.3`), `DirectionalLight` hangat (`~1.8`), fill depan lembut, serta `shadow.normalBias ≈ 0.14` agar lereng lembah bersih dari artefak garis bayangan.
6. **Efek Partikel & Lingkungan Reaktif**
   - Kristal memancarkan denyut ritmis, gelombang cahaya (*shockwave ring*) yang menyebar dengan `easeOutCubic`, partikel melayang naik yang ikut tertiup miring saat badai angin, serta rangkaian *Jejak Cahaya* yang menyala beruntun dengan easing. Properti alam (pohon, rumput, bunga, syal) ikut bergoyang sinkron dengan `windStrength`.

---

## 3. Alur Produksi Voice-First (6 Tahap Wajib)

Ikuti urutan ini secara disiplin agar visual, caption, dan suara 100% sinkron:

### Tahap 1 — Cerita & Naskah VO
- Untuk **video uji singkat (`18–20 detik`)**: premis 1 kalimat + 3–4 kalimat narasi.
- Untuk **video cerita penuh (`45–60 detik`)**: struktur 6 beat (*Hook 3 detik kuat* → *mendekat hati-hati* → *memanggil teman + dialog pendek* → *eskalasi konflik* → *payoff emosional* → *penutup + CTA pertanyaan komentar*) dengan naskah **±130–150 kata** Bahasa Indonesia (narasi + 1–2 dialog karakter pendek).

### Tahap 2 — VOICE FIRST (`audio_pipeline.py`) — Kunci Timing Sebelum Render!
**JANGAN merender video sebelum audio VO selesai dibuat dan durasinya terkunci.**
1. Jalankan `audio_pipeline.py` (`--story full` atau `--story short`) menggunakan `edge-tts` suara Indonesia (`id-ID-ArdiNeural` atau `id-ID-GadisNeural`).
2. Skrip otomatis:
   - Mengukur durasi pasti setiap kalimat VO & dialog karakter, menyusun jeda napas alami, dan menulis `timing.json` lengkap dengan `speaking_windows` (untuk animasi mulut) dan `landmarks` cerita.
   - Memecah tiap kalimat menjadi beat caption 1–2 baris yang **terikat langsung ke timestamp mulai & selesai VO**.
   - Mensintesis **musik pad ambient multi-babak** (otomatis *ducking* di bawah suara VO) + **SFX momen kunci** (nyala kristal hook, denyut langkah, deru angin badai, ledakan cahaya payoff, denting jejak cahaya), lalu mencampurnya menjadi `master_audio.wav` & `master_audio.m4a`.

### Tahap 3 — Bukti Jalur Headless (`--test-frame`)
Sebelum render panjang, wajib jalankan `--test-frame` untuk memastikan Chrome headless WebGL 2.0 + shadow map berfungsi dan mencetak info renderer + waktu per frame.

### Tahap 4 — Grey Draft 3D (`--mode grey --frames-only`)
Render frame grey draft dan periksa secara visual:
1. Apakah kamera bebas dari clipping terrain dan karakter berada pada proporsi besar & seimbang?
2. Apakah tidak ada tumpang-tindih kepala/topi karakter saat interaksi dekat?
3. Apakah foreground bawah terisi properti dan caption tidak menabrak karakter?

### Tahap 5 — Pratinjau Frame Final & Render Penuh + Mux Audio
1. Render dulu frame pratinjau final (`--frames-only`: `hook`, `tengah`, `eskalasi`, `akhir`) dan inspeksi visual untuk menyempurnakan pencahayaan, ekspresi, lip-sync, pose, dan efek.
2. Jalankan render penuh `render.mjs --mode final --timing ... --audio ... --output ... --workers 2`: setiap frame `1080×1920` dialirkan langsung ke `ffmpeg` (`libx264`, `yuv420p`, `30 fps`) dan dimux dengan audio `AAC` (`48 kHz`, stereo, `192 kbps`).

### Tahap 6 — Verifikasi Teknis & Quality Gate
Verifikasi MP4 keluaran menggunakan `ffprobe` (pastikan stream video **dan** stream audio ada, codec cocok, durasi video ≈ durasi audio) serta inspeksi ulang 4 frame PNG final (`hook`, `tengah`, `eskalasi`, `akhir`).

---

## 4. Spesifikasi Teknis Video & Audio

### Video
| Parameter | Nilai Wajib | Catatan |
| :--- | :--- | :--- |
| **Resolusi** | `1080 × 1920` px | Vertikal 9:16 (Shorts / Reels / TikTok) |
| **Framerate** | `30 fps` | Deterministik via `window.renderAt(i / 30)` |
| **Durasi** | `18–20 dtk` (uji) / `45–60 dtk` (cerita penuh) | 540–1800 frame |
| **Video Codec** | `libx264` (`H.264`), `yuv420p` | Kompatibel universal iOS/Android/web |
| **Kualitas** | `CRF 18`, `-movflags +faststart` | Tajam untuk garis toon 3D & caption |
| **Skala WebGL (`glScale`)** | `1.0` (native `1080 × 1920`) | Wajib `1.0` untuk render produksi agar bebas shimmer upscale |
| **Renderer** | Three.js WebGL2 (`PCFSoftShadowMap`, `2048×2048` texel-snapped, `ACESFilmicToneMapping`) | Chrome headless `--use-gl=angle --use-angle=swiftshader` |

### Audio (Wajib Ada di v2+)
| Parameter | Nilai Wajib | Catatan |
| :--- | :--- | :--- |
| **Codec & Format** | `AAC` (`mp4a`), `48000 Hz`, Stereo (`2 ch`), `192 kbps` | Dimux langsung ke kontainer MP4 |
| **Voice-Over (VO)** | `edge-tts` Bahasa Indonesia (`id-ID-ArdiNeural` / `id-ID-GadisNeural`) | Dominan & jernih di tengah (center) |
| **Musik Latar** | Pad ambient sintetis multi-babak (stereo, harmoni berkembang) | *Auto-ducking* (~-8 dB ekstra) saat VO berbicara |
| **Efek Suara (SFX)** | Denyut kristal + deru angin badai + ledakan kilau + jejak cahaya | Sinkron tepat pada landmark `timing.json` |
| **Sinkronisasi** | Durasi audio & video identik (±0.05 detik), bebas clipping (peak ≤ -1 dBFS) | Diverifikasi lewat `ffprobe` |

### Aturan Judul & Caption
- **Opening Title Banner (`0.0–1.9s`)**: banner ringkas di zona langit atas (`y ≈ 126 px`) agar aksi hook 3 detik pertama tetap 100% terlihat jelas, memudar mulus sebelum puncak flash hook.
- **Caption Sinkron VO**: sans-serif tebal (auto-fit hingga `64 px`, aman dalam lebar `930 px`), 1–2 baris, rata tengah di safe zone bawah (`y ≈ 1545 px`), stroke hitam + drop shadow, warna putih (`#FFFFFF`) untuk narasi, kuning emas (`#FFD93D`) untuk dialog/klimaks/CTA (lengkap dengan pill nama pembicara pada dialog), serta cyan/koral untuk penekanan efek cerita.

---

## 5. Perintah CLI Lengkap (Cerita Penuh 45–60 Detik)

```bash
# 0. Instalasi dependensi
pip install --quiet edge-tts imageio-ffmpeg numpy
npm --prefix .agents/skills/stickman-2d-in-3d/scripts install --no-audit --no-fund

# 1. Tahap VOICE FIRST — hasilkan VO Indonesia (~130-150 kata) + ambient pad + SFX + timing.json
python3 .agents/skills/stickman-2d-in-3d/scripts/audio_pipeline.py \
  --story full \
  --out-dir renders/.tmp/audio_full \
  --voice id-ID-ArdiNeural \
  --rate "+11%" \
  --intro-hold 0.35

# 2. Bukti jalur headless WebGL (1 frame uji)
node .agents/skills/stickman-2d-in-3d/scripts/render.mjs \
  --mode final \
  --timing renders/.tmp/audio_full/timing.json \
  --test-frame renders/.tmp/test-proof.png

# 3. Tahap GREY DRAFT 3D Blockout
node .agents/skills/stickman-2d-in-3d/scripts/render.mjs \
  --mode grey \
  --timing renders/.tmp/audio_full/timing.json \
  --frames-only \
  --frame-grey renders/.tmp/full-frame-grey.png

# 4. Render penuh 1080x1920 @ 30fps (default --gl-scale 1.0) + Mux Audio AAC + 4 Frame PNG pemeriksaan
node .agents/skills/stickman-2d-in-3d/scripts/render.mjs \
  --mode final \
  --timing renders/.tmp/audio_full/timing.json \
  --audio renders/.tmp/audio_full/master_audio.wav \
  --output renders/cahaya-di-lembah-penuh.mp4 \
  --frame-hook renders/full-frame-hook.png \
  --frame-tengah renders/full-frame-tengah.png \
  --frame-eskalasi renders/full-frame-eskalasi.png \
  --frame-akhir renders/full-frame-akhir.png \
  --workers 2

# 5. Verifikasi stream video + audio dengan ffprobe
ffprobe -v error -show_entries format=duration,size:stream=codec_type,codec_name,width,height,r_frame_rate,pix_fmt,sample_rate,channels,duration -of default=noprint_wrappers=1 renders/cahaya-di-lembah-penuh.mp4
```

---

## 6. Checklist Kualitas v2+ (Quality Gate)

- [ ] **Bukti Headless WebGL**: Frame uji `--test-frame` berhasil dengan WebGL 2.0 + `Shadows: true` tanpa error konsol.
- [ ] **Kontak Kaki & Konsistensi Terrain (Wajib)**: Kaki tidak boleh menembus permukaan terrain (ground clamp wajib pada setiap frame kecuali pose melompat/*jump arc*), dengan resolusi mesh terrain minimal `120×144` dan fungsi tinggi permukaan bilinear yang berbagi grid vertex yang sama dengan mesh terrain.
- [ ] **Stabilitas Bayangan & Bebas Shimmer (Wajib)**: Shadow map `2048×2048` (`PCFSoftShadowMap`) harus *texel-snapped* mengikuti pusat aksi agar bebas *shadow swimming*; `glScale` produksi wajib `1.0` (native `1080×1920`, tanpa upscale); redraw wajah menggunakan kuantisasi halus/hysteresis agar bebas pop.
- [ ] **Kehalusan Gerak**: Siklus jalan/lari biomekanis (anti foot-sliding), transisi pose selalu ber-easing + antisipasi, gerak idle bernapas/berkedip/menoleh, pelacakan pupil 3D, dan lip-sync dialog berfungsi alami.
- [ ] **Framing & Pencahayaan**: Kamera spline C1 kontinyu, karakter besar dalam frame 9:16 tanpa terpotong, pencahayaan senja terang & kaya warna bebas *shadow acne*, dan foreground bawah terisi rumput/batu/bunga.
- [ ] **Scene 3D & Efek Dinamis**: Terrain heightmap 3D, pohon/batu/rambu 3D, kabut `FogExp2`, bayangan asli `PCFSoftShadowMap`, efek angin/daun, denyut & shockwave kristal ber-easing, serta jejak cahaya menyala beruntun.
- [ ] **Alur Grey Draft → Final**: Frame grey draft telah dirender dan diperiksa sebelum render penuh serta dibandingkan dengan 4 frame final (`hook`, `tengah`, `eskalasi`, `akhir`).
- [ ] **Voice-First & Audio Lengkap**: VO Bahasa Indonesia (`edge-tts`) jernih, musik pad ambient auto-ducking, SFX momen kunci sinkron, dan caption + lip-sync mengikuti `timing.json`.
- [ ] **Verifikasi `ffprobe`**: Video `h264` `yuv420p` `1080×1920` `30 fps` **dan** Audio `aac` `48000 Hz` stereo terdeteksi dengan durasi cocok (`45–60 detik` untuk cerita penuh).

