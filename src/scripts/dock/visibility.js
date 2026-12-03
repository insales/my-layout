export function isVisible(element, style = getComputedStyle(element)) {
  if (style.visibility !== 'visible') {
    return false;
  }

  if (element.checkVisibility) {
    return element.checkVisibility({ opacityProperty: true });
  }

  for (let node = element; node; node = node.parentElement) {
    const ancestorStyle = node === element ? style : getComputedStyle(node);
    if (Number(ancestorStyle.opacity) === 0 || ancestorStyle.contentVisibility === 'hidden') {
      return false;
    }
  }

  return true;
}
