import assert from 'node:assert/strict';
import test from 'node:test';
import { panelOffsets, stackDocks } from '../../../src/scripts/dock/geometry.js';

test('top docks accumulate in document order, including equality at the boundary', () => {
  const docks = [
    { pair: 'header', top: 56, height: 38 },
    { pair: 'nav', top: 94, height: 12 },
    { pair: 'filters', top: 107, height: 29 },
  ];

  const stack = stackDocks(docks, 'top', 56, 720);

  assert.deepEqual([...stack.placements], [['header', 56], ['nav', 94]]);
  assert.equal(stack.height, 50);
  assert.equal(stack.offset, 106);
});

test('bottom docks accumulate in reverse order and release at the boundary', () => {
  const docks = [
    { pair: 'filters', bottom: 665, height: 18 },
    { pair: 'buy', bottom: 681, height: 15 },
    { pair: 'nav', bottom: 696, height: 15 },
  ];

  const stack = stackDocks(docks, 'bottom', 25, 720);

  assert.deepEqual([...stack.placements], [['nav', 25], ['buy', 40]]);
  assert.equal(stack.height, 30);
  assert.equal(stack.offset, 55);
  assert.equal(docks[0].pair, 'filters');
});

test('panel offsets use the innermost clipped edge on each side', () => {
  const panels = [
    { rect: { top: -30, bottom: 26, left: 0, right: 390 } },
    { rect: { top: 20, bottom: 64, left: 0, right: 390 }, side: 'top' },
    { rect: { top: 762, bottom: 818, left: 0, right: 390 }, side: 'bottom' },
    { rect: { top: 788, bottom: 844, left: 0, right: 390 } },
    { rect: { top: -56, bottom: 0, left: 0, right: 390 } },
    { rect: { top: 0, bottom: 220, left: 390, right: 790 }, side: 'top' },
  ];

  assert.deepEqual(panelOffsets(panels, { width: 390, height: 844 }), { top: 64, bottom: 82 });
});
