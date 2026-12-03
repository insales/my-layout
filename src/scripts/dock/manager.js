import { stackDocks } from './geometry.js';
import { findPanels, fixedPanelSelector, isEditing, measurePanels } from './insales.js';
import {
  dockSelector, findContent, hasFixedContainingBlock, isEnabled,
  measureNaturalGeometry, measuringAttribute, readAnchor, stateAttribute,
} from './pair.js';
import { observeResizes } from './resize.js';
import { isVisible } from './visibility.js';
import { readViewport, viewportAffectsGeometry } from './viewport.js';

const offsetsSelector = '[data-ml-dock-offsets]';
const discoverySelector = `${dockSelector}, ${offsetsSelector}`;
const stylesheetSelector = 'style, link[rel~="stylesheet"]';
const registrationAttributes = new Set(['data-ml-dock', 'data-ml-dock-content', 'data-ml-dock-offsets', 'data-fixed-panels']);
const sides = ['top', 'bottom'];
const clearedPairStyles = {
  '--ml-dock-reserve': '',
  '--ml-dock-inset': '',
  '--ml-dock-left': '',
  '--ml-dock-width': '',
  '--ml-dock-padding': '',
};

export function startDock() {
  const key = Symbol.for('my-layout.dock');
  if (document[key]) {
    return;
  }

  document[key] = true;
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', observeDock, { once: true });
  } else {
    observeDock();
  }
}

