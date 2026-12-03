export function observeResizes(dirtyPairs, onChange) {
  if (!window.ResizeObserver) {
    return null;
  }

  const observer = new ResizeObserver(onResized);
  const observed = new Map();
  let pairTargets = new Map();
  let queryTargets = new Map();

  function update(candidates, enabled, panels) {
    const targets = new Set(panels);
    const containerTypes = new Map();
    pairTargets = new Map();
    queryTargets = new Map();

    for (const pair of candidates) {
      for (const element of [pair.wrapper, pair.content]) {
        pairTargets.set(element, pair);
        targets.add(element);
      }

      for (let ancestor = pair.wrapper.parentElement; ancestor; ancestor = ancestor.parentElement) {
        if (!containerTypes.has(ancestor)) {
          containerTypes.set(ancestor, getComputedStyle(ancestor).containerType?.split(/\s+/) ?? []);
        }

        const types = containerTypes.get(ancestor);
        const blockSizeMatters = types.includes('size');
        if (blockSizeMatters || types.includes('inline-size')) {
          if (!queryTargets.has(ancestor)) {
            queryTargets.set(ancestor, { blockSizeMatters, pairs: new Set() });
          }
          queryTargets.get(ancestor).pairs.add(pair);
          targets.add(ancestor);
        }
      }
    }

    const visited = new Set();
    for (const { wrapper } of enabled) {
      collectFlowTargets(wrapper, targets, visited);
    }

    for (const element of observed.keys()) {
      if (!targets.has(element)) {
        observer.unobserve(element);
        observed.delete(element);
      }
    }
    for (const element of targets) {
      if (!observed.has(element)) {
        observer.observe(element, { box: 'border-box' });
        observed.set(element, null);
      }
    }
  }

  function onResized(entries) {
    for (const entry of entries) {
      const element = entry.target;
      const previous = observed.get(element);
      if (previous === undefined) {
        continue;
      }

      const size = entry.borderBoxSize?.[0] ?? {
        inlineSize: entry.contentRect.width,
        blockSize: entry.contentRect.height,
      };
      observed.set(element, size);
      if (!previous) {
        continue;
      }

      const inlineChanged = size.inlineSize !== previous.inlineSize;
      const blockChanged = size.blockSize !== previous.blockSize;
      const pair = pairTargets.get(element);
      if (pair && (inlineChanged || blockChanged)) {
        dirtyPairs.add(pair);
      }

      const query = queryTargets.get(element);
      if (query && (inlineChanged || (blockChanged && query.blockSizeMatters))) {
        for (const queriedPair of query.pairs) {
          dirtyPairs.add(queriedPair);
        }
      }
    }

    onChange();
  }

  return { update };
}

function collectFlowTargets(wrapper, targets, visited) {
  for (let node = wrapper; node && !visited.has(node); node = node.parentElement) {
    for (let sibling = node; sibling && !visited.has(sibling); sibling = sibling.previousElementSibling) {
      visited.add(sibling);
      if (sibling !== document.head) {
        targets.add(sibling);
      }
    }
  }
}
