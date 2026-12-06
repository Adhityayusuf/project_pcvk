(function () {
  'use strict';

  var MAX_SIZE = 20 * 1024 * 1024;
  var ALLOWED_TYPES = [
    'image/jpeg',
    'image/jpg',
    'image/png',
    'image/webp',
    'image/bmp',
    'image/x-ms-bmp'
  ];
  var ALLOWED_EXT_RE = /\.(jpe?g|png|webp|bmp)$/i;

  var form = document.getElementById('upload-form');
  var uploadPanel = document.getElementById('upload-panel');
  var dropzone = document.getElementById('dropzone');
  var input = document.getElementById('image-input');
  var cameraInput = document.getElementById('camera-input');
  var galleryButton = document.getElementById('gallery-button');
  var cameraButton = document.getElementById('camera-button');
  var preview = document.getElementById('preview');
  var previewImage = document.getElementById('preview-image');
  var fileName = document.getElementById('file-name');
  var fileMeta = document.getElementById('file-meta');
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

  var cameraModal = document.getElementById('camera-modal');
  var cameraBackdrop = document.getElementById('camera-backdrop');
  var cameraClose = document.getElementById('camera-close');
  var cameraVideo = document.getElementById('camera-video');
  var cameraSwitch = document.getElementById('camera-switch');
  var cameraCapture = document.getElementById('camera-capture');

  var selectedFile = null;
  var objectUrl = null;
  var loading = false;
  var mediaStream = null;
  var currentFacing = 'environment';

  function isMobileDevice() {
    return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
      navigator.userAgent || ''
    );
  }

  function formatBytes(bytes) {
    if (typeof bytes !== 'number') {
      return '';
    }
    if (bytes < 1024) {
      return bytes + ' B';
    }
    if (bytes < 1024 * 1024) {
      return (bytes / 1024).toFixed(0) + ' KB';
    }
    return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
  }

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
    if (cameraInput) {
      cameraInput.value = '';
    }
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
      objectUrl = null;
    }
    preview.hidden = true;
    if (uploadPanel) {
      uploadPanel.hidden = false;
    }
    previewImage.removeAttribute('src');
    fileName.textContent = '';
    if (fileMeta) {
      fileMeta.textContent = '';
    }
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

    previewImage.onload = function () {
      if (fileMeta) {
        var sizeText = formatBytes(file.size);
        var dimText = previewImage.naturalWidth + ' × ' + previewImage.naturalHeight + ' px';
        fileMeta.textContent = sizeText ? dimText + ' · ' + sizeText : dimText;
      }
    };
    previewImage.src = objectUrl;
    fileName.textContent = file.name || 'foto-batik.jpg';
    if (fileMeta) {
      fileMeta.textContent = formatBytes(file.size);
    }
    preview.hidden = false;
    if (uploadPanel) {
      uploadPanel.hidden = true;
    }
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

  /* ---------------------------- Camera logic ---------------------------- */

  function stopCameraStream() {
    if (mediaStream) {
      mediaStream.getTracks().forEach(function (track) {
        track.stop();
      });
      mediaStream = null;
    }
    if (cameraVideo) {
      cameraVideo.srcObject = null;
    }
  }

  function closeCameraModal() {
    stopCameraStream();
    if (cameraModal) {
      cameraModal.hidden = true;
    }
  }

  function startCameraStream(facingMode) {
    stopCameraStream();
    currentFacing = facingMode || 'environment';

    return navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: currentFacing },
        width: { ideal: 1920 },
        height: { ideal: 1440 }
      },
      audio: false
    }).then(function (stream) {
      mediaStream = stream;
      cameraVideo.srcObject = stream;
      if (cameraModal) {
        cameraModal.hidden = false;
      }
      if (navigator.mediaDevices.enumerateDevices && cameraSwitch) {
        navigator.mediaDevices.enumerateDevices().then(function (devices) {
          var videoInputs = devices.filter(function (d) {
            return d.kind === 'videoinput';
          });
          cameraSwitch.hidden = videoInputs.length < 2;
        }).catch(function () {
          cameraSwitch.hidden = true;
        });
      }
    });
  }

  function openCamera() {
    clearError();

    // Di HP, input capture="environment" membuka aplikasi kamera bawaan dengan autofokus & flash native.
    if (isMobileDevice() && cameraInput) {
      cameraInput.click();
      return;
    }

    if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia && cameraModal) {
      startCameraStream('environment').catch(function () {
        closeCameraModal();
        if (cameraInput) {
          cameraInput.click();
        } else {
          showError('Kamera tidak tersedia atau izin kamera ditolak.');
        }
      });
      return;
    }

    if (cameraInput) {
      cameraInput.click();
    } else {
      showError('Browser tidak mendukung akses kamera.');
    }
  }

  /* ---------------------------- Event: upload --------------------------- */

  input.addEventListener('change', function () {
    if (input.files && input.files.length > 0) {
      handleFile(input.files[0]);
    }
  });

  if (cameraInput) {
    cameraInput.addEventListener('change', function () {
      if (cameraInput.files && cameraInput.files.length > 0) {
        handleFile(cameraInput.files[0]);
      }
    });
  }

  if (galleryButton) {
    galleryButton.addEventListener('click', function () {
      input.click();
    });
  }

  if (cameraButton) {
    cameraButton.addEventListener('click', openCamera);
  }

  if (cameraClose) {
    cameraClose.addEventListener('click', closeCameraModal);
  }

  if (cameraBackdrop) {
    cameraBackdrop.addEventListener('click', closeCameraModal);
  }

  if (cameraSwitch) {
    cameraSwitch.addEventListener('click', function () {
      var nextFacing = currentFacing === 'environment' ? 'user' : 'environment';
      startCameraStream(nextFacing).catch(function () {
        showError('Gagal mengganti kamera.');
        closeCameraModal();
      });
    });
  }

  if (cameraCapture) {
    cameraCapture.addEventListener('click', function () {
      if (!cameraVideo || !cameraVideo.videoWidth) {
        return;
      }
      var canvas = document.createElement('canvas');
      canvas.width = cameraVideo.videoWidth;
      canvas.height = cameraVideo.videoHeight;
      var ctx = canvas.getContext('2d');
      ctx.drawImage(cameraVideo, 0, 0, canvas.width, canvas.height);
      canvas.toBlob(function (blob) {
        closeCameraModal();
        if (!blob) {
          showError('Gagal mengambil gambar dari kamera.');
          return;
        }
        var file = new File([blob], 'kamera-batik.jpg', { type: 'image/jpeg' });
        handleFile(file);
      }, 'image/jpeg', 0.92);
    });
  }

  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && cameraModal && !cameraModal.hidden) {
      closeCameraModal();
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
    data.append('image', selectedFile, selectedFile.name || 'kamera-batik.jpg');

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