function observeDock() {
  const root = document.documentElement;
  const ownStyles = new WeakMap();
  const createdStyleAttributes = new WeakSet();
  const dirtyPairs = new Set();
  const measuringPairs = [];
  const resizes = observeResizes(dirtyPairs, invalidateConfiguration);
  let pairs = new Map();
  let hasConsumers = false;
  let activePairs = [];
  let measuringOffsets = false;
  let panels = [];
  let panelAncestors = new Set();
  let scrollListening = false;
  let frame = null;
  let viewport;
  let viewportChanged = true;
  let needsDiscovery = true;
  let needsConfiguration = true;
  let needsMeasurement = true;
  let needsResizeTargets = true;

  const mutations = new MutationObserver(handleMutations);
  mutations.observe(root, {
    attributes: true, attributeOldValue: true, childList: true, characterData: true, subtree: true,
  });

  window.addEventListener('resize', onViewportResize);
  window.addEventListener('pageshow', invalidateGeometry);
  document.addEventListener('load', onResourceLoad, true);
  document.addEventListener('widget-css-change:editor', onWidgetSettings);
  requestFrame();

  function requestFrame() {
    if (frame === null) {
      frame = requestAnimationFrame(refresh);
    }
  }

  function invalidateConfiguration() {
    if (needsDiscovery || pairs.size || hasConsumers) {
      needsConfiguration = true;
      requestFrame();
    }
  }

  function invalidateGeometry() {
    needsMeasurement = true;
    needsResizeTargets = true;
    invalidateConfiguration();
  }

  function onViewportResize() {
    viewportChanged = true;
    if (pairs.size || hasConsumers) {
      requestFrame();
    }
  }

  function onResourceLoad(event) {
    if (event.target.matches?.('link[rel~="stylesheet"]')) {
      invalidateGeometry();
    }
  }

  function onWidgetSettings(event) {
    if (markRelatedPairs(event.target)) {
      invalidateConfiguration();
    } else {
      invalidateGeometry();
    }
  }

  function markRelatedPairs(target) {
    let related = false;
    for (const pair of pairs.values()) {
      if (pair.wrapper.contains(target) || target.contains?.(pair.wrapper)) {
        dirtyPairs.add(pair);
        related = true;
      }
    }
    return related;
  }

  function handleMutations(records) {
    for (const record of records) {
      if (record.type === 'attributes') {
        if (isInternalAttributeChange(record)) {
          continue;
        }
        handleAttributeChange(record);
      } else {
        handleContentChange(record);
      }

      invalidateConfiguration();
    }
  }

  function isInternalAttributeChange({ target, attributeName, oldValue }) {
    if (attributeName === stateAttribute || attributeName === measuringAttribute) {
      return true;
    }
    if (attributeName !== 'style') {
      return false;
    }

    const style = target.getAttribute('style');
    return ownStyles.get(target) === style ||
      (target === root && withoutViewportHeight(oldValue) === withoutViewportHeight(style));
  }

  function handleAttributeChange({ target, attributeName }) {
    if (registrationAttributes.has(attributeName)) {
      needsDiscovery = true;
      needsResizeTargets = true;
    }

    if (attributeName.startsWith('aria-')) {
      markRelatedPairs(target);
      return;
    }

    needsResizeTargets = true;
    if (target === root || target === document.body || target.closest('head') || !markRelatedPairs(target)) {
      needsMeasurement = true;
    }
  }

  function handleContentChange(record) {
    const { target, addedNodes, removedNodes } = record;
    const changed = [...addedNodes, ...removedNodes];
    if (record.type === 'childList' && (target.matches?.(dockSelector) || matchesWithin(changed, discoverySelector))) {
      needsDiscovery = true;
      needsResizeTargets = true;
    }

    const element = target.nodeType === Node.ELEMENT_NODE ? target : target.parentElement;
    if (element?.closest('style, head') || matchesWithin(changed, stylesheetSelector)) {
      needsMeasurement = true;
      needsResizeTargets = true;
    } else if (element) {
      markRelatedPairs(element);
    }
  }

  function discoverPairs() {
    const nextPairs = new Map();

    for (const wrapper of document.querySelectorAll(dockSelector)) {
      const content = findContent(wrapper);
      const nestedDock = wrapper.parentElement?.closest(dockSelector) || wrapper.querySelector(dockSelector);
      if (!content || nestedDock || wrapper.closest(fixedPanelSelector)) {
        continue;
      }

      const previous = pairs.get(wrapper);
      if (previous?.content === content) {
        nextPairs.set(wrapper, previous);
      } else {
        nextPairs.set(wrapper, { wrapper, content, geometry: null });
      }
    }

    for (const [wrapper, pair] of pairs) {
      if (nextPairs.get(wrapper) !== pair) {
        release(pair);
      }
    }

    pairs = nextPairs;
    hasConsumers = Boolean(document.querySelector(offsetsSelector));
  }

  function refresh() {
    handleMutations(mutations.takeRecords());
    frame = null;

    if (needsDiscovery) {
      discoverPairs();
      needsDiscovery = false;
    }

    if (pairs.size && (viewportChanged || !viewport)) {
      const current = readViewport(pairs.values());
      if (viewportAffectsGeometry(viewport, current)) {
        needsConfiguration = true;
        needsMeasurement = true;
        needsResizeTargets = true;
      }
      viewport = current;
    }
    viewportChanged = false;

    if (needsConfiguration) {
      configure();
      needsConfiguration = false;
      needsMeasurement = false;
      dirtyPairs.clear();
    }

    if (measuringOffsets) {
      placeDocks();
    }

    for (const pair of measuringPairs) {
      pair.wrapper.removeAttribute(measuringAttribute);
    }
    measuringPairs.length = 0;

    if (hasPanelTransition()) {
      requestFrame();
    }
  }

  function configure() {
    const suspended = isEditing();
    const enabled = [];
    const visible = [];
    const containingBlocks = new Map();

    for (const pair of pairs.values()) {
      const enabledNow = isEnabled(pair.wrapper);
      if (pair.enabled !== enabledNow) {
        needsResizeTargets = true;
        pair.enabled = enabledNow;
      }

      if (enabledNow) {
        enabled.push(pair);
        if (!suspended && isVisible(pair.content) && !hasFixedContainingBlock(pair.wrapper, containingBlocks)) {
          visible.push(pair);
          continue;
        }
      }

      pair.geometry = null;
      release(pair, suspended && enabledNow);
    }

    const toMeasure = visible.filter((pair) => needsMeasurement || dirtyPairs.has(pair) || !pair.geometry);
    for (const pair of toMeasure) {
      if (pair.wrapper.getAttribute(stateAttribute) === 'docked') {
        pair.wrapper.setAttribute(measuringAttribute, '');
        measuringPairs.push(pair);
      }
    }

    for (const pair of toMeasure) {
      pair.geometry = measureNaturalGeometry(pair);
    }

    activePairs = [];
    for (const pair of visible) {
      if (pair.geometry) {
        activePairs.push(pair);
      } else {
        release(pair);
      }
    }

    measuringOffsets = !suspended && (enabled.length > 0 || hasConsumers);
    const nextPanels = measuringOffsets ? findPanels() : [];
    if (!sameNodes(panels, nextPanels)) {
      needsResizeTargets = true;
    }
    updatePanels(nextPanels);

    if (needsResizeTargets) {
      resizes?.update(pairs.values(), suspended ? [] : enabled, panels);
      needsResizeTargets = false;
    }

    updateScrollListener(activePairs.length > 0);
    if (!measuringOffsets) {
      publishOffsets(null);
    }
  }

  function updatePanels(nextPanels) {
    const hadPanels = panels.length > 0;
    panels = nextPanels;
    panelAncestors = new Set();

    for (const panel of panels) {
      for (let ancestor = panel; ancestor; ancestor = ancestor.parentElement) {
        panelAncestors.add(ancestor);
      }
    }

    if (hadPanels !== (panels.length > 0)) {
      const method = panels.length ? 'addEventListener' : 'removeEventListener';
      for (const event of ['transitionrun', 'transitionend', 'transitioncancel']) {
        document[method](event, onPanelTransition);
      }
    }
  }

  function onPanelTransition(event) {
    if (panelAncestors.has(event.target)) {
      requestFrame();
    }
  }

  function hasPanelTransition() {
    for (const node of panelAncestors) {
      const transitions = node.getAnimations?.() ?? [];
      if (transitions.some((animation) =>
        'transitionProperty' in animation && (animation.pending || animation.playState === 'running'))) {
        return true;
      }
    }

    return false;
  }

  function updateScrollListener(listen) {
    if (listen && !scrollListening) {
      window.addEventListener('scroll', requestFrame, { passive: true, capture: true });
    } else if (!listen && scrollListening) {
      window.removeEventListener('scroll', requestFrame, true);
    }
    scrollListening = listen;
  }

  function placeDocks() {
    const viewport = { width: root.clientWidth, height: root.clientHeight };
    const boundaries = measurePanels(panels, viewport);
    const docks = { top: [], bottom: [] };

    for (const pair of activePairs) {
      docks[pair.wrapper.dataset.mlDock].push(readAnchor(pair));
    }

    const stacks = {};
    for (const side of sides) {
      stacks[side] = stackDocks(docks[side], side, boundaries[side], viewport.height);
    }

    for (const side of sides) {
      for (const { pair, left } of docks[side]) {
        const offset = stacks[side].placements.get(pair);
        if (offset === undefined) {
          release(pair);
          continue;
        }

        writeStyles(pair.wrapper, {
          '--ml-dock-reserve': pair.geometry.reserve,
          '--ml-dock-inset': pixels(offset),
          '--ml-dock-left': pixels(left),
          '--ml-dock-width': pixels(pair.geometry.width),
          '--ml-dock-padding': pair.geometry.padding,
        });
        if (pair.wrapper.getAttribute(stateAttribute) !== 'docked') {
          pair.wrapper.setAttribute(stateAttribute, 'docked');
        }
      }
    }

    publishOffsets(stacks);
  }

  function release({ wrapper }, suspended = false) {
    if (suspended) {
      if (wrapper.getAttribute(stateAttribute) !== 'suspended') {
        wrapper.setAttribute(stateAttribute, 'suspended');
      }
    } else if (wrapper.hasAttribute(stateAttribute)) {
      wrapper.removeAttribute(stateAttribute);
    }

    writeStyles(wrapper, clearedPairStyles);
  }

  function publishOffsets(stacks) {
    const properties = {};
    for (const side of sides) {
      for (const property of ['height', 'offset']) {
        properties[`--ml-dock-${side}-${property}`] = stacks ? pixels(stacks[side][property]) : '';
      }
    }
    writeStyles(root, properties);
  }

  function writeStyles(node, properties) {
    const hadStyle = node.hasAttribute('style');
    let changed = false;
    for (const [property, value] of Object.entries(properties)) {
      if (node.style.getPropertyValue(property) !== value) {
        if (value) {
          node.style.setProperty(property, value);
        } else {
          node.style.removeProperty(property);
        }
        changed = true;
      }
    }

    if (changed) {
      if (!hadStyle) {
        createdStyleAttributes.add(node);
      }
      if (createdStyleAttributes.has(node) && node.style.length === 0) {
        node.removeAttribute('style');
        createdStyleAttributes.delete(node);
      }
      ownStyles.set(node, node.getAttribute('style'));
    }
  }
}

function sameNodes(first, second) {
  return first.length === second.length && first.every((node, index) => node === second[index]);
}

function matchesWithin(nodes, selector) {
  return nodes.some((node) => node.matches?.(selector) || node.querySelector?.(selector));
}

function withoutViewportHeight(style) {
  return (style ?? '').replace(/(^|;)\s*--vh:\s*[\d.]+px\s*;/, '$1').trim();
}

function pixels(value) {
  return `${value}px`;
}
