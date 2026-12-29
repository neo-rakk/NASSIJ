// Browser-only progressive enhancement. Appends to the camera asset, never executed on the server.
export const scanDeskScript = String.raw`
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
    if (!(input instanceof HTMLInputElement) || input.name !== 'code' || !/^NASSIJT?1:[0-9a-f-]{36}\.[A-Za-z0-9_-]{43}$/.test(input.value)) return;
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
      const destination = new URL(form.action, location.href);
      if (destination.origin !== location.origin || !/\/(scan|scan\/advanced)$/.test(destination.pathname)) throw new Error('unexpected scan destination');
      const response = await fetch(destination, { method:'POST', body:payload, mode:'same-origin', credentials:'same-origin', redirect:'error', cache:'no-store' });
      const parsed = new DOMParser().parseFromString(await response.text(), 'text/html');
      const next = parsed.querySelector('[data-scan-content]');
      if (!next || !response.headers.get('content-type')?.includes('text/html')) throw new Error('unexpected response');
      // A non-2xx response cannot confirm a scan, even if a proxy returns a stale
      // positive HTML body. Keep the server error/form but never show its verdict.
      if (!response.ok) next.querySelectorAll('[data-scan-verdict]').forEach((node) => node.remove());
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
