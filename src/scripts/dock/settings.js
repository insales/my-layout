/** @param {CSSStyleDeclaration} style
 * @param {'--ml-dock-enabled' | '--ml-dock-keep-visible'} property
 * @returns {boolean}
 */
export function readFlag(style, property) {
  const value = style.getPropertyValue(property).trim();
  return value === '1' || value === 'true';
}

/** @param {CSSStyleDeclaration} style @returns {'top' | 'bottom' | null} */
export function readLayoutSide(style) {
  const value = style.getPropertyValue('--ml-dock-layout').trim();
  return value === 'top' || value === 'bottom' ? value : null;
}

/** @param {CSSStyleDeclaration} style @returns {'up' | 'down' | null} */
export function readScrollDirection(style) {
  const value = style.getPropertyValue('--ml-dock-show-on-scroll').trim();
  return value === 'up' || value === 'down' ? value : null;
}

/** @param {CSSStyleDeclaration} style @returns {'instant' | 'slide'} */
export function readScrollAnimation(style) {
  const value = style.getPropertyValue('--ml-dock-scroll-animation').trim();
  return value === 'slide' ? 'slide' : 'instant';
}

/** @param {CSSStyleDeclaration} style @returns {number} */
export function readScrollThreshold(style) {
  const value = style.getPropertyValue('--ml-dock-scroll-threshold').trim();
  const match = /^(\d+(?:\.\d+)?|\.\d+)(?:px)?$/.exec(value);
  if (!match) return 12;

  const pixels = Number(match[1]);
  return Number.isFinite(pixels) ? Math.max(1, pixels) : 12;
}
