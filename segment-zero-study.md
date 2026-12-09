# Studi Teknis & Visual: Animasi Ala SEGMENT ZERO (Coded Shorts Studio)

Dokumen ini merangkum hasil studi dari halaman publik [Coded Shorts Studio – Segment Zero](https://codedshorts.com/segment-zero/) (termasuk subhalaman publik `/skill/` dan `/studio/`), upaya peninjauan akun publik Instagram [`@segmentzerostories`](https://www.instagram.com/segmentzerostories), serta rancangan implementasi ulang gaya visual dan alur produksinya menggunakan Python di lingkungan Linux VM ini.

> **Catatan Akses Publik (`@segmentzerostories`)**: Saat diakses tanpa login dari lingkungan ini, halaman `https://www.instagram.com/segmentzerostories` mengembalikan `HTTP ERROR 429` sehingga profil, bio, dan unggahan tidak dapat dibuka secara anonim (sesuai batasan, tidak dilakukan login maupun pembelian apa pun). Oleh karena itu, observasi langsung berasal dari halaman publik `codedshorts.com/segment-zero/`, `/skill/`, dan `/studio/` — termasuk frame 3D interaktif *The Pin Boy's Trench*, perbandingan *Grey Draft vs. Finished Film*, kontrol kamera/cahaya/kostum/caption, serta dokumentasi publik ekosistem format animasi *2D-in-3D stickman/cartoon story Shorts*.

---

## 1. Teknik Inti: Animasi Berbasis Kode (Bukan AI Video Generator)

Kunci utama di balik SEGMENT ZERO / Coded Shorts Studio adalah **tidak digunakannya model AI video generator** (seperti model difusi video yang rawan inkonsistensi karakter dan teks). Sebaliknya, seluruh video dibangun secara **deterministik melalui kode**:

1. **Scene 3D sungguhan dalam kode (`Three.js`)**: Dunia diorama, properti, pencahayaan, kabut atmosfer, dan jalur kamera dibangun sebagai adegan 3D parametrik.
2. **Kompositing & Rendering Frame (`Remotion` + `FFmpeg`)**: Kode menginterpolasi *keyframe* (posisi kamera, pose/aksi karakter, intensitas cahaya, dan timing kata) lalu merender setiap frame secara deterministik ke video vertikal **1080 × 1920 MP4 (H.264)**.
3. **Karakter 2D-in-3D (*Billboarded / Stylized Flat Figures*)**: Alih-alih animasi karakter 3D kompleks yang mahal dan kaku, karakter digambar sebagai figur kartun/stickman sederhana bergaris tebal yang ditempatkan dan bergerak di dalam ruang 3D berperspektif dan bercahaya.
4. **Pemisahan Layer Parametrik**:
   - **Kamera** terpisah dari adegan (`Round` / orbit, `Closer` / dolly, pan vertikal/horizontal, panjang lensa, *focus pull*).
   - **Karakter & Kostum** terpisah dari **Aksi** (di Coded Shorts Studio: 100+ kostum dan 29 aksi; mengganti kostum *Sergeant* menjadi *Granny*, *King*, atau *Cook* mempertahankan akting yang sama persis).
   - **Mood Cahaya** terpisah dari geometri (8 preset cahaya + slider siang–malam).
   - **Teks/Caption** terpisah dari visual sehingga tiap baris bisa diedit dan disinkronkan ulang ke durasi narasi tanpa merender ulang aset 3D.
5. **Iterasi Shot-by-Shot dengan Gate Kualitas**: Agen tidak langsung menebak video final dalam satu prompt. Setiap shot melewati fase *still* → *grey draft / rough animatic* → *final render*, disertai pengecekan otomatis untuk mendeteksi pemotongan kamera kasar (*hard cuts*), fokus yang hilang, atau kejanggalan visual.

---

## 2. Alur Produksi (Production Pipeline)

Pada Coded Shorts Studio dan skill `segment-zero-style`, produksi dipecah menjadi alur bertahap yang disiplin:

| Tahap | Di Coded Shorts Studio | Di Skill (`segment-zero-style`) | Tujuan Utama |
| :--- | :--- | :--- | :--- |
| **0. Setup & Niche** | Aplikasi lokal (Node.js + browser) | `/sz-start` + Step 0 (*Your niche*) | Verifikasi toolchain, uji render shot pendek (~4.6 detik), tentukan panduan gaya kanal. |
| **1. Story / Script** | **Idea → Text** (1 kalimat → 3 opsi kisah / skrip 50–300 kata) | **Step 1 — The story** | Menyusun naskah cepat dengan *hook* di 3 detik pertama, eskalasi, dan *payoff/twist* di akhir. |
| **2. Voice & Timing** | **Voice** (rekam sendiri per kalimat atau unggah audio) | ElevenLabs atau rekaman mandiri | **Mengunci durasi dan ritme bicara lebih dulu**; seluruh shot dan caption mengikuti timing audio. |
| **3. Plan & Grey Draft** | **Plan → Build (Grey draft)** | **Step 2 — Visuals (still → animatic)** | Menyusun *shot list* dan merender **grey draft** (blok geometri polos: silinder, kerucut, bidang tanah sederhana, karakter placeholder) untuk memvalidasi *staging*, komposisi 9:16, dan gerak kamera sebelum membangun detail. |
| **4. Final Film** | **Build (Film)** + Editor interaktif (Camera, People, Light, Words, Props) | **Step 2 — Visuals (final)** + review loop | Menambahkan tekstur diorama, properti, kostum, ekspresi, pencahayaan/mood, efek atmosfer, dan caption. |
| **5. Sound & Export** | **Finish** (MP4 1080×1920 + thumbnail & metadata) | **Step 3 (Sound) & Step 4 (Publish)** | Menambahkan musik latar, SFX potong adegan, *loudness mix* (suara narator selalu dominan), dan ekspor MP4 siap unggah. |

---

## 3. Ciri Visual Khas SEGMENT ZERO

Berdasarkan inspeksi halaman publik `codedshorts.com/segment-zero/` (termasuk demo *The Pin Boy's Trench*) dan format 2D-in-3D stickman story Shorts:

### a. Karakter (Stickman / Cartoon 2D-in-3D)
- **Proporsi**: Kepala bulat/oval besar (sekitar 1/3 hingga 1/2 tinggi total tubuh yang tampak), badan ringkas (bentuk *bean*/seragam sederhana atau torso pendek), lengan dan kaki garis hitam tipis seperti stickman dengan ujung tangan bulat/sarung tangan.
- **Wajah & Ekspresi**: Garis luar (*outline*) hitam tebal, mata oval putih besar dengan pupil kecil agar arah pandangan terbaca jelas di layar ponsel, alis melengkung ekspresif, dan mulut dinamis (teriak, cemas, heran, kagum).
- **Diferensiasi Karakter**: Pembedaan karakter dilakukan lewat siluet aksesoris/kostum ringan yang langsung terbaca (helm, topi, kacamata bulat, kumis, syal, warna seragam) tanpa merusak kesederhanaan figur.

### b. Dunia Diorama
- **Skala Miniatur Vertikal (9:16)**: Set terasa seperti panggung diorama padat namun bersih — ada latar depan (mis. peti kayu, batu, rambu kayu), bidang aksi utama (parit tanah, jalan setapak, bukit kecil), dan latar belakang berjenjang (padang rumput, pagar, siluet pohon/bangunan jauh).
- **Kedalaman Atmosfer**: Elemen jauh memiliki saturasi lebih rendah dan menyatu dengan kabut horizon (*atmospheric haze*), sehingga karakter di bidang tengah selalu "lepas" dari latar belakang.

### c. Kamera
- **Gerakan Kontinyu & Halus**: Kamera jarang diam total; hampir setiap shot memiliki gerak lambat terarah — **Circle/Orbit** (`Round`), **Push in / Dolly in** (`Closer`), **Pull back / Dolly out**, pan, atau perubahan elevasi.
- **Variasi Framing**: Transisi alami dari *Wide establishing* (memperlihatkan konteks diorama) → *Medium shot* (interaksi dua karakter) → *Close on the faces* (momen reaksi/dialog penting) → *Pull back* (klimaks/payoff).

### d. Cahaya & Mood
- **Pencahayaan Bercerita**: Cahaya bukan sekadar penerangan datar, melainkan pembentuk emosi. Preset publik yang terlihat di Studio:
  - *As in the Short* (siang hangat-netral),
  - *Golden hour* (cahaya amber/oranye rendah + kabut emas),
  - *Before a storm* (langit abu-abu sejuk dan warna agak teredam),
  - *Dusk* (bayangan biru-slate dingin berpadu horizon senja hangat),
  - *Foggy night* (biru-teal gelap dengan kabut tebal).
- **Aturan Bayangan**: Bayangan condong ke warna dingin (ungu-biru/slate gelap), tidak pernah hitam pekat mati, sehingga karakter berkontur hitam tetap kontras dan tidak "tenggelam".

### e. Caption
- **Tipografi**: Font sans-serif sangat tebal (*heavy/bold*), ukuran besar, rata tengah di sepertiga bawah layar (~78–85% dari atas, di atas area aman UI Shorts/Reels).
- **Warna & Keterbacaan**: Putih bersih (`#FFFFFF`) atau kuning emas (`#FFD93D`) dengan **outline/stroke hitam tebal** serta *drop shadow* agar tetap tajam di atas tanah terang maupun langit gelap.
- **Panjang Teks**: Ringkas (1–5 kata per beat, maksimal 2 baris), berganti cepat mengikuti kalimat/adegan.

### f. Ritme Shot
- **Hook Cepat (0–2/3 detik)**: Judul atau premis visual langsung menangkap rasa ingin tahu.
- **Pergantian Beat Tiap 2–4 Detik**: Setiap beat menghadirkan perubahan komposisi kamera, pose karakter, atau kejadian baru (*setup → interaksi → eskalasi → reveal/payoff*) dengan kurva interpolasi halus (*ease-in-out*).

---

## 4. Strategi Meniru Teknik Ini dengan Python di Environment Ini

Di VM Linux ini (tanpa GPU/Blender/Remotion, dengan Python 3.12, `Pillow`, dan `imageio-ffmpeg`), teknik SEGMENT ZERO dapat ditiru secara **ringan, cepat, dan 100% deterministik** melalui pendekatan **Pseudo-3D / 2.5D Diorama Engine**:

### a. Proyeksi Kamera Perspektif 3D → 2D
Setiap titik dunia `(X, Y, Z)` diproyeksikan relatif terhadap posisi kamera `(cam_x, cam_y, cam_z)` serta sudut pan/yaw dan pitch:

```text
dx = X - cam_x
dy = Y - cam_y
dz = Z - cam_z
# Rotasi yaw (orbit horizontal) & pitch (tilt vertikal)
u = cx + (x_cam / z_cam) * focal_length
v = cy - (y_cam / z_cam) * focal_length
scale = focal_length / z_cam
```

Dengan satu model kamera ini, gerakan **dolly in/out**, **pan**, **orbit**, dan **crane** otomatis menghasilkan perubahan ukuran objek dan pergeseran perspektif yang konsisten di seluruh adegan.

### b. Lapisan Parallax & Painter's Algorithm (Z-Sorting)
Setiap frame 1080×1920 dirender berlapis dari paling jauh ke paling dekat:
1. **Sky Dome / Gradient**: Gradien langit vertikal sesuai *mood cahaya* + matahari/bulan + bintang/kabut horizon.
2. **Awan & Bukit Jauh (Parallax Layers)**: 2–3 lapisan bukit/pegunungan yang bergeser horizontal dan vertikal dengan faktor paralaks berbeda (`0.12`, `0.28`, `0.50`) serta pewarnaan kabut atmosfer (*atmospheric fade*).
3. **Bidang Tanah Perspektif**: Poligon tanah dan jalur setapak yang titik sudutnya dihitung dari koordinat dunia 3D, dilengkapi pita/kontur bayangan permukaan agar gerak maju-mundur (*dolly*) langsung terasa secara spasial.
4. **Objek & Karakter 2D-in-3D (Z-Sorted)**: Properti (pohon, batu, rambu kayu, benda bercahaya) dan figur stickman diurutkan dari `z_cam` terbesar ke terkecil.
5. **Bayangan Tanah (*Ground Contact Shadow*)**: Sebelum menggambar setiap karakter/properti, digambar elips bayangan lunak di koordinat tanah `(X, 0, Z)` dengan skala proporsional terhadap `scale` dan arah offset berlawanan matahari. Ini adalah elemen paling krusial agar karakter 2D terasa "berpijak" di dunia 3D.
6. **Pencahayaan, Glow & Partikel**: Layer RGBA terpisah untuk pendaran radial (*radial glow*), *rim/bounce light* pada karakter saat mendekati objek bercahaya, gelombang cahaya (*shockwave*), partikel melayang, serta *vignette* halus.
7. **Overlay UI (Title Card & Caption)**: Font bold (`DejaVuSans-Bold` / `LiberationSans-Bold`) dengan `stroke_width` tebal, *drop shadow*, animasi *pop-in*, dan penempatan aman di zona vertikal 9:16.

### c. Mode Grey Draft di Python
Untuk meniru prinsip *"First a grey draft. Then the film"*, skrip renderer menyediakan flag `--mode grey` yang merender adegan yang sama menggunakan blok primitif abu-abu/datar, siluet stickman sederhana, tanpa tekstur maupun glow — sehingga komposisi kamera, timing shot, dan posisi caption dapat dicek dalam beberapa detik sebelum render `--mode final`.

### d. Encoding Video Ringan (Tanpa Penumpukan File Frame)
Alih-alih menulis 540+ file PNG mentah ke disk, frame RGB dari `Pillow` dialirkan langsung (`stdin` pipe) ke proses `ffmpeg` bawaan `imageio-ffmpeg` (`libx264`, `yuv420p`, `30 fps`, `-movflags +faststart`), sembari menyimpan 3 frame PNG pilihan (`awal`, `tengah`, `akhir`) untuk inspeksi visual.

| Aspek | SEGMENT ZERO Asli | Adaptasi Python di VM Ini |
| :--- | :--- | :--- |
| **3D World Engine** | `Three.js` (WebGL) | Proyeksi perspektif 3D→2D + lapisan parallax di `Pillow` |
| **Karakter** | 2D billboarded cartoon/stickman | Figur stickman 2D prosedural bersendi + kostum/aksesoris + ekspresi |
| **Grey Draft** | Blok primitif Three.js | Flag `--mode grey` (blok primitif datar, cepat untuk uji staging) |
| **Pencahayaan** | Light rig + 8 preset mood | Palet mood parametrik + *atmospheric haze* + RGBA radial glow + ground shadow |
| **Kompositing & Export** | `Remotion` → MP4 1080×1920 | Pipe frame Python langsung ke `imageio-ffmpeg` (`H.264`, 1080×1920, 30 fps) |
| **Kecepatan Render** | Menit–jam (termasuk iterasi AI) | Puluhan detik untuk 15–20 detik video 1080×1920 @ 30 fps |
