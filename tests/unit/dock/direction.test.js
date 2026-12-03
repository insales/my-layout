import assert from 'node:assert/strict';
import test from 'node:test';
import { advanceSlide, createScrollSampler } from '../../../src/scripts/dock/direction.js';

test('samples signed scroll deltas and ignores bounce outside either edge', () => {
  const { sample } = createScrollSampler();

  assert.equal(sample(0, 500), 0);
  assert.equal(sample(-45, 500), 0);
  assert.equal(sample(0, 500), 0);
  assert.equal(sample(499, 500), 499);
  assert.equal(sample(528, 500), 1);
  assert.equal(sample(500, 500), 0);
  assert.equal(sample(496, 500), -4);
  assert.equal(sample(487, 500), -9);
  assert.equal(sample(490, 500), 3);
  assert.equal(sample(470, 470), 0);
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
