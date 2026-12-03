function setPanelOffset(panel, height) {
  const side = panel.dataset.fixedPanels;
  if (side === 'top' || side === 'bottom') {
    document.documentElement.style.setProperty(`--fixed-panels-${side}-offset`, `${height}px`);
  }
}

export function initializeFixedPanel(panel) {
  if (!panel.querySelector('.layout')) {
    panel.classList.add('is-no-layouts');
    return;
  }

  setPanelOffset(panel, panel.offsetHeight);
}

export function updateFixedPanel(panel, height) {
  const empty = !panel.querySelector('.layout');
  panel.classList.toggle('is-no-layouts', empty);
  setPanelOffset(panel, empty ? 0 : Math.floor(height));
}
