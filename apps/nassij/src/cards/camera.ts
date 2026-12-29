import { diagnosticCode } from './token.ts';
import { scanDeskScript } from '../../../../packages/ui/src/scan-desk.ts';

export const cameraScript = String.raw`
document.querySelector('[data-print]')?.addEventListener('click', () => window.print());
function initializeCameras(root) {
const cleanups = [];
for (const area of root.querySelectorAll('[data-camera]')) {
  const mode = area.dataset.camera;
  const video = area.querySelector('video');
  const start = area.querySelector('[data-camera-start]');
  const stop = area.querySelector('[data-camera-stop]');
  const take = area.querySelector('[data-camera-take]');
  const status = area.querySelector('[data-camera-status]');
  const file = area.querySelector('input[name=photo]');
  const preview = area.querySelector('canvas');
  const x = area.querySelector('input[name=x]');
  const y = area.querySelector('input[name=y]');
  const code = area.querySelector('input[name=code]');
  const qrFile = area.querySelector('[data-qr-file]');
  const message = (fr, ar) => { status.textContent = document.documentElement.lang === 'ar' ? ar : fr; };
  let stream;
  let epoch = 0;
  let shot;
  const imageFrame = document.createElement('canvas');
  const ctx = imageFrame.getContext('2d', { willReadFrequently: true });

  function close() {
    epoch++;
    stream?.getTracks().forEach((track) => track.stop());
    stream = undefined;
    video.srcObject = null;
    video.hidden = true;
    start.disabled = false;
    stop.hidden = true;
    if (take) take.hidden = true;
  }

  function scan(image, maxWidth = 900) {
    if (!code || !window.jsQR) return false;
    const width = image.videoWidth || image.width;
    const height = image.videoHeight || image.height;
    if (!width || !height) return false;
    const scale = Math.min(1, maxWidth / Math.max(width, height));
    imageFrame.width = Math.max(1, Math.round(width * scale));
    imageFrame.height = Math.max(1, Math.round(height * scale));
    ctx.drawImage(image, 0, 0, imageFrame.width, imageFrame.height);
    const pixels = ctx.getImageData(0, 0, imageFrame.width, imageFrame.height);
    const found = window.jsQR(pixels.data, pixels.width, pixels.height);
    if (mode === 'diagnostic' ? found?.data !== '${diagnosticCode}' : !found?.data.startsWith('NASSIJ1:') && !found?.data.startsWith('NASSIJT1:')) return false;
    code.value = found.data;
    close();
    message('Code lu. Vérifiez la carte pour continuer.', 'تمت قراءة الرمز. تحققوا من البطاقة للمتابعة.');
    code.focus();
    return true;
  }

  function showCrop() {
    if (!shot || !preview) return;
    const size = Math.min(shot.width, shot.height);
    preview.hidden = false;
    preview.getContext('2d').drawImage(shot, (shot.width - size) * Number(x.value) / 100,
      (shot.height - size) * Number(y.value) / 100, size, size, 0, 0, preview.width, preview.height);
  }

  file?.addEventListener('change', async () => {
    shot?.close();
    shot = undefined;
    preview.hidden = true;
    if (!file.files[0] || file.files[0].size > 4 * 1024 * 1024) return;
    try {
      shot = await createImageBitmap(file.files[0], { imageOrientation: 'from-image' });
      showCrop();
    } catch { message('Aperçu indisponible.', 'المعاينة غير متاحة.'); }
  });
  x?.addEventListener('input', showCrop);
  y?.addEventListener('input', showCrop);
  // Manual typing (including a keyboard-wedge reader) supersedes pending camera/image work.
  code?.addEventListener('input', () => { close(); message('', ''); });
  qrFile?.addEventListener('change', async () => {
    // Never leave the previous code ready to be submitted after an unsuccessful new scan.
    close();
    code.value = '';
    const current = epoch;
    const selected = qrFile.files[0];
    if (!selected) return;
    if (selected.size > 8 * 1024 * 1024) {
      message('Image trop volumineuse.', 'الصورة كبيرة جداً.');
      return;
    }
    try {
      const bitmap = await createImageBitmap(selected);
      try {
        if (current === epoch && !scan(bitmap, 1400)) message('Aucun QR NASSIJ lisible.', 'لم يُعثر على رمز نسيج مقروء.');
      } finally { bitmap.close(); }
    } catch { if (current === epoch) message('Image illisible.', 'الصورة غير قابلة للقراءة.'); }
  });
  start.addEventListener('click', async () => {
    if (code) code.value = '';
    const current = ++epoch;
    start.disabled = true;
    try {
      const opened = await navigator.mediaDevices.getUserMedia({ audio: false, video: {
        facingMode: { ideal: mode === 'scan' || mode === 'diagnostic' ? 'environment' : 'user' }, width: { ideal: 960 },
      } });
      if (current !== epoch) { opened.getTracks().forEach((track) => track.stop()); return; }
      stream = opened;
      video.srcObject = stream;
      video.hidden = false;
      await video.play();
      if (current !== epoch) return;
      stop.hidden = false;
      if (take) take.hidden = false;
      if (mode === 'scan' || mode === 'diagnostic') {
        const tick = () => {
          if (current === epoch && stream && !scan(video)) setTimeout(tick, 180);
        };
        tick();
      }
    } catch {
      close();
      message('Caméra indisponible. Utilisez un fichier.', 'الكاميرا غير متاحة. استخدموا ملفاً.');
    }
  });
  stop.addEventListener('click', close);
  cleanups.push(close);
  take?.addEventListener('click', () => {
    if (!video.videoWidth) return;
    imageFrame.width = video.videoWidth;
    imageFrame.height = video.videoHeight;
    ctx.drawImage(video, 0, 0);
    imageFrame.toBlob((blob) => {
      if (!blob) return;
      const selected = new DataTransfer();
      selected.items.add(new File([blob], 'portrait.jpg', { type: 'image/jpeg' }));
      file.files = selected.files;
      file.dispatchEvent(new Event('change'));
    }, 'image/jpeg', 0.85);
    close();
  });
}
return () => cleanups.forEach((close) => close());
}
let cleanupCameras = initializeCameras(document);
window.addEventListener('pagehide', () => cleanupCameras());
` + scanDeskScript;
