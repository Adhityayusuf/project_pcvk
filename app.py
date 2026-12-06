"""Web klasifikasi Batik Tulis vs Batik Cap.

Menjalankan:
    pip install -r requirements.txt
    python app.py
Lalu buka http://localhost:5000
"""

from pathlib import Path

import joblib
from flask import Flask, jsonify, render_template, request

from batik_utils import (
    GLCM_PROPERTIES_PATCH,
    detect_feature_set,
    predict,
)

BASE_DIR = Path(__file__).resolve().parent
MODEL_PATH = BASE_DIR / 'model' / 'model3.joblib'

ALLOWED_EXTENSIONS = {'jpg', 'jpeg', 'png', 'webp', 'bmp'}
MAX_CONTENT_LENGTH = 20 * 1024 * 1024  # 20 MB

app = Flask(__name__)
app.config['MAX_CONTENT_LENGTH'] = MAX_CONTENT_LENGTH
app.config['SEND_FILE_MAX_AGE_DEFAULT'] = 0

# Model dimuat sekali saat server start.
model = None
feature_set = None
model_error = None
model_config = {}

try:
    raw_model = joblib.load(MODEL_PATH)

    if isinstance(raw_model, dict) and 'model' in raw_model:
        # Format model baru (model2/model3): dict berisi model + parameter preprocessing.
        model = raw_model['model']
        raw_classes = raw_model.get('classes')
        if raw_classes:
            label_map = {idx: name for idx, name in enumerate(raw_classes)}
        else:
            # Sesuai script training: y = 1 untuk Cap, y = 0 untuk Tulis.
            label_map = {0: 'Batik Tulis', 1: 'Batik Cap'}

        model_config = {
            'patch': raw_model.get('patch_size', raw_model.get('patch')),
            'max_patches': raw_model.get('max_patch', raw_model.get('max_patches', 8)),
            'use_sharpen': raw_model.get('use_sharpen', False),
            'glcm_levels': raw_model.get('glcm_levels', 16),
            'glcm_properties': GLCM_PROPERTIES_PATCH,
            'lbp_method': 'nri_uniform',
            'lbp_p': raw_model.get('lbp_p', 8),
            'lbp_r': raw_model.get('lbp_r', 1),
            'label_map': label_map,
        }
    else:
        # Format model lama: pipeline sklearn langsung.
        model = raw_model

    feature_set = detect_feature_set(model)
except Exception as error:  # noqa: BLE001 - tampilkan penyebab ke pengguna
    model_error = str(error)


def allowed_file(filename):
    return '.' in filename and filename.rsplit('.', 1)[1].lower() in ALLOWED_EXTENSIONS


@app.route('/')
def index():
    return render_template(
        'index.html',
        model_ready=model is not None,
        model_error=model_error,
        feature_set=feature_set,
    )


@app.route('/predict', methods=['POST'])
def predict_route():
    if model is None:
        return jsonify({
            'error': f'Model gagal dimuat: {model_error}',
        }), 500

    if 'image' not in request.files:
        return jsonify({'error': 'Tidak ada gambar yang diunggah.'}), 400

    file = request.files['image']
    if file.filename == '':
        return jsonify({'error': 'Nama file kosong. Pilih gambar terlebih dahulu.'}), 400

    if not allowed_file(file.filename):
        return jsonify({
            'error': 'Format file tidak didukung. Gunakan JPG, JPEG, PNG, WEBP, atau BMP.',
        }), 400

    try:
        result = predict(model, feature_set, file.read(), model_config)
    except ValueError as error:
        return jsonify({'error': str(error)}), 400
    except Exception as error:  # noqa: BLE001
        app.logger.exception('Gagal memproses gambar')
        return jsonify({'error': f'Gagal memproses gambar: {error}'}), 500

    confidence = result['confidence']
    return jsonify({
        'label': result['label'],
        'confidence': None if confidence is None else round(confidence * 100, 2),
        'feature_set': result['feature_set'],
        'patches': result.get('patches'),
        'resized_fallback': result.get('resized_fallback', False),
        'out_of_distribution': result.get('out_of_distribution', False),
        'warning': result.get('warning'),
    })


@app.errorhandler(413)
def file_too_large(_error):
    return jsonify({'error': 'Ukuran gambar melebihi 20 MB.'}), 413


import os

if __name__ == '__main__':
    if model is None:
        print(f'[PERINGATAN] Model gagal dimuat: {model_error}')
    else:
        print(f'Model dimuat. Fitur yang digunakan: {feature_set}')
        if model_config:
            print(f'Konfigurasi model: {model_config}')
    port = int(os.environ.get('PORT', 5000))
    app.run(host='0.0.0.0', port=port, debug=False)
