import { panelOffsets } from './geometry.js';
import { isVisible } from './visibility.js';

export const fixedPanelSelector = '[data-fixed-panels]';
const previewPanelSelector = '#insales-panel .shop-insales-panel__content';
const panelSelector = `${previewPanelSelector}, ${fixedPanelSelector}`;

export function isEditing() {
  const classes = document.documentElement.classList;
  const mobilePreview = classes.contains('editor-mobile-state') && classes.contains('editor-mobile-only-view');
  return Boolean(window.__inline_editor_enabled) && !mobilePreview;
}

export function findPanels() {
  return [...document.querySelectorAll(panelSelector)];
}

export function measurePanels(panels, viewport) {
  const visiblePanels = [];

  for (const panel of panels) {
    const style = getComputedStyle(panel);
    if (!isVisible(panel, style)) {
      continue;
    }

    let side;
    if (panel.matches(fixedPanelSelector)) {
      side = panel.dataset.fixedPanels;
      if ((side !== 'top' && side !== 'bottom') || style.position !== 'fixed' || !panel.querySelector('.layout')) {
        continue;
      }
    }

    visiblePanels.push({ rect: panel.getBoundingClientRect(), side });
  }

  return panelOffsets(visiblePanels, viewport);
}
