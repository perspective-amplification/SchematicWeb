// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 Oliver Gardiner

import assert from 'node:assert/strict';
import { knobComparisonCsv, knobWaveformCsv } from '../spice-knob-csv.mjs';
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

const knobFixture = {
  knobs: ['VR1', 'VR2'], first: .1, second: .5, levels: [.01],
  dc: { supplyCurrent: .006, probes: [{ label: 'OUT', voltage: 4.77 }] },
  points: [
    { peak: .01, gainDb: -30, compressionDb: 0, thdPercent: .19, minimum: 4.76, maximum: 4.78 },
    { peak: .125, gainDb: null, compressionDb: null, thdPercent: null, minimum: 4, maximum: 5 },
  ],
  waveforms: [
    { peak: .01, frequency: 1000 },
    { peak: .125, frequency: 1000, time: [.245, .24500390625], input: [-.02, -.01], output: [4, 5] },
  ],
  bracket: { lower: .01, upper: .125 },
  compression: null,
};

test('knob comparison CSV keeps coarse and refinement rows and leaves unavailable metrics empty', () => {
  const rows = knobComparisonCsv([knobFixture]).trimEnd().split('\r\n');
  assert.equal(rows.length, 3);
  assert.match(rows[0], /first_position_percent.*refinement,supply_current_a,out_bias_v/);
  assert.equal(rows[1], 'VR1,10,VR2,50,0.01,1000,false,0.006,4.77,-30,0,0.19,4.76,4.78,0.01,0.125,,');
  assert.equal(rows[2], 'VR1,10,VR2,50,0.125,1000,true,0.006,4.77,,,,4,5,0.01,0.125,,');
});

test('selected waveform CSV keeps sample precision and quotes knob names containing commas', () => {
  const group = {...knobFixture, knobs: ['VR,1', 'VR2']};
  const rows = knobWaveformCsv(group, 1).trimEnd().split('\r\n');
  assert.match(rows[0], /^time_s,in_v,out_v,/);
  assert.equal(rows[1], '0.245,-0.02,4,"VR,1",10,VR2,50,0.125,1000');
  assert.equal(rows[2], '0.24500390625,-0.01,5,"VR,1",10,VR2,50,0.125,1000');
});
