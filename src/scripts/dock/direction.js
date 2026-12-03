const defaultThreshold = 12;
const slideDuration = 200;
const openOverlaySelector = 'dialog[open]' +
  (globalThis.CSS?.supports('selector(:popover-open)') ? ', [popover]:popover-open' : '');

export function createScrollDirection() {
  let previous;
  let movement = { direction: null, distance: 0 };

  return {
    sample(position, maximum) {
      const limit = Math.max(0, maximum);
      const current = Math.min(limit, Math.max(0, position));
      const lastPosition = previous === undefined ? current : Math.min(previous, limit);
      if (current !== lastPosition) {
        const direction = current > lastPosition ? 'down' : 'up';
        const distance = Math.abs(current - lastPosition);
        movement = {
          direction,
          distance: direction === movement.direction ? movement.distance + distance : distance,
        };
      }
      previous = current;
      return movement;
    },
  };
}

export function updateDirectionRule(pair) {
  const style = getComputedStyle(pair.wrapper);
  const value = style.getPropertyValue('--ml-dock-show-on-scroll').trim();
  const direction = value === 'up' || value === 'down' ? value : null;
  const thresholdValue = style.getPropertyValue('--ml-dock-scroll-threshold').trim();
  const threshold = /^(?:\d+(?:\.\d+)?|\.\d+)(?:px)?$/.test(thresholdValue)
    ? Math.max(1, parseFloat(thresholdValue))
    : defaultThreshold;

  if (pair.direction !== direction || pair.threshold !== threshold) {
    pair.directionHidden = false;
  }
  pair.direction = direction;
  pair.threshold = threshold;
  pair.slides = direction !== null && style.getPropertyValue('--ml-dock-scroll-animation').trim() === 'slide';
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

export function shouldConceal(pair, movement) {
  if (!pair.direction) {
    return false;
  }

  if (movement.direction && movement.distance >= pair.threshold) {
    pair.directionHidden = movement.direction !== pair.direction;
  }
  if (!pair.directionHidden || pair.keepVisible || pair.content.contains(document.activeElement)) {
    return false;
  }

  return !pair.content.querySelector('[aria-expanded="true"]') &&
    !pair.overlayScope?.querySelector(openOverlaySelector);
}
