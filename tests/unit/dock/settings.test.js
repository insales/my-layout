import assert from 'node:assert/strict';
import test from 'node:test';
import { readFlag, readLayoutSide, readScrollAnimation, readScrollDirection, readScrollThreshold } from '../../../src/scripts/dock/settings.js';

function styleWith(property, value) {
  return { getPropertyValue: (name) => name === property ? value : '' };
}

test('reads only the supported flag and enum values from CSS settings', () => {
  for (const property of ['--ml-dock-enabled', '--ml-dock-keep-visible']) {
    for (const value of ['1', ' true ']) assert.equal(readFlag(styleWith(property, value), property), true);
    for (const value of ['', '0', 'false', 'true false', 'TRUE']) {
      assert.equal(readFlag(styleWith(property, value), property), false);
    }
  }

  for (const [reader, property, allowed, fallback] of [
    [readLayoutSide, '--ml-dock-layout', ['top', 'bottom'], null],
    [readScrollDirection, '--ml-dock-show-on-scroll', ['up', 'down'], null],
    [readScrollAnimation, '--ml-dock-scroll-animation', ['slide', 'instant'], 'instant'],
  ]) {
    for (const value of allowed) assert.equal(reader(styleWith(property, value)), value);
    for (const value of ['', 'TOP', 'top bottom', 'url(example.svg)']) {
      assert.equal(reader(styleWith(property, value)), fallback);
    }
  }
});

test('accepts finite decimal thresholds in pixels and defaults malformed values to 12', () => {
  for (const [value, expected] of [[' 8px ', 8], ['7.5', 7.5], ['0', 1], ['.5px', 1]]) {
    assert.equal(readScrollThreshold(styleWith('--ml-dock-scroll-threshold', value)), expected);
  }
  for (const value of ['', '-8px', '3rem', '8px more', '1e3', '9'.repeat(320), 'Infinity', 'NaN']) {
    assert.equal(readScrollThreshold(styleWith('--ml-dock-scroll-threshold', value)), 12);
  }
});
