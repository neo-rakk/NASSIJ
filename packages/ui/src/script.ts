// The little that needs a script: folding the side column, confirming a sensitive action, showing work in progress.
export const uiScript = `
const root = document.documentElement;
const arabic = root.lang === 'ar';
const key = 'nassij-side-collapsed';
const fold = document.querySelector('.nj-collapse');
function apply(collapsed) {
  root.toggleAttribute('data-collapsed', collapsed);
  if (fold) fold.setAttribute('aria-expanded', String(!collapsed));
  for (const link of document.querySelectorAll('.nj-side a[data-label]')) {
    if (collapsed) link.title = link.dataset.label; else link.removeAttribute('title');
  }
}
let stored = false;
try { stored = localStorage.getItem(key) === '1'; } catch {}
apply(stored);
if (fold) fold.addEventListener('click', () => {
  const collapsed = !root.hasAttribute('data-collapsed');
  apply(collapsed);
  try { localStorage.setItem(key, collapsed ? '1' : '0'); } catch {}
});
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  for (const menu of document.querySelectorAll('.nj-menu[open]')) {
    menu.open = false;
    menu.querySelector('summary').focus();
  }
});
document.addEventListener('click', (event) => {
  for (const menu of document.querySelectorAll('.nj-menu[open]')) if (!menu.contains(event.target)) menu.open = false;
});
for (const button of document.querySelectorAll('button[data-copy-target]')) {
  button.addEventListener('click', async () => {
    const target = document.getElementById(button.dataset.copyTarget);
    const status = document.getElementById(button.dataset.copyTarget + '-status');
    if (!target || !status) return;
    try {
      await navigator.clipboard.writeText(target.textContent.trim());
      status.textContent = arabic ? 'تم النسخ.' : 'Clé copiée.';
    } catch {
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(target);
      selection?.removeAllRanges();
      selection?.addRange(range);
      status.textContent = arabic ? 'انسخوا النص المحدد.' : 'Copiez le texte sélectionné.';
    }
  });
}
for (const bar of document.querySelectorAll('.nj-insert')) {
  const form = bar.closest('form');
  if (!form) continue;
  let target = form.querySelector('textarea[name="bodyFr"]');
  form.addEventListener('focusin', (event) => { if (event.target.matches('textarea')) target = event.target; });
  bar.hidden = false;
  bar.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-insert]');
    if (!button || !target) return;
    const before = target.value.slice(0, target.selectionStart);
    const gap = !before || before.endsWith('\\n\\n') ? '' : before.endsWith('\\n') ? '\\n' : '\\n\\n';
    target.setRangeText(gap + button.dataset.insert, target.selectionStart, target.selectionEnd, 'end');
    target.focus();
  });
}
let confirmed;
document.addEventListener('submit', (event) => {
  const button = event.submitter;
  const question = button && button.dataset.confirm;
  if (!question || button === confirmed) return;
  event.preventDefault();
  const dialog = document.createElement('dialog');
  dialog.className = 'nj-dialog';
  const text = document.createElement('p');
  text.textContent = question;
  const actions = document.createElement('div');
  const accept = document.createElement('button');
  accept.type = 'button';
  accept.textContent = button.textContent;
  accept.className = 'nj-btn is-danger';
  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.textContent = arabic ? 'إلغاء' : 'Annuler';
  cancel.className = 'nj-btn is-secondary';
  actions.append(cancel, accept);
  dialog.append(text, actions);
  document.body.append(dialog);
  accept.addEventListener('click', () => {
    dialog.close();
    confirmed = button;
    button.form.requestSubmit(button);
    confirmed = undefined;
  });
  cancel.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => dialog.remove());
  dialog.showModal();
});
`;
