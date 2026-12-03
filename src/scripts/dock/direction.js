import { stateAttribute } from './pair.js';

const defaultThreshold = 12;
const slideDuration = 200;
const openOverlaySelector = 'dialog[open]' +
  (globalThis.CSS?.supports('selector(:popover-open)') ? ', [popover]:popover-open' : '');

export function createScrollSampler() {
  let previous;

  return {
    sample(position, maximum) {
      const limit = Math.max(0, maximum);
      const current = Math.min(limit, Math.max(0, position));
      const lastPosition = previous === undefined ? current : Math.min(previous, limit);
      previous = current;
      return current - lastPosition;
    },
  };
}

export function updateDirectionRule(pair) {
  const style = getComputedStyle(pair.wrapper);
  const value = style.getPropertyValue('--ml-dock-show-on-scroll').trim();
  const direction = !pair.afterHeader && (value === 'up' || value === 'down') ? value : null;
  const thresholdValue = style.getPropertyValue('--ml-dock-scroll-threshold').trim();
  const threshold = /^(?:\d+(?:\.\d+)?|\.\d+)(?:px)?$/.test(thresholdValue)
    ? Math.max(1, parseFloat(thresholdValue))
    : defaultThreshold;

  const recallsOnScroll = pair.side === 'top' && direction === 'up';
  if (pair.direction !== direction || pair.threshold !== threshold || pair.recallsOnScroll !== recallsOnScroll) {
    pair.directionTravel = null;
    pair.recallDistance = null;
  }
  pair.direction = direction;
  pair.recallsOnScroll = recallsOnScroll;
  pair.threshold = threshold;
  pair.slides = (pair.afterHeader || direction !== null) &&
    style.getPropertyValue('--ml-dock-scroll-animation').trim() === 'slide';
  pair.keepVisible = ['1', 'true'].includes(style.getPropertyValue('--ml-dock-keep-visible').trim());
  const parent = pair.wrapper.parentElement;
  pair.overlayScope = pair.wrapper.closest('.layout') ?? (parent === document.body ? pair.wrapper : parent);
}

export function advanceSlide(slide, target, time) {
  const distance = Math.max(0, time - slide.time) / slideDuration;
  const visible = slide.target > slide.visible
    ? Math.min(slide.target, slide.visible + distance)
    : Math.max(slide.target, slide.visible - distance);

  return { visible, target, time };
}

export function planTopRecall({ pair, top, bottom }, edge, scrollDelta) {
  if (top >= edge) {
    pair.recallDistance = null;
    return 'flow';
  }

  if (pair.wrapper.getAttribute(stateAttribute) === 'docked' || keepsDirectionVisible(pair)) {
    return 'dock';
  }

  if (bottom > edge) {
    pair.recallDistance = null;
    return 'flow';
  }

  if (pair.recallDistance == null || scrollDelta > 0) {
    pair.recallDistance = 0;
  } else {
    pair.recallDistance -= scrollDelta;
  }
  if (pair.recallDistance >= pair.threshold) {
    return 'recall';
  }

  return 'flow';
}

export function shouldConceal(pair, scrollDelta) {
  if (!pair.direction || pair.wrapper.getAttribute(stateAttribute) !== 'docked') {
    return false;
  }

  if (scrollDelta !== 0) {
    const direction = scrollDelta > 0 ? 'down' : 'up';
    const travel = pair.directionTravel ??= { direction, distance: 0, hidden: false };
    if (travel.direction !== direction) {
      travel.direction = direction;
      travel.distance = 0;
    }

    travel.distance += Math.abs(scrollDelta);
    if (travel.distance >= pair.threshold) {
      travel.hidden = direction !== pair.direction;
    }
  }

  return Boolean(pair.directionTravel?.hidden) && !keepsDirectionVisible(pair);
}

function keepsDirectionVisible(pair) {
  return pair.keepVisible || pair.content.contains(document.activeElement) ||
    Boolean(pair.content.querySelector('[aria-expanded="true"]')) ||
    Boolean(pair.overlayScope?.querySelector(openOverlaySelector));
}
