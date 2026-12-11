// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 Oliver Gardiner
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { endpointKey, junctions, property, readDocument } from '../document.mjs';
import { addConnection, blankDocument, changeGrid, connectionAt, deleteSelection, editComponent, extendRoute,
  moveComponent, moveWireSegment, placeComponent, snapPoint } from '../editing.mjs';
import { loadBundledSymbols } from '../symbol-library.mjs';

const library = await loadBundledSymbols(async (file) =>
  JSON.parse(await readFile(new URL(`../symbols/${file}`, import.meta.url))));

function connect(doc, from, to, corners = []) {
  const start = connectionAt(doc, from, 0);
  assert.ok(start);
  const end = connectionAt(doc, to, 0) ?? { point: to };
  return addConnection(doc, start, corners.reduce(extendRoute, [from]), end);
}

function terminalsInNets(doc) {
  const group = new Map();
  for (const wire of doc.wires) {
    const start = endpointKey(wire.start), end = endpointKey(wire.end);
    const merged = new Set([...(group.get(start) ?? [start]), ...(group.get(end) ?? [end])]);
    for (const key of merged) group.set(key, merged);
  }
  return [...new Set(group.values())].map((set) => [...set].filter((key) => key.startsWith('c:')).sort().join(','))
    .filter(Boolean).sort();
}

function rc() {
  let doc = blankDocument();
  for (const [kind, point] of [
    ['Jack', [40, 0]], ['Resistor', [100, 0]], ['Capacitor', [160, 40]], ['Ground', [200, 100]], ['Jack', [240, 0]],
  ]) doc = placeComponent(doc, library, kind, point).doc;
  doc = editComponent(doc, 1, { mirrored: true }).doc;
  doc = editComponent(doc, 3, { rotation: 90 }).doc;
  doc = connect(doc, [60, 0], [80, 0]);
  doc = connect(doc, [120, 0], [220, 0]);
  doc = connect(doc, [160, 20], [160, 0]);
  return connect(doc, [160, 60], [200, 80], [[160, 70], [200, 70]]);
}

test('blank RC matches the Qt fixture in placements, junctions, routes and terminal nets', async () => {
  const doc = rc();
  const model = JSON.parse(await readFile(new URL('../rc-low-pass.schematic', import.meta.url)));
  const placements = (project) => project.components.map(({ id, kind, x, y, rotation, mirrored, properties }) => ({
    id, kind, x, y, rotation, mirrored, ref: properties[0].value,
  }));
  const runs = (project) => project.wires.map(({points}) =>
    [JSON.stringify(points), JSON.stringify([...points].reverse())].sort()[0]).sort();
  assert.deepEqual(placements(doc), placements(model));
  assert.deepEqual(junctions(doc), [[160, 0]]);
  assert.deepEqual(runs(doc), runs(model));
  assert.deepEqual(terminalsInNets(doc), terminalsInNets(model));
  assert.deepEqual(readDocument(structuredClone(doc)).doc, doc);
});

test('segment and component moves keep RC nets while tidy-up moves a shared branch', () => {
  const original = rc();
  const hit = connectionAt(original, [180, 70], 0);
  const groundWire = original.wires.find(({id}) => id === hit.wire);
  const reshaped = moveWireSegment(original, hit.wire, 1, 80);
  assert.notDeepEqual(reshaped.wires, original.wires);
  assert.deepEqual(groundWire.points, [[160, 60], [160, 70], [200, 70], [200, 80]]);
  const moved = moveComponent(original, 3, 170, 40).doc;
  for (const doc of [reshaped, moved]) {
    assert.deepEqual(terminalsInNets(doc), terminalsInNets(original));
    assert.deepEqual(readDocument(structuredClone(doc)).doc, doc);
  }
  assert.deepEqual(junctions(moved), [[170, 0]]);
});

test('crossings stay separate and ambiguous attachment is reported', () => {
  let doc = blankDocument();
  for (const [kind, point] of [
    ['Resistor', [-60, 0]], ['Resistor', [60, 0]], ['Resistor', [0, -60]], ['Resistor', [0, 60]],
  ]) doc = placeComponent(doc, library, kind, point).doc;
  doc = editComponent(doc, 3, { rotation: 90 }).doc;
  doc = editComponent(doc, 4, { rotation: 90 }).doc;
  doc = connect(doc, [-40, 0], [40, 0]);
  doc = connect(doc, [0, -40], [0, 40]);
  assert.equal(connectionAt(doc, [0, 0], 0).ambiguous, true);
  assert.equal(doc.nodes.length, 0);
  assert.equal(terminalsInNets(doc).length, 2);
  const placed = placeComponent(doc, library, 'Ground', [0, 20]);
  assert.deepEqual(placed.skipped, ['1']);
  assert.equal(placed.doc.nodes.length, 0);
  assert.deepEqual(terminalsInNets(placed.doc), terminalsInNets(doc));
});

test('placement splits one wire, deletion detaches legs, and removing a branch tidies the trunk', () => {
  const original = rc();
  const atJunction = placeComponent(original, library, 'Ground', [160, 20]).doc;
  assert.equal(atJunction.nodes.length, 0);
  assert.deepEqual(junctions(atJunction), [[160, 0]]);
  const withoutR = deleteSelection(original, { component: 2 });
  assert.equal(withoutR.components.length, 4);
  assert.equal(withoutR.wires.length, original.wires.length);
  assert.equal(withoutR.nodes.length, 3);
  const branch = original.wires.find(({start, end}) => (start.component === 3 && start.terminal === 0) ||
    (end.component === 3 && end.terminal === 0));
  const withoutBranch = deleteSelection(original, { wire: branch.id });
  assert.equal(withoutBranch.nodes.length, 0);
  assert.equal(withoutBranch.wires.length, 3);
  const added = placeComponent(withoutBranch, library, 'Ground', [160, 20]);
  assert.deepEqual(added.skipped, []);
  assert.equal(added.doc.wires.length, 4);
  assert.deepEqual(junctions(added.doc), [[160, 0]]);
  assert.equal(property(added.doc.components.at(-1), 'reference').value, 'GND2');
});

test('failed branches are atomic and the grid change only changes snapping', () => {
  const doc = rc();
  const snapshot = structuredClone(doc);
  const start = connectionAt(doc, [140, 0], 0);
  assert.throws(() => addConnection(doc, start, [start.point, [140, 20], [140, 10]], { point: [140, 30] }),
    /route without/);
  assert.deepEqual(doc, snapshot);
  assert.deepEqual(snapPoint(changeGrid(doc, 5), [-2.5, 12.5]), [-5, 15]);
  assert.deepEqual(changeGrid(doc, 5).components, doc.components);
});

test('a wire strapped across one component follows its placement and rotation', () => {
  const placed = placeComponent(blankDocument(), library, 'Resistor', [0, 0]).doc;
  const strapped = connect(placed, [-20, 0], [20, 0], [[-20, 10], [20, 10]]);
  const moved = editComponent(strapped, 1, { x: 20, y: 20, rotation: 90 }).doc;
  assert.deepEqual(moved.wires[0].points, [[20, 0], [10, 0], [10, 40], [20, 40]]);
  assert.deepEqual(terminalsInNets(moved), terminalsInNets(strapped));
});
