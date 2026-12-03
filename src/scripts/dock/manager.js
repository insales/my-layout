import { readLayoutSide } from './settings.js';
import { advanceSlide, createScrollSampler, planTopRecall, shouldConceal, updateDirectionRule } from './direction.js';
import { stackDocks, visibleDockHeight } from './geometry.js';
import { findPanels, fixedPanelSelector, isEditing, measurePanels } from './insales.js';
import {
  afterHeaderAttribute, dockSelector, findContent, hasFixedContainingBlock, isEnabled,
  measureNaturalGeometry, measuringAttribute, readAnchor, stateAttribute,
} from './pair.js';
import { observeResizes } from './resize.js';
import { bridgeAttribute, canBridgeTop } from './sticky-bridge.js';
import { createViewportProbe, readVisibleViewport, viewportProbeAttribute } from './visible-viewport.js';
import { isVisible } from './visibility.js';
import { readViewport, viewportAffectsGeometry } from './viewport.js';
import {
  fixedLayoutAttribute, hasLayoutOwner, layoutPlaceholderAttribute,
  widgetIdAttribute, widgetLayoutSelector,
} from './widget-layout.js';

const offsetsSelector = '[data-ml-dock-offsets]';
const pairSelector = `${dockSelector}, ${widgetLayoutSelector}`;
const discoverySelector = `${pairSelector}, ${offsetsSelector}`;
const stylesheetSelector = 'style, link[rel~="stylesheet"]';
const registrationAttributes = new Set([
  'data-ml-dock', 'data-ml-dock-content', 'data-ml-dock-offsets', 'data-fixed-panels', afterHeaderAttribute, widgetIdAttribute,
]);
const sides = ['top', 'bottom'];
const scrollRoundingTolerance = 1;
const concealedAttribute = 'data-ml-dock-concealed';
const slideAttribute = 'data-ml-dock-sliding';
const bridgeStyles = {
  '--ml-dock-bridge-reserve': '',
  '--ml-dock-bridge-runway': '',
  '--ml-dock-bridge-top': '',
};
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
  const appliedStyles = new WeakMap();
  const createdStyleAttributes = new WeakSet();
  const inertByDock = new WeakSet();
  const ownInert = new WeakMap();
  const visualViewport = window.visualViewport;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let probe;
  let motionListening = false;
  let scrollSampler = createScrollSampler();
  const stateChanges = new Map();
  let published = { topHeight: 0, bottomHeight: 0, topOffset: 0, bottomOffset: 0 };
  const dirtyPairs = new Set();
  const measuringPairs = [];
  const resizes = observeResizes(dirtyPairs, invalidateConfiguration);
  let pairs = new Map();
  let hasConsumers = false;
  let activePairs = [];
  let measuringOffsets = false;
  let panels = [];
  let panelAncestors = new Set();
  const panelTransitions = new Map();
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
      } else if (!handleContentChange(record)) {
        continue;
      }

      invalidateConfiguration();
    }
  }

  function isInternalAttributeChange({ target, attributeName, oldValue }) {
    if ([stateAttribute, measuringAttribute, concealedAttribute, slideAttribute, bridgeAttribute,
      viewportProbeAttribute, fixedLayoutAttribute, layoutPlaceholderAttribute].includes(attributeName)) {
      return true;
    }
    if (attributeName === 'inert' && ownInert.get(target) === target.inert) {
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
    if (attributeName === 'style') {
      appliedStyles.delete(target);
    }

    if (registrationAttributes.has(attributeName) || (attributeName === 'class' && target.hasAttribute(widgetIdAttribute))) {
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
    if (changed.length && changed.every((node) =>
      node.hasAttribute?.(viewportProbeAttribute) || node.hasAttribute?.(layoutPlaceholderAttribute))) {
      return false;
    }
    if (record.type === 'childList' && (target.matches?.(pairSelector) || matchesWithin(changed, discoverySelector))) {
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
    return true;
  }

  function discoverPairs() {
    const nextPairs = new Map();

    for (const wrapper of document.querySelectorAll(pairSelector)) {
      const authoredContent = wrapper.matches(dockSelector) ? findContent(wrapper) : null;
      const layout = !authoredContent && wrapper.matches(widgetLayoutSelector);
      const content = layout ? wrapper : authoredContent;
      const nestedDock = !layout && (wrapper.parentElement?.closest(dockSelector) || wrapper.querySelector(dockSelector));
      if (!content || nestedDock || wrapper.closest(fixedPanelSelector)) {
        continue;
      }

      const previous = pairs.get(wrapper);
      const side = layout ? previous?.side : wrapper.dataset.mlDock;
      const afterHeader = !layout && side === 'top' && wrapper.hasAttribute(afterHeaderAttribute);
      if (previous?.content === content && previous.layout === layout) {
        previous.side = side;
        previous.afterHeader = afterHeader;
        if (previous.placeholder && wrapper.nextElementSibling !== previous.placeholder) {
          removeLayoutPlaceholder(previous);
          dirtyPairs.add(previous);
        }
        nextPairs.set(wrapper, previous);
      } else {
        nextPairs.set(wrapper, { wrapper, content, side, layout, afterHeader, geometry: null });
      }
    }

    for (const [wrapper, pair] of pairs) {
      if (nextPairs.get(wrapper) !== pair) {
        removeBridge(pair);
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

    const scroll = measuringOffsets || pairs.size || hasConsumers ? readRootScroll() : null;
    if (scroll && (scroll.y < -scrollRoundingTolerance || scroll.y > scroll.maximum + scrollRoundingTolerance)) {
      requestFrame();
      return;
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

    const stacks = measuringOffsets ? placeDocks(scroll) : null;

    for (const pair of measuringPairs) {
      pair.wrapper.removeAttribute(measuringAttribute);
    }
    measuringPairs.length = 0;

    const offsets = publishOffsets(stacks);
    for (const [wrapper, change] of stateChanges) {
      const state = wrapper.getAttribute(stateAttribute);
      const visible = !wrapper.hasAttribute(concealedAttribute);
      const detail = { side: change.side, previousState: change.previousState, state };
      if (visible !== change.previousVisible) {
        detail.previousVisible = change.previousVisible;
        detail.visible = visible;
      }
      if (change.previousState !== state || visible !== change.previousVisible) {
        wrapper.dispatchEvent(new CustomEvent('ml-dock:statechange', { bubbles: true, detail }));
      }
    }
    stateChanges.clear();

    if (offsets) {
      document.dispatchEvent(new CustomEvent('ml-dock:offsetchange', { detail: offsets }));
    }

    if (panelTransitions.size) {
      requestFrame();
    }
  }

  function readRootScroll() {
    const height = root.scrollHeight;
    return { y: window.scrollY, height, maximum: Math.max(0, height - root.clientHeight) };
  }

  function configure() {
    const suspended = isEditing();
    const enabled = [];
    const visible = [];
    const containingBlocks = new Map();
    const layoutOwners = new Set();

    for (const pair of pairs.values()) {
      const layoutSide = pair.layout ? readLayoutSide(getComputedStyle(pair.wrapper)) : null;
      if (layoutSide && pair.side !== layoutSide) {
        pair.side = layoutSide;
        dirtyPairs.add(pair);
      }

      const enabledNow = !hasLayoutOwner(pair.wrapper, layoutOwners) &&
        (pair.layout ? layoutSide !== null : isEnabled(pair.wrapper));
      if (pair.enabled !== enabledNow) {
        needsResizeTargets = true;
        pair.enabled = enabledNow;
      }

      if (enabledNow) {
        enabled.push(pair);
        if (!pair.layout) {
          updateDirectionRule(pair);
        }

        const canPlace = (pair.afterHeader || isVisible(pair.content)) &&
          !hasFixedContainingBlock(pair.wrapper, containingBlocks);
        if (pair.layout && (suspended || canPlace)) {
          layoutOwners.add(pair.wrapper);
        }
        if (!suspended && canPlace) {
          visible.push(pair);
          continue;
        }
      }

      pair.geometry = null;
      removeBridge(pair);
      release(pair, suspended && enabledNow);
    }

    const toMeasure = visible.filter((pair) => needsMeasurement || dirtyPairs.has(pair) || !pair.geometry);
    for (const pair of toMeasure) {
      if (pair.afterHeader || pair.wrapper.hasAttribute(stateAttribute) || pair.wrapper.hasAttribute(bridgeAttribute)) {
        pair.wrapper.setAttribute(measuringAttribute, '');
        measuringPairs.push(pair);
      }
    }

    for (const pair of toMeasure) {
      pair.geometry = pair.afterHeader && !isVisible(pair.content) ? null : measureNaturalGeometry(pair);
      pair.bridge = !pair.layout && !pair.afterHeader && canBridgeTop(pair);
    }

    activePairs = [];
    for (const pair of visible) {
      if (pair.geometry) {
        activePairs.push(pair);
      } else {
        removeBridge(pair);
        release(pair);
      }
    }

    const needsOffsets = !suspended && (enabled.length > 0 || hasConsumers);
    updateViewportObservation(needsOffsets);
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
    updateMotionObservation(activePairs.some((pair) => pair.direction || pair.slides));
  }

  function updatePanels(nextPanels) {
    const hadPanels = panels.length > 0;
    const previousAncestors = panelAncestors;
    panels = nextPanels;
    panelAncestors = new Set();

    for (const panel of panels) {
      for (let ancestor = panel; ancestor; ancestor = ancestor.parentElement) {
        panelAncestors.add(ancestor);
      }
    }

    for (const node of panelTransitions.keys()) {
      if (!panelAncestors.has(node)) {
        panelTransitions.delete(node);
      }
    }
    for (const node of panelAncestors) {
      if (previousAncestors.has(node)) {
        continue;
      }

      for (const animation of node.getAnimations?.() ?? []) {
        if ('transitionProperty' in animation && (animation.pending || animation.playState === 'running')) {
          recordTransition(node, animation.transitionProperty, animation.effect?.pseudoElement ?? '');
        }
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
    const { target, propertyName, pseudoElement } = event;
    if (!panelAncestors.has(target)) {
      return;
    }

    if (event.type === 'transitionrun') {
      recordTransition(target, propertyName, pseudoElement);
    } else {
      const properties = panelTransitions.get(target);
      properties?.delete(transitionKey(propertyName, pseudoElement));
      if (properties?.size === 0) {
        panelTransitions.delete(target);
      }
    }
    requestFrame();
  }

  function recordTransition(node, property, pseudoElement) {
    if (!panelTransitions.has(node)) {
      panelTransitions.set(node, new Set());
    }
    panelTransitions.get(node).add(transitionKey(property, pseudoElement));
  }

  function updateScrollListener(listen) {
    if (listen && !scrollListening) {
      window.addEventListener('scroll', requestFrame, { passive: true, capture: true });
    } else if (!listen && scrollListening) {
      window.removeEventListener('scroll', requestFrame, true);
    }
    scrollListening = listen;
  }

  function updateViewportObservation(listen) {
    if (!probe && (pairs.size || hasConsumers)) {
      probe = createViewportProbe();
    } else if (probe && !pairs.size && !hasConsumers) {
      probe.remove();
      probe = null;
    }

    if (listen === measuringOffsets) {
      return;
    }

    measuringOffsets = listen;
    if (listen) {
      visualViewport?.addEventListener('resize', requestFrame);
      visualViewport?.addEventListener('scroll', requestFrame, { passive: true });
    } else {
      visualViewport?.removeEventListener('resize', requestFrame);
      visualViewport?.removeEventListener('scroll', requestFrame);
    }
  }

  function updateMotionObservation(listen) {
    if (listen === motionListening) {
      return;
    }

    motionListening = listen;
    if (listen) {
      document.addEventListener('focusin', requestFrame);
      document.addEventListener('focusout', requestFrame);
      reducedMotion.addEventListener('change', requestFrame);
    } else {
      document.removeEventListener('focusin', requestFrame);
      document.removeEventListener('focusout', requestFrame);
      reducedMotion.removeEventListener('change', requestFrame);
      scrollSampler = createScrollSampler();
    }
  }

  function placeDocks({ y: scrollY, height: flowHeight, maximum }) {
    const visible = readVisibleViewport(probe, visualViewport);
    const boundaries = measurePanels(panels, visible);
    const docks = { top: [], bottom: [] };
    const scrollDelta = motionListening ? scrollSampler.sample(scrollY, maximum) : 0;
    const now = motionListening && !reducedMotion.matches ? performance.now() : null;

    for (const pair of activePairs) {
      docks[pair.side].push(readAnchor(pair));
    }

    const stacks = {};
    for (const side of sides) {
      stacks[side] = stackDocks(docks[side], side, boundaries[side], visible.height, visible.top,
        (dock, edge, reachesEdge) => prepareDock(dock, edge, reachesEdge, scrollDelta, now));
    }

    let bridgeTop = boundaries.top + visible.top;
    for (const dock of docks.top) {
      prepareBridge(dock, bridgeTop, flowHeight, scrollY);
      if (stacks.top.placements.has(dock.pair) || (!dock.pair.recallsOnScroll && !dock.pair.afterHeader)) {
        bridgeTop += visibleDockHeight(dock);
      }
    }

    for (const side of sides) {
      const stack = stacks[side];
      const inset = visible.inset[side];
      for (const dock of docks[side]) {
        const { pair, left } = dock;
        const offset = stack.placements.get(pair);
        if (offset === undefined) {
          release(pair);
          continue;
        }

        writeStyles(pair.wrapper, {
          '--ml-dock-reserve': pair.afterHeader ? '0px' : pair.geometry.reserve,
          '--ml-dock-inset': pixels(offset + inset),
          '--ml-dock-left': pixels(left - visible.fixedLeft),
          '--ml-dock-width': pixels(pair.geometry.width),
          '--ml-dock-padding': pair.geometry.padding,
        });
        if (pair.layout) {
          fixWidgetLayout(pair);
        }

        const concealed = stack.concealed.has(pair);
        const displacement = dock.visibleHeight === undefined ? 0 : dock.height - dock.visibleHeight;
        placeSlide(pair, displacement, concealed);
        changeState(pair, 'docked', concealed);
        if (pair.slide && pair.slide.visible !== pair.slide.target) {
          requestFrame();
        }
      }
      stack.offset += inset;
    }

    return stacks;
  }

  function prepareDock(dock, edge, reachesEdge, scrollDelta, now) {
    const { pair } = dock;
    if (pair.afterHeader) {
      if (dock.headerBottom === null || dock.headerBottom > edge) {
        return false;
      }

      updateSlide(dock, now, true);
      return true;
    }

    const plan = pair.recallsOnScroll ? planTopRecall(dock, edge, scrollDelta) : 'dock';
    if (!reachesEdge || plan === 'flow') {
      return false;
    }

    dock.concealed = shouldConceal(pair, scrollDelta);
    updateSlide(dock, now, plan === 'recall');
    return true;
  }

  function updateSlide(dock, now, recalled) {
    const { pair } = dock;
    if (!pair.slides || now === null) {
      pair.slide = null;
      return;
    }

    const target = dock.concealed ? 0 : 1;
    if (!pair.slide) {
      const alreadyDocked = pair.wrapper.getAttribute(stateAttribute) === 'docked';
      let visible = target;
      if (alreadyDocked) {
        visible = Number(!pair.wrapper.hasAttribute(concealedAttribute));
      } else if (recalled) {
        visible = 0;
      }
      pair.slide = { visible, target, time: now };
    } else {
      pair.slide = advanceSlide(pair.slide, target, now);
    }
    dock.visibleHeight = dock.height * pair.slide.visible;
  }

  function placeSlide({ wrapper, slide }, displacement, concealed = false) {
    const hasSlideStyle = wrapper.hasAttribute(slideAttribute);
    if (slide && (concealed || displacement > 0)) {
      writeStyles(wrapper, { '--ml-dock-slide-distance': pixels(displacement) });
      if (!hasSlideStyle) {
        wrapper.setAttribute(slideAttribute, '');
      }
    } else if (hasSlideStyle) {
      wrapper.removeAttribute(slideAttribute);
      writeStyles(wrapper, { '--ml-dock-slide-distance': '' });
    }
  }

  function prepareBridge({ pair, top, concealed }, inset, flowHeight, scrollY) {
    const { geometry, wrapper } = pair;
    const runway = flowHeight - (scrollY + top - geometry.deltaTop + geometry.wrapperHeight);
    if (!pair.bridge || pair.afterHeader || pair.recallsOnScroll || concealed || runway <= 0) {
      removeBridge(pair);
      return;
    }

    writeStyles(wrapper, {
      '--ml-dock-bridge-reserve': geometry.reserve,
      '--ml-dock-bridge-runway': pixels(runway),
      '--ml-dock-bridge-top': pixels(inset),
    });
    if (!wrapper.hasAttribute(bridgeAttribute)) {
      wrapper.setAttribute(bridgeAttribute, '');
    }
  }

  function removeBridge({ wrapper }) {
    if (wrapper.hasAttribute(bridgeAttribute)) {
      wrapper.removeAttribute(bridgeAttribute);
      writeStyles(wrapper, bridgeStyles);
    }
  }

  function release(pair, suspended = false) {
    if (pair.layout) {
      if (pair.wrapper.hasAttribute(fixedLayoutAttribute)) {
        pair.wrapper.removeAttribute(fixedLayoutAttribute);
      }
      removeLayoutPlaceholder(pair);
    }

    if (!pair.geometry || pair.wrapper.hasAttribute(stateAttribute)) {
      pair.recallDistance = null;
    }
    pair.directionTravel = null;
    pair.slide = null;
    placeSlide(pair, 0);
    changeState(pair, suspended ? 'suspended' : null);
    writeStyles(pair.wrapper, clearedPairStyles);
  }

  function fixWidgetLayout(pair) {
    if (!pair.placeholder) {
      const placeholder = document.createElement('div');
      placeholder.setAttribute(layoutPlaceholderAttribute, '');
      placeholder.setAttribute('aria-hidden', 'true');
      pair.wrapper.after(placeholder);
      pair.placeholder = placeholder;
    }

    if (pair.placeholderGeometry !== pair.geometry) {
      writeStyles(pair.placeholder, pair.geometry.placeholderStyles);
      pair.placeholderGeometry = pair.geometry;
    }

    if (pair.wrapper.getAttribute(fixedLayoutAttribute) !== pair.side) {
      pair.wrapper.setAttribute(fixedLayoutAttribute, pair.side);
    }
  }

  function removeLayoutPlaceholder(pair) {
    if (pair.placeholder) {
      pair.placeholder.remove();
      pair.placeholder = null;
      pair.placeholderGeometry = null;
    }
  }

  function changeState(pair, state, concealed = false) {
    const { wrapper, content } = pair;
    const previousState = wrapper.getAttribute(stateAttribute);
    const wasConcealed = wrapper.hasAttribute(concealedAttribute);
    if (previousState === state && wasConcealed === concealed) {
      return;
    }

    if (!stateChanges.has(wrapper)) {
      stateChanges.set(wrapper, { side: pair.side, previousState, previousVisible: !wasConcealed });
    }
    if (previousState !== state) {
      if (state === null) {
        wrapper.removeAttribute(stateAttribute);
      } else {
        wrapper.setAttribute(stateAttribute, state);
      }
    }

    if (wasConcealed !== concealed) {
      wrapper.toggleAttribute(concealedAttribute, concealed);
      if (concealed && !content.inert) {
        content.inert = true;
        inertByDock.add(content);
        ownInert.set(content, true);
      } else if (!concealed && inertByDock.has(content)) {
        content.inert = false;
        inertByDock.delete(content);
        ownInert.set(content, false);
      }
    }
  }

  function publishOffsets(stacks) {
    const properties = {};
    const offsets = {
      topHeight: stacks?.top.height ?? 0,
      bottomHeight: stacks?.bottom.height ?? 0,
      topOffset: stacks?.top.offset ?? 0,
      bottomOffset: stacks?.bottom.offset ?? 0,
    };
    for (const side of sides) {
      for (const property of ['height', 'offset']) {
        properties[`--ml-dock-${side}-${property}`] = stacks ? pixels(stacks[side][property]) : '';
      }
    }
    writeStyles(root, properties);

    if (Object.keys(offsets).some((key) => offsets[key] !== published[key])) {
      published = offsets;
      return { ...offsets };
    }
    return null;
  }

  function writeStyles(node, properties) {
    let applied = appliedStyles.get(node);
    if (!applied) {
      applied = new Map();
      appliedStyles.set(node, applied);
    }

    let hadStyle;
    let changed = false;
    for (const [property, value] of Object.entries(properties)) {
      const current = applied.has(property) ? applied.get(property) : node.style.getPropertyValue(property);
      applied.set(property, value);
      if (current === value) {
        continue;
      }

      hadStyle ??= node.hasAttribute('style');
      if (value) {
        node.style.setProperty(property, value);
      } else {
        node.style.removeProperty(property);
      }
      changed = true;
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

function transitionKey(property, pseudoElement) {
  return `${pseudoElement}:${property}`;
}
