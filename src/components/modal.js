import { el } from '../utils/sanitize.js';

/**
 * Display an accessible confirmation modal and resolve to `true` (confirmed) or `false` (cancelled).
 * @param {{ title: string, message: string, confirmLabel?: string, cancelLabel?: string, danger?: boolean }} options
 * @returns {Promise<boolean>}
 */
export function confirmAction({
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  danger = false
}) {
  return new Promise((resolve) => {
    const previousFocus = document.activeElement;

    const cleanup = (result) => {
      document.removeEventListener('keydown', onKeyDown);
      overlay.remove();
      if (previousFocus && typeof previousFocus.focus === 'function') {
        previousFocus.focus();
      }
      resolve(result);
    };

    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        cleanup(false);
      }
    };

    const confirmBtn = el('button', {
      className: `btn ${danger ? 'btn-danger' : 'btn-primary'}`,
      text: confirmLabel,
      attrs: { type: 'button' },
      on: { click: () => cleanup(true) }
    });

    const cancelBtn = el('button', {
      className: 'btn',
      text: cancelLabel,
      attrs: { type: 'button' },
      on: { click: () => cleanup(false) }
    });

    const dialog = el(
      'div',
      {
        className: 'modal-dialog',
        attrs: {
          role: 'dialog',
          'aria-modal': 'true',
          'aria-labelledby': 'modal-confirm-title'
        },
        on: { click: (e) => e.stopPropagation() }
      },
      [
        el('div', { className: 'modal-header' }, [
          el('h3', { className: 'modal-title', text: title, attrs: { id: 'modal-confirm-title' } })
        ]),
        el('div', { className: 'modal-body' }, [el('p', { text: message })]),
        el('div', { className: 'modal-footer' }, [cancelBtn, confirmBtn])
      ]
    );

    const overlay = el(
      'div',
      {
        className: 'modal-overlay',
        on: { click: () => cleanup(false) }
      },
      [dialog]
    );

    document.addEventListener('keydown', onKeyDown);
    document.body.appendChild(overlay);
    cancelBtn.focus();
  });
}

/**
 * Open a custom accessible modal dialog and return a `close()` controller.
 */
export function openModal({ title, content, maxWidth = '520px', onClose = null }) {
  const previousFocus = document.activeElement;
  let closed = false;

  const close = () => {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKeyDown);
    overlay.remove();
    if (previousFocus && typeof previousFocus.focus === 'function') {
      previousFocus.focus();
    }
    if (typeof onClose === 'function') {
      onClose();
    }
  };

  const onKeyDown = (event) => {
    if (event.key === 'Escape') {
      close();
    }
  };

  const closeBtn = el('button', {
    className: 'btn btn-sm',
    text: 'Close',
    attrs: { type: 'button', 'aria-label': 'Close modal' },
    on: { click: close }
  });

  const dialog = el(
    'div',
    {
      className: 'modal-dialog',
      attrs: {
        role: 'dialog',
        'aria-modal': 'true',
        style: `max-width: ${maxWidth}; max-height: 90vh; overflow-y: auto;`
      },
      on: { click: (e) => e.stopPropagation() }
    },
    [
      el('div', { className: 'modal-header', attrs: { style: 'display:flex;align-items:center;justify-content:space-between;gap:12px;' } }, [
        el('h3', { className: 'modal-title', text: title }),
        closeBtn
      ]),
      el('div', { className: 'modal-body' }, [content])
    ]
  );

  const overlay = el(
    'div',
    {
      className: 'modal-overlay',
      on: { click: close }
    },
    [dialog]
  );

  document.addEventListener('keydown', onKeyDown);
  document.body.appendChild(overlay);
  return { close };
}
