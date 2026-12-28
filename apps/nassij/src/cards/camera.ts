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
    if (!found?.data.startsWith('NASSIJ1:')) return false;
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
        facingMode: { ideal: mode === 'scan' ? 'environment' : 'user' }, width: { ideal: 960 },
      } });
      if (current !== epoch) { opened.getTracks().forEach((track) => track.stop()); return; }
      stream = opened;
      video.srcObject = stream;
      video.hidden = false;
      await video.play();
      if (current !== epoch) return;
      stop.hidden = false;
      if (take) take.hidden = false;
      if (mode === 'scan') {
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
const desk = document.querySelector('[data-scan-desk]');
if (desk) {
  const tools = desk.querySelector('[data-scan-tools]');
  const content = desk.querySelector('[data-scan-content]');
  const feedback = desk.querySelector('[data-scan-feedback]');
  const full = tools.querySelector('[data-scan-fullscreen]');
  const sound = tools.querySelector('[data-scan-sound]');
  const suffix = tools.querySelector('[data-scan-suffix]');
  const say = (fr, ar) => { feedback.textContent = document.documentElement.lang === 'ar' ? ar : fr; };
  tools.hidden = false;
  let pending = false;
  let audio;
  const prepareSound = async () => {
    if (!sound.checked) return;
    try {
      audio ??= new AudioContext();
      await audio.resume();
    } catch { sound.checked = false; say('Signal sonore indisponible.', 'الإشارة الصوتية غير متاحة.'); }
  };
  sound.addEventListener('change', prepareSound);
  const play = (verdict) => {
    if (!sound.checked || !audio || audio.state !== 'running' || !verdict) return;
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.frequency.value = verdict === 'ok' ? 660 : verdict === 'repeat' ? 440 : 260;
    gain.gain.value = 0.06;
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start();
    oscillator.stop(audio.currentTime + 0.12);
  };
  full.addEventListener('click', async () => {
    try {
      if (document.fullscreenElement === desk) await document.exitFullscreen();
      else if (desk.requestFullscreen) await desk.requestFullscreen();
      else throw new Error('unsupported');
    } catch { say('Plein écran indisponible sur ce navigateur.', 'ملء الشاشة غير متاح في هذا المتصفح.'); }
  });
  document.addEventListener('fullscreenchange', () => full.setAttribute('aria-pressed', String(document.fullscreenElement === desk)));
  // Tab is a scan suffix only when explicitly enabled, in the dedicated code field,
  // and only for a complete token. Normal keyboard navigation remains available.
  content.addEventListener('keydown', (event) => {
    if (suffix.value !== 'Tab' || event.key !== 'Tab' || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return;
    const input = event.target;
    if (!(input instanceof HTMLInputElement) || input.name !== 'code' || !/^NASSIJ1:[0-9a-f-]{36}\.[A-Za-z0-9_-]{43}$/.test(input.value)) return;
    event.preventDefault();
    input.form?.requestSubmit();
  });
  content.addEventListener('submit', async (event) => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement) || !form.querySelector('input[name=code]')) return;
    event.preventDefault();
    if (pending) return;
    pending = true;
    const payload = new URLSearchParams(new FormData(form));
    const input = form.querySelector('input[name=code]');
    const buttons = Array.from(content.querySelectorAll('button,input,select')).filter((node) => !node.disabled);
    buttons.forEach((node) => { node.disabled = true; });
    cleanupCameras();
    // The camera cleanup enables its start button; keep all controls disabled until the verdict.
    buttons.forEach((node) => { node.disabled = true; });
    content.querySelectorAll('[data-scan-verdict]').forEach((node) => node.remove());
    say('Vérification en cours…', 'التحقق جارٍ…');
    try {
      await prepareSound();
      const response = await fetch(form.action, { method:'POST', body:payload, credentials:'same-origin', redirect:'error', cache:'no-store' });
      const parsed = new DOMParser().parseFromString(await response.text(), 'text/html');
      const next = parsed.querySelector('[data-scan-content]');
      if (!next || !response.headers.get('content-type')?.includes('text/html')) throw new Error('unexpected response');
      content.replaceChildren(...next.childNodes);
      cleanupCameras = initializeCameras(content);
      const verdict = content.querySelector('[data-scan-verdict]')?.dataset.scanVerdict;
      if (verdict && response.ok) { say('Prêt pour le scan suivant.', 'جاهز للمسح التالي.'); play(verdict); }
      else { say('Contrôle non confirmé. Vérifiez le message.', 'لم يؤكد التحقق. راجعوا الرسالة.'); play('denied'); }
      (content.querySelector('input[name=code][autofocus]') || content.querySelector('input[name=code]'))?.focus();
    } catch {
      // Delivery may be uncertain; never retry a mutation automatically or present success.
      input.value = '';
      buttons.forEach((node) => { node.disabled = false; });
      say('Résultat non confirmé. Vérifiez avant de recommencer.', 'النتيجة غير مؤكدة. تحققوا قبل إعادة المحاولة.');
      play('denied');
      input.focus();
    } finally { pending = false; }
  });
}
`;
