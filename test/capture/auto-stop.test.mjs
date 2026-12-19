import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCustomDuration } from '../../public/scripts/capture/auto-stop.js';

const MIN = 60_000;

test('bare numbers are minutes', () => {
  assert.equal(parseCustomDuration('90'), 90 * MIN);
  assert.equal(parseCustomDuration(' 45 '), 45 * MIN);
  assert.equal(parseCustomDuration('0.5'), 30_000);
});

test('h:mm reads as hours and minutes', () => {
  assert.equal(parseCustomDuration('1:30'), 90 * MIN);
  assert.equal(parseCustomDuration('2:05'), 125 * MIN);
  assert.equal(parseCustomDuration('1:75'), null);
});

test('unit suffixes', () => {
  assert.equal(parseCustomDuration('2h'), 120 * MIN);
  assert.equal(parseCustomDuration('1h30m'), 90 * MIN);
  assert.equal(parseCustomDuration('1h 30m'), 90 * MIN);
  assert.equal(parseCustomDuration('45m'), 45 * MIN);
  assert.equal(parseCustomDuration('1.5h'), 90 * MIN);
  assert.equal(parseCustomDuration('2 hrs'), 120 * MIN);
  assert.equal(parseCustomDuration('20 min'), 20 * MIN);
});

test('rejects nonsense, zero and more than 12 hours', () => {
  for (const bad of ['', 'abc', '0', '0:00', '-5', '13h', '721', 'h', 'm']) {
    assert.equal(parseCustomDuration(bad), null, bad);
  }
  assert.equal(parseCustomDuration('12h'), 720 * MIN);
});
