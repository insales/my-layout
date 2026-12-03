import { initializeFixedPanel, updateFixedPanel } from './fixed-panels.js';

function updateViewportHeight() {
  const height = `${window.innerHeight}px`;
  const style = document.documentElement.style;
  if (style.getPropertyValue('--vh') !== height) {
    style.setProperty('--vh', height);
  }
}

function updateSidebarHeight() {
  const aside = document.querySelector('.page_layout > aside');
  if (!aside) {
    return;
  }

  const sidebar = document.querySelector('[data-sidebar]');
  const topPanel = document.querySelector('[data-fixed-panels="top"]');
  const viewportHeight = window.innerHeight || document.documentElement.clientHeight;
  const availableHeight = viewportHeight - (topPanel?.offsetHeight ?? 0);
  aside.classList.toggle('is-large', sidebar?.offsetHeight > availableHeight);
}

export function startPageLayout() {
  updateViewportHeight();

  const panels = document.querySelectorAll('[data-fixed-panels]');
  const sidebar = document.querySelector('[data-sidebar]');
  panels.forEach(initializeFixedPanel);
  if (sidebar) {
    updateSidebarHeight();
  }

  window.addEventListener('resize', () => {
    updateViewportHeight();
    if (sidebar) {
      updateSidebarHeight();
    }
  });

  if (!window.ResizeObserver || (!panels.length && !sidebar)) {
    return;
  }

  const panelSet = new Set(panels);
  const observer = new ResizeObserver((entries) => {
    for (const { target, contentRect } of entries) {
      if (panelSet.has(target)) {
        updateFixedPanel(target, contentRect.height);
      }
    }

    if (sidebar) {
      updateSidebarHeight();
    }
  });

  panels.forEach((panel) => observer.observe(panel));
  if (sidebar) {
    observer.observe(sidebar);
  }
}
