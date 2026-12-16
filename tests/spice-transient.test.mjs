// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 Oliver Gardiner

import assert from 'node:assert/strict';
import test from 'node:test';
import { analyseTransient, transientReferenceKey } from '../spice-transient.mjs';

test('transient measurement recovers fundamental gain and harmonics from adaptive time samples', () => {
  const frequency = 1000;
  const time = Array.from({length: 1801}, (_, i) => i * 0.000004 + (i % 2) * 0.0000007);
  const angle = (t) => 2 * Math.PI * frequency * t;
  const input = time.map((t) => .25 * Math.sin(angle(t)));
  const output = time.map((t) => 4.5 + .5 * Math.sin(angle(t) - .3) + .05 * Math.sin(2 * angle(t)));
  const result = analyseTransient(time, input, output, frequency, .25);
  assert.ok(Math.abs(result.gainDb - 20 * Math.log10(2)) < .002);
  assert.ok(Math.abs(result.thd - .1) < .0001);
  assert.ok(Math.abs(result.time.at(-1) - result.time[0] - .005) < 1e-12);
  assert.throws(() => analyseTransient(time.slice(0, 100), input.slice(0, 100), output.slice(0, 100), frequency, .25),
    /five complete sine periods/);
});

test('compression reference survives a peak-only change and distinguishes a different frequency', () => {
  const deck = (peak, frequency) => 'Vinput stimulus 0 DC 0 SIN(0 ' + peak + ' ' + frequency +
    ')\n* sine ' + frequency + ' ' + peak + '\n.tran 5u 250m 244m 5u';
  assert.equal(transientReferenceKey(deck(.01, 1000)), transientReferenceKey(deck(2.5, 1000)));
  assert.notEqual(transientReferenceKey(deck(.01, 1000)), transientReferenceKey(deck(.01, 2000)));
});
