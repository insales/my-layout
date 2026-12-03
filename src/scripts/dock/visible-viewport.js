export const viewportProbeAttribute = 'data-ml-dock-viewport';

export function createViewportProbe() {
  const probe = document.createElement('span');
  probe.setAttribute(viewportProbeAttribute, '');
  document.documentElement.append(probe);
  return probe;
}

export function readVisibleViewport(probe, visualViewport) {
  const fixed = probe.getBoundingClientRect();
  let { top, right, bottom, left } = fixed;

  if (visualViewport?.height > 0 && visualViewport.width > 0 && visualViewport.scale === 1) {
    top = Math.max(top, visualViewport.offsetTop);
    left = Math.max(left, visualViewport.offsetLeft);
    bottom = Math.min(bottom, visualViewport.offsetTop + visualViewport.height);
    right = Math.min(right, visualViewport.offsetLeft + visualViewport.width);
  }

  return {
    top,
    left,
    width: Math.max(0, right - left),
    height: Math.max(0, bottom - top),
    fixedLeft: fixed.left,
    inset: { top: top - fixed.top, bottom: fixed.bottom - bottom },
  };
}
