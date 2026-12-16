// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 Oliver Gardiner

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { readDocument } from '../document.mjs';
import { exportSpice, exportSpiceBias, spiceAnchors } from '../spice.mjs';

const rc = readDocument(JSON.parse(readFileSync(new URL('../rc-low-pass.schematic', import.meta.url)))).doc;

test('RC SPICE export resolves the source and probe through the explicit branch', () => {
  assert.deepEqual(spiceAnchors(rc), [
    { id: 1, reference: 'J1', value: 'Input' },
    { id: 5, reference: 'J2', value: 'Output' },
  ]);
  const deck = exportSpice(rc, 1, 5);
  assert.match(deck, /^Vinput n1 0 AC 1$/m);
  assert.match(deck, /^R2 n1 n2 10k$/m);
  assert.match(deck, /^C3 n2 0 10n$/m);
  assert.match(deck, /^\.print ac vm\(n2\)$/m);
});

test('SPICE export reports unsupported components and disconnected anchors', () => {
  assert.throws(() => exportSpice(rc, 1, 1), /different nets/);
  const doc = structuredClone(rc);
  doc.components.find(({id}) => id === 2).kind = 'Unsupported';
  assert.throws(() => exportSpice(doc, 1, 5), /does not support R1/);
  doc.wires = doc.wires.filter(({id}) => id !== 4);
  assert.throws(() => exportSpice(doc, 1, 5), /Connect the probe port/);
});


const bias = readDocument(JSON.parse(readFileSync(new URL('./fixtures/npn-bias.schematic', import.meta.url)))).doc;
const binding = { id: 5, pins: { collector: 1, base: 0, emitter: 2 } };

test('NPN SPICE export follows the explicit model mapping after terminal reordering', () => {
  const expected = exportSpiceBias(bias, 1, 9, binding);
  assert.match(expected, /^Q5 n3 n2 n4 BiasNpn$/m);
  assert.match(expected, /^\.op$/m);

  const reordered = structuredClone(bias);
  const symbol = reordered.symbols.find(({id}) => id === 'NPN.Compact30');
  [symbol.terminals[0], symbol.terminals[2]] = [symbol.terminals[2], symbol.terminals[0]];
  for (const wire of reordered.wires) {
    for (const end of [wire.start, wire.end]) {
      if (end.component === 5) end.terminal = 2 - end.terminal;
    }
  }
  const remapped = { id: 5, pins: { collector: 1, base: 2, emitter: 0 } };
  assert.equal(exportSpiceBias(readDocument(reordered).doc, 1, 9, remapped), expected);
  assert.notEqual(exportSpiceBias(reordered, 1, 9, binding), expected);
});

test('NPN export rejects missing, duplicate and disconnected mappings', () => {
  assert.throws(() => exportSpiceBias(bias, 1, 9), /Assign the NPN bias model/);
  assert.throws(() => exportSpiceBias(bias, 1, 9, {
    id: 5, pins: { collector: 1, base: 1, emitter: 2 },
  }), /three distinct terminals/);
  const disconnected = structuredClone(bias);
  disconnected.wires = disconnected.wires.filter(({end}) => end.component !== 5 || end.terminal !== 0);
  assert.throws(() => exportSpiceBias(disconnected, 1, 9, binding), /Connect all mapped terminals/);
});
