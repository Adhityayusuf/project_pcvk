(function () {
  'use strict';

  var MAX_SIZE = 20 * 1024 * 1024;
  var ALLOWED_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/bmp', 'image/x-ms-bmp'];
  var ALLOWED_EXT_RE = /\.(jpe?g|png|webp|bmp)$/i;

  var form = document.getElementById('upload-form');
  var dropzone = document.getElementById('dropzone');
  var input = document.getElementById('image-input');
  var preview = document.getElementById('preview');
  var previewImage = document.getElementById('preview-image');
  var fileName = document.getElementById('file-name');
  var removeButton = document.getElementById('remove-button');
  var submitButton = document.getElementById('submit-button');
  var spinner = document.getElementById('spinner');
  var errorBox = document.getElementById('error-box');
  var warningBox = document.getElementById('warning-box');
  var result = document.getElementById('result');
  var resultLabel = document.getElementById('result-label');
  var confidenceBlock = document.getElementById('confidence-block');
  var confidenceValue = document.getElementById('confidence-value');
  var confidenceBar = document.getElementById('confidence-bar');
  var confidenceNote = document.getElementById('confidence-note');
  var featureSet = document.getElementById('feature-set');
  var patchInfo = document.getElementById('patch-info');
  var resetButton = document.getElementById('reset-button');

  var selectedFile = null;
  var objectUrl = null;
  var loading = false;

  function showError(message) {
    errorBox.textContent = message;
    errorBox.hidden = false;
  }

  function clearError() {
    errorBox.hidden = true;
    errorBox.textContent = '';
  }

  function setLoading(value) {
    loading = value;
    submitButton.disabled = value || !selectedFile;
    spinner.hidden = !value;
    submitButton.querySelector('.button__label').textContent =
      value ? 'Memproses...' : 'Periksa Gambar';
  }

  function validateFile(file) {
    if (!file) {
      return 'Tidak ada file yang dipilih.';
    }
    var validType = file.type && ALLOWED_TYPES.indexOf(file.type.toLowerCase()) !== -1;
    var validExt = file.name && ALLOWED_EXT_RE.test(file.name);
    if (!validType && !validExt) {
      return 'Format file tidak didukung. Gunakan JPG, PNG, WEBP, atau BMP.';
    }
    if (file.size > MAX_SIZE) {
      return 'Ukuran gambar melebihi 20 MB.';
    }
    return null;
  }

  function resetPreview() {
    selectedFile = null;
    input.value = '';
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
      objectUrl = null;
    }
    preview.hidden = true;
    previewImage.removeAttribute('src');
    fileName.textContent = '';
    submitButton.disabled = true;
    setLoading(false);
  }

  function clearResult() {
    result.hidden = true;
    resultLabel.textContent = '';
    if (warningBox) {
      warningBox.hidden = true;
      warningBox.textContent = '';
    }
    confidenceBar.style.width = '0%';
    confidenceBar.classList.remove('is-low', 'is-very-low');
  }

  function resetAll() {
    clearError();
    clearResult();
    resetPreview();
  }

  function handleFile(file) {
    clearError();
    clearResult();

    var error = validateFile(file);
    if (error) {
      resetPreview();
      showError(error);
      return;
    }

    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
    }
    objectUrl = URL.createObjectURL(file);
    selectedFile = file;

    previewImage.src = objectUrl;
    fileName.textContent = file.name;
    preview.hidden = false;
    submitButton.disabled = false;
  }

  function confidenceTone(percent) {
    if (percent >= 75) {
      return { className: '', note: 'Model cukup yakin dengan hasil identifikasi.' };
    }
    if (percent >= 55) {
      return { className: 'is-low', note: 'Keyakinan sedang. Sebaiknya gunakan gambar yang lebih jelas.' };
    }
    return { className: 'is-very-low', note: 'Keyakinan rendah. Coba gunakan gambar dengan tekstur yang lebih jelas.' };
  }

  function showResult(data) {
    resultLabel.textContent = data.label;

    if (typeof data.confidence === 'number') {
      confidenceBlock.hidden = false;
      var percent = Math.max(0, Math.min(100, data.confidence));
      confidenceValue.textContent = percent.toFixed(2) + '%';

      var tone = confidenceTone(percent);
      confidenceBar.classList.remove('is-low', 'is-very-low');
      if (tone.className) {
        confidenceBar.classList.add(tone.className);
      }
      confidenceNote.textContent = tone.note;

      // Beri jeda singkat agar transisi lebar terlihat.
      requestAnimationFrame(function () {
        confidenceBar.style.width = percent + '%';
      });
    } else {
      confidenceBlock.hidden = true;
      confidenceBar.style.width = '0%';
    }

    if (warningBox) {
      if (data.warning) {
        warningBox.textContent = data.warning;
        warningBox.hidden = false;
      } else {
        warningBox.hidden = true;
        warningBox.textContent = '';
      }
    }

    featureSet.textContent = (data.feature_set || '—').replace(/\+/g, ' + ');
    if (data.patches) {
      patchInfo.textContent = 'Patch: ' + data.patches;
      patchInfo.hidden = false;
    } else {
      patchInfo.hidden = true;
    }
    result.hidden = false;
    result.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  /* ---------------------------- Event: upload --------------------------- */

  input.addEventListener('change', function () {
    if (input.files && input.files.length > 0) {
      handleFile(input.files[0]);
    }
  });

  ['dragenter', 'dragover'].forEach(function (eventName) {
    dropzone.addEventListener(eventName, function (event) {
      event.preventDefault();
      event.stopPropagation();
      dropzone.classList.add('is-dragover');
    });
  });

  ['dragleave', 'drop'].forEach(function (eventName) {
    dropzone.addEventListener(eventName, function (event) {
      event.preventDefault();
      event.stopPropagation();
      dropzone.classList.remove('is-dragover');
    });
  });

  dropzone.addEventListener('drop', function (event) {
    if (event.dataTransfer && event.dataTransfer.files.length > 0) {
      handleFile(event.dataTransfer.files[0]);
    }
  });

  removeButton.addEventListener('click', function () {
    resetAll();
  });

  resetButton.addEventListener('click', function () {
    resetAll();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  /* --------------------------- Event: submit ---------------------------- */

  form.addEventListener('submit', function (event) {
    event.preventDefault();

    if (loading) {
      return;
    }
    if (!selectedFile) {
      showError('Pilih gambar terlebih dahulu.');
      return;
    }

    clearError();
    clearResult();
    setLoading(true);

    var data = new FormData();
    data.append('image', selectedFile, selectedFile.name);

    fetch('/predict', {
      method: 'POST',
      body: data
    })
      .then(function (response) {
        return response.json()
          .catch(function () {
            throw new Error('Respons server tidak valid.');
          })
          .then(function (body) {
            if (!response.ok) {
              throw new Error(body.error || 'Terjadi kesalahan pada server.');
            }
            return body;
          });
      })
      .then(function (body) {
        showResult(body);
      })
      .catch(function (error) {
        showError(error.message || 'Gagal memproses gambar. Coba lagi.');
      })
      .finally(function () {
        setLoading(false);
      });
  });
})();
