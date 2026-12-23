// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 Oliver Gardiner
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { junctions, readDocument } from '../document.mjs';
import { moveComponent } from '../editing.mjs';
import { layoutClosure, loadBundledSymbols } from '../symbol-library.mjs';

const source = JSON.parse(await readFile(new URL('../rc-low-pass.schematic', import.meta.url)));
const library = await loadBundledSymbols(async (file) =>
  JSON.parse(await readFile(new URL(`../symbols/${file}`, import.meta.url))));

function fixture(version) {
  const doc = structuredClone(source);
  doc.formatVersion = version;
  if (version < 3) delete doc.symbols;
  for (const part of doc.components) {
    if (version < 2) delete part.mirrored;
    if (version < 5) {
      [part.reference, part.value] = part.properties.map(({ value }) => value);
      delete part.properties;
    }
    if (version < 6) delete part.propertyBlockOffset;
    if (version < 8) delete part.propertyBlockJustification;
  }
  if (version < 9) delete doc.notes;
  if (version === 9) doc.notes = doc.notes.map(({ id, x, y, width, text }) => ({ id, x, y, width, text }));
  if (version >= 11 && version < 15) doc.drawingStyle = 'hand-drawn';
  if (version >= 12 && version < 15) Object.assign(doc, { drawingVariation: 'consistent', drawingStrokes: 2 });
  if (version >= 13 && version < 15) doc.drawingLooseness = 1;
  return doc;
}

test('all supported versions migrate and reopen as self-contained v15', () => {
  for (let version = 1; version <= 15; version++) {
    const { doc } = readDocument(fixture(version), library);
    assert.equal(doc.formatVersion, 15);
    assert.equal(doc.symbols.length, 4);
    assert.equal(doc.notes.length, version >= 9 ? 1 : 0);
    assert.equal(doc.components[0].mirrored, version >= 2);
    assert.deepEqual(doc.components[2].propertyBlockOffset, version >= 6 ? { x: 14, y: -14 } : undefined);
    assert.equal(doc.drawingStyle, undefined);
    assert.deepEqual(junctions(doc), [[160, 0]]);
    assert.deepEqual(readDocument(JSON.parse(JSON.stringify(doc))).doc, doc);
  }
});

test('manifest includes open strokes, paths, centred values and hidden layouts', () => {
  const symbols = [...library.values()];
  assert.equal(library.size, 85);
  for (const kind of ['Line', 'Polyline', 'Polygon', 'Circle', 'Path']) {
    assert.ok(symbols.some((symbol) => symbol.primitives.some((primitive) => primitive.kind === kind)));
  }
  assert.ok(symbols.some(({ centeredValue }) => centeredValue));
  const doc = fixture(2);
  doc.components = [{ id: 1, kind: 'SwitchedCapacitorInverter', x: 0, y: 0, rotation: 0, mirrored: false }];
  doc.nodes = [];
  doc.wires = [];
  const upgraded = readDocument(doc, library).doc;
  assert.deepEqual(upgraded.symbols.map(({ id }) => id),
    ['SwitchedCapacitorInverter', 'SwitchedCapacitorInverter.NoPinNumbers']);
  const missing = structuredClone(upgraded);
  missing.symbols.pop();
  assert.throws(() => readDocument(missing), /Invalid layout alternative/);
  assert.deepEqual(layoutClosure(upgraded.components.map(({ kind }) => kind), library),
    upgraded.symbols.map(({ id }) => id));
});

test('repairs use endpoint identities and preserve embedded artwork', () => {
  const doc = fixture(15);
  doc.nodes.push({ id: 9, x: 50, y: 50 });
  doc.wires[0].points[0] = [1, 2];
  doc.symbols.find(({ id }) => id === 'Resistor').primitives[0].fillColor = 'black';
  const loaded = readDocument(doc, library);
  assert.deepEqual(loaded.warnings, ['Recalculated the start of wire 1.', 'Discarded unreferenced node 9.']);
  assert.deepEqual(loaded.doc.wires[0].points[0], [60, 0]);
  assert.equal(loaded.doc.symbols.find(({ id }) => id === 'Resistor').primitives[0].fillColor, 'black');
  const moved = moveComponent(loaded.doc, 3, 170, 40).doc;
  assert.deepEqual(readDocument(structuredClone(moved)).doc, moved);
  const terminalEndpoints = (project) => project.wires.flatMap(({start, end}) => [start, end])
    .filter((endpoint) => 'component' in endpoint);
  assert.deepEqual(terminalEndpoints(moved), terminalEndpoints(source));
});

test('rejects invalid endpoint references, routes, styles and artwork', () => {
  let doc = fixture(15);
  doc.wires[0].start.component = 9000;
  assert.throws(() => readDocument(doc), /Invalid wire terminal/);
  doc = fixture(15);
  doc.wires[0].points.splice(1, 0, [40, 0]);
  assert.throws(() => readDocument(doc), /reverses direction/);
  doc = fixture(13);
  doc.drawingLooseness = 4;
  assert.throws(() => readDocument(doc), /Invalid drawing looseness/);
  doc = fixture(15);
  doc.symbols[0].primitives = [{ kind: 'Path', segments: [['M', 0, 0], ['X', 5, 5]] }];
  assert.throws(() => readDocument(doc), /Invalid artwork/);
  doc = fixture(15);
  doc.components[1].properties[0].value = doc.components[0].properties[0].value;
  assert.throws(() => readDocument(doc), /Duplicate reference/);
});
