export function stackDocks(docks, edge, boundary, viewportHeight) {
  const orderedDocks = edge === 'top' ? docks : [...docks].reverse();
  const placements = new Map();
  let height = 0;

  for (const dock of orderedDocks) {
    const offset = boundary + height;
    const reachesEdge = edge === 'top' ? dock.top <= offset : dock.bottom > viewportHeight - offset;

    if (reachesEdge) {
      placements.set(dock.pair, offset);
      height += dock.height;
    }
  }

  return { placements, height, offset: boundary + height };
}

export function panelOffsets(panels, { width, height }) {
  const offsets = { top: 0, bottom: 0 };

  for (const { rect, side } of panels) {
    const top = Math.max(0, rect.top);
    const bottom = Math.min(height, rect.bottom);
    const left = Math.max(0, rect.left);
    const right = Math.min(width, rect.right);

    if (bottom <= top || right <= left) {
      continue;
    }

    const edge = side ?? (top <= height - bottom ? 'top' : 'bottom');
    const depth = edge === 'top' ? bottom : height - top;
    offsets[edge] = Math.max(offsets[edge], depth);
  }

  return offsets;
}
