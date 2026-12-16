// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 Oliver Gardiner

import assert from 'node:assert/strict';
import test from 'node:test';
import { measureSweep, sweepCsv, sweepDefaults, sweepLevels } from '../spice-sweep.mjs';

test('VPA sweep includes exact endpoints and fine clipping-region points', () => {
  const levels = sweepLevels(sweepDefaults);
  assert.equal(levels[0], .01);
  assert.equal(levels.at(-1), 3);
  assert.equal(levels.length, 30);
  assert.ok(levels.includes(2.45));
  assert.ok(levels.includes(2.5));
  assert.ok(levels.every((level, i) => i === 0 || level > levels[i - 1]));
});

test('sweep rejects excessive work and fine ranges outside the main range', () => {
  assert.throws(() => sweepLevels({...sweepDefaults, step: .001}), /at most 60/);
  assert.throws(() => sweepLevels({...sweepDefaults, detailStop: 3.1}), /inside the sweep/);
  assert.throws(() => sweepLevels({...sweepDefaults, start: 4}), /ascending positive/);
  assert.deepEqual(sweepLevels({...sweepDefaults, start: 1, stop: 1.000001, step: 1e6, detail: false}), [1, 1.000001]);
});

test('sweep reports gain expansion as negative compression and exports THD in percent', () => {
  const points = measureSweep([
    {peak: .01, gainDb: -30, thd: .002, minimum: 4, maximum: 5},
    {peak: 2.5, gainDb: -9, thd: 1.2, minimum: 1.58, maximum: 5.6},
    {peak: 3, gainDb: null, thd: null, minimum: 0, maximum: 0},
  ]);
  assert.deepEqual(points.map(({compressionDb, thdPercent}) => [compressionDb, thdPercent]),
    [[0, .2], [-21, 120], [null, null]]);
  assert.match(sweepCsv(points), /^2\.5,-9,-21,120,1\.58,5\.6$/m);
  assert.match(sweepCsv(points), /^3,,,,0,0$/m);
});
