import { el } from '../utils/sanitize.js';

let regionEl = null;

function ensureRegion() {
  if (!regionEl || !document.body.contains(regionEl)) {
    regionEl = el('div', {
      className: 'toast-region',
      attrs: { 'aria-live': 'polite', 'aria-atomic': 'false' }
    });
    document.body.appendChild(regionEl);
  }
  return regionEl;
}

/**
 * Show a transient notification toast using safe DOM nodes.
 * @param {string} message
 * @param {'info' | 'success' | 'error'} [type]
 * @param {number} [durationMs]
 */
export function showToast(message, type = 'info', durationMs = 4500) {
  const region = ensureRegion();
  const variantClass =
    type === 'error' ? 'toast--error' : type === 'success' ? 'toast--success' : '';

  const toast = el(
    'div',
    {
      className: `toast ${variantClass}`.trim(),
      attrs: { role: type === 'error' ? 'alert' : 'status' }
    },
    [
      el('span', { text: message }),
      el('button', {
        className: 'toast-close',
        text: '×',
        attrs: { type: 'button', 'aria-label': 'Dismiss notification' },
        on: {
          click: () => toast.remove()
        }
      })
    ]
  );

  region.appendChild(toast);
  if (durationMs > 0) {
    setTimeout(() => {
      if (toast.parentNode) {
        toast.remove();
      }
    }, durationMs);
  }
}
