// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 Oliver Gardiner

import assert from 'node:assert/strict';
import test from 'node:test';
import { readKnobResults, saveKnobResults } from '../spice-knob-archive.mjs';

const metadata = {
  drawing: 'example.schematic', engine: 'ngspice 47', createdAt: '2026-12-16T12:00:00.000Z',
  knobs: ['VR1', 'VR2'], models: ['test'],
  sine: { frequency: 1000, duration: .25, step: 5e-6, offset: 0 },
};
const view = { visible: [2, 4], caseIndex: 2, pointIndex: 1 };
const template = {
  frequency: 1000, gainDb: -30, thd: .02, minimum: 4, maximum: 5,
  inputFundamental: 1, outputFundamental: .1,
  time: Array.from({length: 1281}, (_, i) => .245 + i / 256000),
  input: Array(1281).fill(0), output: Array(1281).fill(4.5),
};
const fixture = () => [.1, .5, .9].flatMap(first => [.1, .5, .9].map(second => ({
  first, second, levels: [.01, 3], dc: { supplyCurrent: .007, probes: [{ label: 'OUT', voltage: 4.5 }] },
  waveforms: [.01, .5, 3].map(peak => ({...template, peak})),
  dcDeck: 'internal simulation input', deck: () => '',
})));

test('knob archive round-trips the refined traces and view without simulator inputs', () => {
  const groups = fixture();
  const saved = saveKnobResults(metadata, groups, view);
  const reopened = readKnobResults(saved);
  assert.deepEqual(reopened.metadata, metadata);
  assert.deepEqual(reopened.view, view);
  assert.equal(reopened.groups[2].label, 'VR1 10% · VR2 90%');
  assert.deepEqual(reopened.groups[2].waveforms, groups[2].waveforms);
  assert.equal(reopened.groups.length, 9);
  assert.doesNotMatch(saved, /dcDeck|internal simulation input/);
});

test('knob archive rejects incompatible versions, missing settings and incomplete samples', () => {
  const saved = JSON.parse(saveKnobResults(metadata, fixture(), view));
  assert.throws(() => readKnobResults(JSON.stringify({...saved, version: 2})), /version 1/);
  assert.throws(() => readKnobResults(JSON.stringify({...saved, groups: saved.groups.slice(1)})), /all nine/);
  saved.groups[0].waveforms[1].output.pop();
  assert.throws(() => readKnobResults(JSON.stringify(saved)), /Invalid waveform/);
});
