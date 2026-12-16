// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 Oliver Gardiner

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { readDocument } from '../document.mjs';
import { exportSpice, spiceAnchors } from '../spice.mjs';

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
