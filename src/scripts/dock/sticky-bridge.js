export const bridgeAttribute = 'data-ml-dock-bridge';

export function canBridgeTop(pair) {
  const { wrapper, geometry } = pair;
  if (!geometry || wrapper.dataset.mlDock !== 'top' || !matchMedia('(any-pointer: coarse)').matches) {
    return false;
  }

  const style = getComputedStyle(wrapper);
  const parentStyle = getComputedStyle(wrapper.parentElement);
  if (!['block', 'flow-root'].includes(style.display) ||
      !['block', 'flow-root'].includes(parentStyle.display) ||
      style.position !== 'static' || style.writingMode !== 'horizontal-tb' ||
      style.marginBottom !== '0px' || style.maxHeight !== 'none' ||
      style.backgroundColor !== 'rgba(0, 0, 0, 0)' || style.backgroundImage !== 'none' ||
      style.boxShadow !== 'none' ||
      [style.borderTopWidth, style.borderRightWidth, style.borderBottomWidth, style.borderLeftWidth]
        .some((width) => width !== '0px')) {
    return false;
  }

  for (let ancestor = wrapper; ancestor && ancestor !== document.body; ancestor = ancestor.parentElement) {
    const { overflowX, overflowY, contain } = getComputedStyle(ancestor);
    if (overflowX !== 'visible' || overflowY !== 'visible' || /\b(paint|strict|content)\b/.test(contain)) {
      return false;
    }
  }

  return true;
}
