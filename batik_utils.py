"""Utilitas preprocessing dan ekstraksi fitur untuk klasifikasi batik.

Mendukung dua format model:
1. Model lama (`model_batik_terbaik.joblib`): pipeline sklearn langsung.
   - Grayscale + CLAHE, LBP uniform custom (59), GLCM 16 level (24).
2. Model baru (`model_batik_tulis_cap.joblib`): dict berisi `model`, `patch`,
   dan `glcm_levels`.
   - Crop patch `patch` x `patch` tanpa resize (fallback resize bila lebih
     kecil dari `patch`), Grayscale + CLAHE,
     LBP nri_uniform (59), GLCM sesuai `glcm_levels` (24).
"""

import cv2
import numpy as np
from skimage.feature import local_binary_pattern, graycomatrix, graycoprops

# ---------------------------------------------------------------------------
# Konfigurasi LBP
# ---------------------------------------------------------------------------
LBP_P = 8
LBP_R = 1


def create_lbp_mapping(P=8):
    mapping = {}
    index = 0
    for value in range(2 ** P):
        bits = [(value >> i) & 1 for i in range(P)]
        transitions = sum(bits[i] != bits[(i + 1) % P] for i in range(P))
        if transitions <= 2:
            mapping[value] = index
            index += 1
        else:
            mapping[value] = None
    non_uniform_bin = index
    return mapping, non_uniform_bin


LBP_MAPPING, NON_UNIFORM_BIN = create_lbp_mapping(LBP_P)

# Lookup table cepat untuk pemetaan kode LBP 0..255 ke 59 bin uniform
LBP_LUT = np.array(
    [LBP_MAPPING[v] if LBP_MAPPING[v] is not None else NON_UNIFORM_BIN
     for v in range(2 ** LBP_P)],
    dtype=np.int32,
)

# ---------------------------------------------------------------------------
# Konfigurasi GLCM (identik dengan notebook)
# ---------------------------------------------------------------------------
GLCM_LEVELS = 16
GLCM_DISTANCE = [1]
GLCM_ANGLES = [
    0,
    np.pi / 4,
    np.pi / 2,
    3 * np.pi / 4,
]
GLCM_PROPERTIES = [
    'energy',
    'entropy',
    'contrast',
    'correlation',
    'homogeneity',
    'dissimilarity',
]

# Urutan statistik GLCM sesuai script training model baru
# (Implementasi_Batik_Tulis_vs_Cap.ipynb).
GLCM_PROPERTIES_PATCH = [
    'energy',
    'contrast',
    'correlation',
    'homogeneity',
    'dissimilarity',
    'entropy',
]


# ---------------------------------------------------------------------------
# Preprocessing
# ---------------------------------------------------------------------------
def convert_to_grayscale(image):
    return cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)


def apply_clahe(gray_image):
    clahe = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8))
    return clahe.apply(gray_image)


def preprocess_image(image, use_sharpen=False):
    """Grayscale + CLAHE (opsional sharpening sesuai metadata model)."""
    gray = convert_to_grayscale(image)
    enhanced = apply_clahe(gray)
    if use_sharpen:
        kernel = np.array([[0, -1, 0], [-1, 5, -1], [0, -1, 0]], dtype=np.float32)
        enhanced = cv2.filter2D(enhanced, -1, kernel)
    return enhanced


def read_image_from_bytes(file_bytes):
    """Membaca gambar dari bytes upload (pengganti cv2.imread pada notebook)."""
    buffer = np.frombuffer(file_bytes, dtype=np.uint8)
    image = cv2.imdecode(buffer, cv2.IMREAD_COLOR)
    if image is None:
        raise ValueError("Gagal membaca gambar. Pastikan file adalah gambar yang valid.")
    return image


