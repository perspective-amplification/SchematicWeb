// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 Oliver Gardiner

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { readDocument } from '../document.mjs';
import { exportMappedSpice, validateSetupTerminals } from '../mapped-spice.mjs';
import { clippingBracket, knobCases, refineBracket } from '../spice-knob-sweep.mjs';
import { sweepDefaults } from '../spice-sweep.mjs';

const json = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url)));
const drawing = readDocument(json('../examples/VPACore.schematic')).doc;
const setup = json('../examples/vpa-core.spice.json');

// Small placeholder models exercise the importer without redistributing vendor files.
const models = [`
.model MMBFJ201 NJF
+ VTO=-1
+ ISR=1e-12
.model SS8050 NPN
.model SS8550 PNP
.subckt TL072 1 2 3 4 5
Eref 99 0 POLY(2) (3,0) (4,0) 0 .5 .5
Eout 5 99 1 2 100
.ends
`];

test('VPA setup maps active pins, the supply return and tied wipers', () => {
  const dc = exportMappedSpice(drawing, setup, models, 'dc');
  assert.match(dc, /^J1 n2 n13 n1 MMBFJ201$/m);
  assert.match(dc, /^Q7 n2 n2 n4 SS8550$/m);
  assert.match(dc, /^X21 n7 n10 n4 0 n11 TL072$/m);
  assert.match(dc, /^Vsupply n4 0 DC 9$/m);
  assert.match(dc, /^Vbias n7 0 DC 4\.5$/m);
  assert.match(dc, /^Rpot132 n6 n1 2500$/m);
  assert.match(dc, /^Rpot401 n13 n12 25000$/m);
  assert.equal((dc.match(/^Rpot/gm) ?? []).length, 2);
  assert.doesNotMatch(dc, /ISR|POLY/);
  assert.match(dc, /^B_Eref 99 0 V=/m);
  assert.match(dc, /^\* probe OUT n11$/m);
  assert.match(dc, /^\.op$/m);
  assert.match(exportMappedSpice(drawing, setup, models, 'ac'), /^\.print ac vm\(n11\)$/m);
});

test('VPA setup rejects absent models, wrong pin order and imported directives', () => {
  assert.throws(() => exportMappedSpice(drawing, setup, [], 'dc'), /Import the njf model MMBFJ201/);
  const wrong = structuredClone(setup);
  wrong.bindings.Q1.pins.reverse();
  assert.throws(() => exportMappedSpice(drawing, wrong, models, 'dc'), /Expected drain, gate, source/);
  const duplicate = structuredClone(setup);
  duplicate.bindings.U1.pins[2] = 'out';
  assert.throws(() => exportMappedSpice(drawing, duplicate, models, 'dc'), /exactly once/);
  assert.throws(() => exportMappedSpice(drawing, setup, [...models, '.include other.lib'], 'ac'), /Unsupported model line/);
});

test('VPA sine transient exports both probes and keeps enough steady-state cycles', () => {
  const sine = structuredClone(setup);
  sine.transient = { peak: 0.25, offset: 0, frequency: 1000, duration: 0.25, step: 5e-6 };
  const deck = exportMappedSpice(drawing, sine, models, 'tran');
  assert.match(deck, /^Vinput stimulus 0 DC 0 SIN\(0 0\.25 1000\)$/m);
  assert.match(deck, /^\.tran 0\.000005 0\.25 0\.244 0\.000005$/m);
  assert.match(deck, /^\.print tran v\(n17\) v\(n11\)$/m);
  sine.transient.step = 0.0001;
  assert.throws(() => exportMappedSpice(drawing, sine, models, 'tran'), /one twentieth/);
  sine.transient.step = 5e-6;
  sine.transient.duration = 0.001;
  assert.throws(() => exportMappedSpice(drawing, sine, models, 'tran'), /six sine periods/);
});

test('VPA knob sweep varies the selected pair without mutating the setup', () => {
  const configured = {...setup, sweep: sweepDefaults, knobSweep: ['VR1', 'VR2'],
    transient: { peak: 0.01, offset: 0, frequency: 1000, duration: 0.25, step: 5e-6 }};
  const cases = knobCases(drawing, configured, models);
  assert.equal(cases.length, 9);
  assert.equal(cases[4].label, 'VR1 50% · VR2 50%');
  assert.equal(cases[4].levels.length, 13);
  assert.equal(cases[4].dcDeck, exportMappedSpice(drawing, setup, models, 'dc'));
  assert.match(cases[0].deck(2), /^Vinput stimulus 0 DC 0 SIN\(0 2 1000\)$/m);
  assert.notEqual(cases[0].dcDeck, cases[8].dcDeck);
  assert.deepEqual(configured.wipers, {VR1: .5, VR2: .5});
  assert.throws(() => knobCases(drawing, {...configured, knobSweep: ['VR1', 'VR1']}, models), /two different/);
});

test('knob sweep refines a flattening bracket and leaves a clean sweep alone', () => {
  const sine = Array.from({length: 1281}, (_, i) => Math.sin(2 * Math.PI * i / 256));
  const clipped = sine.map((value) => Math.max(-0.5, value));
  const clean = [{peak: 1, output: sine}, {peak: 2, output: sine}];
  assert.equal(clippingBracket(clean), null);
  assert.deepEqual(refineBracket(clean), []);
  const transition = [...clean, {peak: 3, output: clipped}];
  assert.deepEqual(clippingBracket(transition), {lower: 2, upper: 3});
  assert.deepEqual(refineBracket(transition), [2.25, 2.5, 2.75]);
});

test('hosted setup resolves drawing terminals before models are attached', () => {
  assert.doesNotThrow(() => validateSetupTerminals(drawing, setup));
  const wrongPort = {...setup, input: {...setup.input, at: ['PORT2', 'missing']}};
  assert.throws(() => validateSetupTerminals(drawing, wrongPort), /Unknown terminal PORT2\.missing/);
});
