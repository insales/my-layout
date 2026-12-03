import { readFlag } from './settings.js';
import { readPlaceholderStyles } from './widget-layout.js';

export const dockSelector = '[data-ml-dock="top"], [data-ml-dock="bottom"]';
export const afterHeaderAttribute = 'data-ml-dock-after-header';
export const stateAttribute = 'data-ml-dock-state';
export const measuringAttribute = 'data-ml-dock-measuring';

const contentSelector = '[data-ml-dock-content]';
const fixedContainingBlockProperties = [
  'transform', 'translate', 'rotate', 'scale', 'perspective', 'filter', 'backdrop-filter',
];
const contentTransformProperties = ['transform', 'translate', 'rotate', 'scale'];
const willChangeProperties = new Set([...fixedContainingBlockProperties, 'contain', 'content-visibility']);

export function findContent(wrapper) {
  const contents = [...wrapper.children].filter((child) => child.matches(contentSelector));
  if (contents.length === 1) {
    return contents[0];
  }

  return null;
}

export function isEnabled(wrapper) {
  return readFlag(getComputedStyle(wrapper), '--ml-dock-enabled');
}

export function hasFixedContainingBlock(wrapper, containingBlocks) {
  for (let ancestor = wrapper; ancestor; ancestor = ancestor.parentElement) {
    if (!containingBlocks.has(ancestor)) {
      const style = getComputedStyle(ancestor);
      const hasEffect = fixedContainingBlockProperties.some((property) => hasEffectOn(style, property));
      const hasContainment = /\b(layout|paint|strict|content)\b/.test(style.contain) ||
        style.contentVisibility === 'auto' || style.contentVisibility === 'hidden';
      const anticipatesEffect = style.willChange.split(',').some((property) => willChangeProperties.has(property.trim()));
      containingBlocks.set(ancestor, hasEffect || hasContainment || anticipatesEffect);
    }

    if (containingBlocks.get(ancestor)) {
      return true;
    }
  }

  return false;
}

export function measureNaturalGeometry({ wrapper, content, layout }) {
  const style = getComputedStyle(content);
  if (style.position === 'absolute' || style.position === 'fixed' ||
      contentTransformProperties.some((property) => hasEffectOn(style, property))) {
    return null;
  }

  const rect = content.getBoundingClientRect();
  const anchor = layout ? rect : wrapper.getBoundingClientRect();
  if (rect.height <= 0 || rect.width <= 0 || anchor.width <= 0) {
    return null;
  }

  return {
    height: rect.height,
    width: fixedWidth(style, rect.width),
    padding: [style.paddingTop, style.paddingRight, style.paddingBottom, style.paddingLeft].join(' '),
    deltaTop: rect.top - anchor.top,
    deltaLeft: rect.left - anchor.left,
    reserve: getComputedStyle(wrapper).height,
    wrapperHeight: anchor.height,
    placeholderStyles: layout ? readPlaceholderStyles(style, rect) : null,
  };
}

function hasEffectOn(style, property) {
  const value = style.getPropertyValue(property);
  return value !== '' && value !== 'none';
}

function fixedWidth(style, borderBoxWidth) {
  if (style.boxSizing === 'border-box') {
    return borderBoxWidth;
  }

  const horizontalInsets = [style.paddingLeft, style.paddingRight, style.borderLeftWidth, style.borderRightWidth];
  return Math.max(0, borderBoxWidth - horizontalInsets.reduce((total, width) => total + parseFloat(width), 0));
}

export function readAnchor(pair) {
  const usePlaceholder = pair.placeholder && !pair.wrapper.hasAttribute(measuringAttribute);
  const anchor = (usePlaceholder ? pair.placeholder : pair.wrapper).getBoundingClientRect();
  const { deltaTop, deltaLeft, height } = pair.geometry;
  const top = anchor.top + deltaTop;
  const dock = { pair, top, bottom: top + height, left: anchor.left + deltaLeft, height };

  if (pair.afterHeader) {
    const header = pair.wrapper.previousElementSibling?.getBoundingClientRect();
    dock.headerBottom = header?.height > 0 ? header.bottom : null;
  }
  return dock;
}
