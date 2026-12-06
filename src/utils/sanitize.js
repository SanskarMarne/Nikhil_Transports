/**
 * Safe DOM helpers to avoid raw HTML injection of user-entered content.
 */

/**
 * Remove all child nodes from an element safely.
 * @param {HTMLElement} element
 */
export function clearElement(element) {
  while (element.firstChild) {
    element.removeChild(element.firstChild);
  }
}

/**
 * Create a DOM element with safe textContent, attributes, and children.
 * Never assigns innerHTML.
 *
 * @param {string} tagName
 * @param {{ className?: string, text?: string, attrs?: Record<string, string | boolean | number>, on?: Record<string, EventListener> }} [options]
 * @param {(Node|string)[]} [children]
 * @returns {HTMLElement}
 */
export function el(tagName, options = {}, children = []) {
  const node = document.createElement(tagName);
  if (options.className) {
    node.className = options.className;
  }
  if (options.text !== undefined && options.text !== null) {
    node.textContent = String(options.text);
  }
  if (options.attrs) {
    for (const [key, val] of Object.entries(options.attrs)) {
      if (val === false || val === null || val === undefined) continue;
      if (val === true) {
        node.setAttribute(key, '');
      } else {
        node.setAttribute(key, String(val));
      }
    }
  }
  if (options.on) {
    for (const [eventName, handler] of Object.entries(options.on)) {
      node.addEventListener(eventName, handler);
    }
  }
  for (const child of children) {
    if (child === null || child === undefined) continue;
    node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return node;
}

/**
 * Normalize trimmed single-line text input.
 * @param {unknown} value
 * @returns {string}
 */
export function normalizeText(value) {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}
