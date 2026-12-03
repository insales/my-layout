import assert from 'node:assert/strict';
import test from 'node:test';
import { advanceSlide, createScrollDirection } from '../../../src/scripts/dock/direction.js';

test('accumulates movement after reversal and ignores bounce outside either edge', () => {
  const { sample } = createScrollDirection();

  assert.deepEqual(sample(0, 500), { direction: null, distance: 0 });
  assert.deepEqual(sample(-45, 500), { direction: null, distance: 0 });
  assert.deepEqual(sample(0, 500), { direction: null, distance: 0 });
  assert.deepEqual(sample(499, 500), { direction: 'down', distance: 499 });
  assert.deepEqual(sample(528, 500), { direction: 'down', distance: 500 });
  assert.deepEqual(sample(500, 500), { direction: 'down', distance: 500 });
  assert.deepEqual(sample(496, 500), { direction: 'up', distance: 4 });
  assert.deepEqual(sample(487, 500), { direction: 'up', distance: 13 });
  assert.deepEqual(sample(490, 500), { direction: 'down', distance: 3 });
  assert.deepEqual(sample(470, 470), { direction: 'down', distance: 3 });
});

test('reverses a slide from its current visible fraction and stops at the endpoint', () => {
  const start = { visible: 1, target: 0, time: 0 };
  const departing = advanceSlide(start, 0, 50);
  const reversing = advanceSlide(departing, 1, 100);

  assert.deepEqual(departing, { visible: 0.75, target: 0, time: 50 });
  assert.deepEqual(reversing, { visible: 0.5, target: 1, time: 100 });
  assert.deepEqual(advanceSlide(reversing, 1, 150), { visible: 0.75, target: 1, time: 150 });
  assert.deepEqual(advanceSlide(reversing, 1, 250), { visible: 1, target: 1, time: 250 });
});
