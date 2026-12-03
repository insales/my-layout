const heightUnits = /\d(?:[sld]?v(?:h|b|min|max))\b|\bvar\(\s*--vh\b/i;
const positionedProperties = /^(?:--|(?:width|height|inline-size|block-size|inset|top|right|bottom|left|padding|margin)(?:-|$))/;

export function readViewport(pairs) {
  const conditions = new Map();
  const dockElements = new Set();
  const styleAncestors = new Set();
  let unreadableStyles = false;
  for (const { wrapper, content } of pairs) {
    dockElements.add(wrapper);
    dockElements.add(content);
    for (let ancestor = content; ancestor && !styleAncestors.has(ancestor); ancestor = ancestor.parentElement) {
      styleAncestors.add(ancestor);
    }
  }

  let heightSensitive = [...styleAncestors].some((element) =>
    usesHeight(element.style, !dockElements.has(element)));

  function record({ mediaText }) {
    if (!mediaText) {
      return true;
    }
    if (!conditions.has(mediaText)) {
      conditions.set(mediaText, window.matchMedia(mediaText).matches);
    }
    return conditions.get(mediaText);
  }

  function readRules(rules) {
    for (const rule of rules) {
      if (rule.media && !record(rule.media)) {
        continue;
      }
      if (!heightSensitive && rule.selectorText && rule.style) {
        heightSensitive = affectsDock(rule);
      }
      if (rule.styleSheet) {
        readSheet(rule.styleSheet);
      } else if (rule.cssRules) {
        readRules(rule.cssRules);
      }
    }
  }

  function affectsDock(rule) {
    if (!heightUnits.test(rule.style.cssText)) {
      return false;
    }
    if (rule.selectorText.includes('&')) {
      return usesHeight(rule.style);
    }

    for (const element of styleAncestors) {
      if (element.matches(rule.selectorText) && usesHeight(rule.style, !dockElements.has(element))) {
        return true;
      }
    }
    return false;
  }

  function readSheet(sheet) {
    if (sheet.disabled || !record(sheet.media)) {
      return;
    }

    try {
      readRules(sheet.cssRules);
    } catch (error) {
      if (error.name !== 'SecurityError') {
        throw error;
      }
      unreadableStyles = true;
    }
  }

  for (const sheet of document.styleSheets) {
    readSheet(sheet);
  }
  for (const sheet of document.adoptedStyleSheets ?? []) {
    readSheet(sheet);
  }

  return { width: window.innerWidth, height: window.innerHeight, conditions, unreadableStyles, heightSensitive };
}

export function viewportAffectsGeometry(previous, current) {
  if (!previous || previous.width !== current.width || current.unreadableStyles ||
      (current.height !== previous.height && current.heightSensitive) ||
      previous.conditions.size !== current.conditions.size) {
    return true;
  }

  for (const [condition, matches] of current.conditions) {
    if (previous.conditions.get(condition) !== matches) {
      return true;
    }
  }

  return false;
}

function usesHeight(style, onlyCustomProperties = false) {
  if (!style || !heightUnits.test(style.cssText)) {
    return false;
  }

  for (const property of Array.from(style)) {
    const matches = onlyCustomProperties ? property.startsWith('--') : positionedProperties.test(property);
    if (matches && heightUnits.test(style.getPropertyValue(property))) {
      return true;
    }
  }
  return false;
}
