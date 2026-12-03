export function stackDocks(docks, edge, boundary, viewportHeight, viewportTop = 0, prepareDock) {
  const orderedDocks = edge === 'top' ? docks : [...docks].reverse();
  const placements = new Map();
  const concealed = new Set();
  let height = 0;

  for (const dock of orderedDocks) {
    const offset = boundary + height;
    const edgePosition = viewportTop + (edge === 'top' ? offset : viewportHeight - offset);
    const reachesEdge = edge === 'top' ? dock.top <= edgePosition : dock.bottom > edgePosition;

    if (prepareDock ? prepareDock(dock, edgePosition, reachesEdge) : reachesEdge) {
      placements.set(dock.pair, offset);
      if (dock.concealed) {
        concealed.add(dock.pair);
      }
      height += visibleDockHeight(dock);
    }
  }

  return { placements, concealed, height, offset: boundary + height };
}

export function visibleDockHeight(dock) {
  return dock.visibleHeight ?? (dock.concealed ? 0 : dock.height);
}

export function panelOffsets(panels, { width, height, left: viewportLeft = 0, top: viewportTop = 0 }) {
  const offsets = { top: 0, bottom: 0 };
  const viewportBottom = viewportTop + height;
  const viewportRight = viewportLeft + width;

  for (const { rect, side } of panels) {
    const top = Math.max(viewportTop, rect.top);
    const bottom = Math.min(viewportBottom, rect.bottom);
    const left = Math.max(viewportLeft, rect.left);
    const right = Math.min(viewportRight, rect.right);

    if (bottom <= top || right <= left) {
      continue;
    }

    const edge = side ?? (top - viewportTop <= viewportBottom - bottom ? 'top' : 'bottom');
    const depth = edge === 'top' ? bottom - viewportTop : viewportBottom - top;
    offsets[edge] = Math.max(offsets[edge], depth);
  }

  return offsets;
}
