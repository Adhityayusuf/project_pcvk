# Deteksi Batik Tulis vs Batik Cap

Web sederhana untuk mengidentifikasi apakah sebuah gambar kain batik termasuk
**Batik Tulis** atau **Batik Cap**, menggunakan model machine learning.

Tidak menggunakan database. Setiap gambar diproses langsung (on-the-fly).

## Cara Menjalankan

```bash
pip install -r requirements.txt
python app.py
```

Buka <http://localhost:5000>, unggah gambar batik, lalu klik **Periksa Gambar**.

## Struktur

```
project_pcvk/
├── model/
│   ├── model_batik_tulis_cap.joblib # model yang dipakai web
│   └── model_batik_terbaik.joblib   # model lama (cadangan)
├── static/
│   ├── style.css
│   └── script.js
├── templates/
│   └── index.html
├── batik_utils.py                   # preprocessing + ekstraksi fitur + prediksi
├── app.py                           # server Flask
└── requirements.txt
```

## Pipeline Prediksi

Model yang dipakai saat ini: `model/model_batik_tulis_cap.joblib`. File ini
berisi `dict` dengan kunci `model`, `patch`, dan `glcm_levels`.

Pipeline di `batik_utils.py` mengikuti script training
`Implementasi_Batik_Tulis_vs_Cap.ipynb`:

1. Baca gambar.
2. **Crop patch 256×256 tanpa resize** (maksimal 8 patch per gambar, grid
   digeser ke tengah dan diambil merata). Gambar lebih kecil dari 256 px
   akan di-resize agar tetap bisa diproses.
3. Tiap patch: Grayscale + CLAHE (`clipLimit=2.0`, `tileGridSize=(8, 8)`).
4. Ekstraksi fitur per patch:
   - **LBP** `nri_uniform` (P=8, R=1) → 59 fitur
   - **GLCM** 32 level, distance=1, 4 arah, urutan statistik:
     energy, contrast, correlation, homogeneity, dissimilarity, entropy → 24 fitur
   - Gabungan → 83 fitur
5. Prediksi tiap patch, lalu **voting mayoritas** untuk menentukan label gambar.
   Confidence = persentase patch yang memilih kelas tersebut.

Jenis fitur dideteksi otomatis dari `model.n_features_in_`
(59 = LBP, 24 = GLCM, 83 = LBP+GLCM).

### Catatan tentang model baru

- Label sesuai training: `0 = Batik Tulis`, `1 = Batik Cap`.
- Model lama tetap didukung: ganti `MODEL_PATH` di `app.py` kembali ke
  `model_batik_terbaik.joblib`.
- `scikit-learn` dipin ke versi 1.6.1 agar cocok dengan model hasil Colab.
- Akurasi pada data testing lokal: **9/11 (81.82%)**.

## Catatan

- Maksimal ukuran gambar 20 MB, format JPG/JPEG/PNG/WEBP/BMP.
- Agar `joblib.load` aman, sebaiknya versi `scikit-learn` di lokal sama dengan
  versi yang dipakai saat training di Colab.
