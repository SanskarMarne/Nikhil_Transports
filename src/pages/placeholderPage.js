import { el, clearElement } from '../utils/sanitize.js';

/**
 * Render a clean Phase 1 placeholder for modules scheduled in Phases 2–7.
 */
export function renderPlaceholderPage(container, route, { navigate }) {
  clearElement(container);

  const panel = el('section', { className: 'placeholder-panel' }, [
    el('div', { className: 'section-header' }, [
      el('div', {}, [
        el('h2', { text: route.label }),
        el('p', { text: route.description })
      ]),
      el('span', { className: 'status-pill status-pill--info', text: `Scheduled: ${route.phase}` })
    ]),
    el('p', {
      text: `This module is part of ${route.phase} in the approved Development Plan and is intentionally stubbed during Phase 1 (Foundation).`
    }),
    el('button', {
      className: 'btn btn-primary',
      text: 'Return to Dashboard',
      attrs: { type: 'button' },
      on: { click: () => navigate('dashboard') }
    })
  ]);

  container.appendChild(panel);
}