def extract_patches(image, size=256, max_patches=8):
    """Potong gambar menjadi patch `size` x `size` tanpa resize.

    Menggunakan grid tidak tumpang tindih yang digeser ke tengah saat gambar
    cukup besar (>= 2 * size pada kedua sisi). Untuk gambar berukuran sedang
    (antara `size` dan `2 * size`), memakai geseran tumpang tindih agar
    tetap menghasilkan beberapa patch alih-alih hanya 1 patch di tengah.
    """
    height, width = image.shape[:2]
    if height < size or width < size:
        return []

    def _axis_positions(length):
        if length >= 2 * size:
            offset = (length % size) // 2
            return list(range(offset, length - size + 1, size))
        if length >= size + 32:
            return [0, length - size]
        return [(length - size) // 2]

    ys = _axis_positions(height)
    xs = _axis_positions(width)
    coords = [(y, x) for y in ys for x in xs]

    if len(coords) > max_patches:
        indices = np.linspace(0, len(coords) - 1, max_patches).round().astype(int)
        coords = [coords[i] for i in indices]

    return [image[y:y + size, x:x + size] for y, x in coords]


# ---------------------------------------------------------------------------
# Ekstraksi fitur
# ---------------------------------------------------------------------------
def extract_lbp_features(gray_image, method='custom', p=LBP_P, r=LBP_R):
    """Ekstraksi histogram LBP.

    method='custom'     -> mapping uniform ala notebook (model lama)
    method='nri_uniform'-> LBP nri_uniform bawaan scikit-image (model baru)
    """
    if method == 'nri_uniform':
        n_bins = p * (p - 1) + 3
        lbp_codes = local_binary_pattern(
            gray_image,
            P=p,
            R=r,
            method='nri_uniform',
        )
        hist, _ = np.histogram(
            lbp_codes.ravel(),
            bins=n_bins,
            range=(0, n_bins),
        )
        hist = hist.astype(np.float32)
        hist_sum = hist.sum()
        if hist_sum > 0:
            hist /= hist_sum
        return hist

    # Hitung kode LBP dasar (default)
    lbp_raw = local_binary_pattern(
        gray_image,
        P=LBP_P,
        R=LBP_R,
        method='default',
    ).astype(np.uint8)

    # Petakan ke 59 bin uniform
    lbp_uniform = LBP_LUT[lbp_raw]

    # Hitung histogram 59 bin
    hist, _ = np.histogram(
        lbp_uniform.ravel(),
        bins=NON_UNIFORM_BIN + 1,
        range=(0, NON_UNIFORM_BIN + 1),
    )

    # Normalisasi histogram
    hist = hist.astype(np.float32)
    hist_sum = hist.sum()
    if hist_sum > 0:
        hist /= hist_sum
    return hist


def extract_glcm_features(
    gray_image,
    levels=GLCM_LEVELS,
    properties=GLCM_PROPERTIES,
):
    # Kuantisasi grayscale
    quantized = (
        gray_image.astype(np.uint16) * levels // 256
    ).astype(np.uint8)

    # Membentuk matriks GLCM
    glcm = graycomatrix(
        quantized,
        distances=GLCM_DISTANCE,
        angles=GLCM_ANGLES,
        levels=levels,
        symmetric=True,
        normed=True,
    )

    features = []
    for prop in properties:
        if prop == 'entropy':
            values = []
            for angle_index in range(len(GLCM_ANGLES)):
                matrix = glcm[:, :, 0, angle_index]
                probabilities = matrix[matrix > 0]
                entropy = -np.sum(probabilities * np.log2(probabilities))
                values.append(entropy)
            features.extend(values)
        else:
            prop_values = graycoprops(glcm, prop)[0]
            features.extend(prop_values.tolist())

    return np.array(features, dtype=np.float32)


# ---------------------------------------------------------------------------
# Prediksi
# ---------------------------------------------------------------------------
FEATURE_SETS = {
    59: 'LBP',
    24: 'GLCM',
    83: 'LBP+GLCM',
}


def detect_feature_set(model):
    """Menentukan jenis fitur dari jumlah fitur yang diharapkan model."""
    n_features = getattr(model, 'n_features_in_', None)
    if n_features is None:
        raise ValueError(
            "Tidak dapat membaca jumlah fitur model (n_features_in_)."
        )
    if n_features not in FEATURE_SETS:
        raise ValueError(
            f"Jumlah fitur model tidak dikenali: {n_features}. "
            f"Diharapkan salah satu dari {sorted(FEATURE_SETS)}."
        )
    return FEATURE_SETS[n_features]


def build_features(processed_image, feature_set, config=None):
    config = config or {}
    lbp_feature = extract_lbp_features(
        processed_image,
        method=config.get('lbp_method', 'custom'),
        p=config.get('lbp_p', LBP_P),
        r=config.get('lbp_r', LBP_R),
    ).reshape(1, -1)
    glcm_feature = extract_glcm_features(
        processed_image,
        levels=config.get('glcm_levels', GLCM_LEVELS),
        properties=config.get('glcm_properties', GLCM_PROPERTIES),
    ).reshape(1, -1)

    if feature_set == 'LBP':
        return lbp_feature
    if feature_set == 'GLCM':
        return glcm_feature
    return np.hstack([lbp_feature, glcm_feature])


LABEL_DISPLAY = {
    'cap': 'Batik Cap',
    'tulis': 'Batik Tulis',
    'batik cap': 'Batik Cap',
    'batik tulis': 'Batik Tulis',
}


def _format_label(label, label_map=None):
    if label_map:
        mapped = label_map.get(label)
        if mapped is None:
            mapped = label_map.get(int(label)) if isinstance(label, (int, np.integer)) else None
        if mapped is not None:
            label = mapped
    label = str(label).replace('_', ' ').strip()
    return LABEL_DISPLAY.get(label.lower(), label)


def _patch_probabilities(model, features):
    """Mengembalikan (classes, array probabilitas shape (n_samples, n_classes)) atau (classes, None)."""
    classes = list(getattr(model, 'classes_', []))

    if hasattr(model, 'predict_proba'):
        return classes, np.asarray(model.predict_proba(features), dtype=np.float64)

    if hasattr(model, 'decision_function'):
        decision = np.asarray(model.decision_function(features), dtype=np.float64)
        if decision.ndim == 1 or decision.shape[1] == 1:
            scores = decision.ravel()
            p_pos = 1.0 / (1.0 + np.exp(-np.clip(scores, -50.0, 50.0)))
            return classes, np.column_stack([1.0 - p_pos, p_pos])
        shifted = decision - np.max(decision, axis=1, keepdims=True)
        exp = np.exp(shifted)
        return classes, exp / exp.sum(axis=1, keepdims=True)

    return classes, None


def _check_out_of_distribution(model, features):
    """Deteksi apakah fitur sampel jauh dari support vector RBF SVM.

    Pada RBF SVM dengan intercept negatif, sampel di luar distribusi latih
    kehilangan kontribusi kernel dan jatuh ke nilai bias intercept_.
    """
    estimator = model
    transformed = np.asarray(features, dtype=np.float64)
    if hasattr(model, 'steps') and len(model.steps) >= 1:
        if len(model.steps) > 1:
            transformed = model[:-1].transform(transformed)
        estimator = model.steps[-1][1]

    support_vectors = getattr(estimator, 'support_vectors_', None)
    if support_vectors is None or getattr(estimator, 'kernel', None) != 'rbf':
        return False

    diffs = transformed[:, None, :] - support_vectors[None, :, :]
    min_sq_dists = np.sum(diffs * diffs, axis=2).min(axis=1)
    mean_min_dist = float(np.mean(np.sqrt(min_sq_dists)))

    gamma = getattr(estimator, '_gamma', None)
    if gamma is not None:
        mean_max_sim = float(np.mean(np.exp(-float(gamma) * min_sq_dists)))
        if mean_max_sim < 0.42:
            return True

    return mean_min_dist > 8.5


def _confidence_from_model(model, features):
    """Mengembalikan (label, confidence 0..1 atau None)."""
    classes, proba = _patch_probabilities(model, features)
    if proba is not None and len(classes) > 0:
        index = int(np.argmax(proba[0]))
        return classes[index], float(proba[0, index])

    prediction = model.predict(features)[0]
    return prediction, None


def _build_warning(out_of_distribution, resized_fallback):
    warnings = []
    if out_of_distribution:
        warnings.append(
            "Tekstur atau skala gambar berada di luar distribusi data latih model "
            "(misalnya resolusi terlalu kecil, gambar katalog dengan bingkai/teks, "
            "atau tepi terlalu tajam), sehingga RBF SVM cenderung jatuh ke kelas "
            "default Batik Tulis."
        )
    if resized_fallback:
        warnings.append(
            "Ukuran gambar lebih kecil dari 256×256 piksel sehingga di-resize; "
            "gunakan foto close-up kain batik beresolusi lebih tinggi untuk hasil akurat."
        )
    return " ".join(warnings) if warnings else None


def predict(model, feature_set, file_bytes, config=None):
    """Pipeline lengkap: baca bytes -> patch -> preprocessing -> fitur -> prediksi."""
    config = config or {}
    image = read_image_from_bytes(file_bytes)

    patch_size = config.get('patch')
    if patch_size:
        patch_size = int(patch_size)
        max_patches = int(config.get('max_patches', 8))
        patches = extract_patches(image, patch_size, max_patches)
        resized_fallback = False

        # Jika gambar lebih kecil dari patch, resize agar tetap bisa diproses.
        if not patches:
            image = cv2.resize(
                image,
                (patch_size, patch_size),
                interpolation=cv2.INTER_AREA,
            )
            patches = [image]
            resized_fallback = True

        use_sharpen = bool(config.get('use_sharpen', False))
        feature_rows = []
        for patch in patches:
            processed = preprocess_image(patch, use_sharpen=use_sharpen)
            feature_rows.append(build_features(processed, feature_set, config))
        features = np.vstack(feature_rows)

        classes, proba = _patch_probabilities(model, features)
        if proba is not None and len(classes) > 0:
            mean_proba = proba.mean(axis=0)
            best_idx = int(np.argmax(mean_proba))
            label = classes[best_idx]
            confidence = float(mean_proba[best_idx])
        else:
            predictions = model.predict(features)
            positive_class = classes[-1]
            positive_fraction = float(np.mean(predictions == positive_class))
            if positive_fraction >= 0.5:
                label = positive_class
                confidence = positive_fraction
            else:
                label = classes[0]
                confidence = 1.0 - positive_fraction

        ood = _check_out_of_distribution(model, features)
        return {
            'label': _format_label(label, config.get('label_map')),
            'confidence': confidence,
            'feature_set': feature_set,
            'patches': len(patches),
            'resized_fallback': resized_fallback,
            'out_of_distribution': ood,
            'warning': _build_warning(ood, resized_fallback),
        }

    processed = preprocess_image(image, use_sharpen=bool(config.get('use_sharpen', False)))
    features = build_features(processed, feature_set, config)
    label, confidence = _confidence_from_model(model, features)
    ood = _check_out_of_distribution(model, features)
    return {
        'label': _format_label(label, config.get('label_map')),
        'confidence': confidence,
        'feature_set': feature_set,
        'patches': 1,
        'resized_fallback': False,
        'out_of_distribution': ood,
        'warning': _build_warning(ood, False),
    }
