import { esc } from './state.js';

export function toast(msg, action) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.innerHTML = `<span>${esc(msg)}</span>`;
  if (action) {
    const b = document.createElement('button');
    b.textContent = action.label;
    b.onclick = () => {
      action.fn();
      el.remove();
    };
    el.appendChild(b);
  }
  document.getElementById('toasts').appendChild(el);
  setTimeout(() => el.remove(), action ? 5000 : 2600);
}

/** Shows a modal. Resolves true when confirmed. bodyHtml must already be escaped. */
export function confirmModal({ title, bodyHtml, okText = 'OK', danger = false, cancelText = 'Cancel' }) {
  const m = document.getElementById('modal');
  m.innerHTML = `<div class="box"><h2>${esc(title)}</h2><div>${bodyHtml}</div>
    <div class="actions">${cancelText ? `<button class="btn ghost" data-r="0">${esc(cancelText)}</button>` : ''}
    <button class="btn ${danger ? 'delete' : 'primary'}" data-r="1">${esc(okText)}</button></div></div>`;
  m.classList.remove('hidden');
  return new Promise((resolve) => {
    const close = (v) => {
      m.classList.add('hidden');
      m.innerHTML = '';
      document.removeEventListener('keydown', onKey, true);
      resolve(v);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') close(false);
      e.stopPropagation();
    };
    document.addEventListener('keydown', onKey, true);
    m.onclick = (e) => {
      if (e.target === m) close(false);
      const r = e.target.closest('[data-r]');
      if (r) close(r.dataset.r === '1');
    };
  });
}

export const modalOpen = () => !document.getElementById('modal').classList.contains('hidden');
