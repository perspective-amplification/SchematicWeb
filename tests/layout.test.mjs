// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 Oliver Gardiner
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { junctions, property, readDocument } from '../document.mjs';
import { blankDocument, deleteSelection, transformSelection } from '../editing.mjs';
import { addNote, copyFragment, emptySelection, pasteFragment, updateNote, updateProperties } from '../layout.mjs';
import { linePath, primitivePath, sketchPath, symbolSeed } from '../hand-drawn.mjs';

const fixture = JSON.parse(await readFile(new URL('../rc-low-pass.schematic', import.meta.url)));

test('label edits, custom properties and notes leave electrical geometry unchanged', () => {
  const added = updateProperties(fixture, [2], [{ id:'reference', value:'R8' }],
    { justification:'right', offset:{ x:4,y:12 } }, 'Tolerance');
  const changed = updateProperties(added, [2], [{ id:'tolerance', name:'Grade', value:'1%', visible:true }]);
  const centred = updateProperties(changed, [2], [], { reset:true });
  const { doc, id } = addNote(centred, [282, -40]);
  const edited = updateNote(doc, id, { width:80, text:'Line one\nLine two', fillColor:'#80ffeedd' });
  assert.deepEqual(edited.wires, fixture.wires);
  assert.deepEqual(edited.nodes, fixture.nodes);
  assert.deepEqual(edited.components[1].properties.at(-1), { id:'tolerance', name:'Grade', value:'1%', visible:true });
  assert.equal(edited.components[1].propertyBlockOffset, undefined);
  assert.deepEqual(readDocument(structuredClone(edited)).doc, edited);
  assert.throws(() => updateProperties(fixture, [2], [{ id:'reference', value:'C1' }]), /Duplicate reference/);
  assert.throws(() => updateNote(doc, id, { width:19 }), /width between/);
});

test('mixed transforms move wires and notes, preserve junction identities, and keep note width upright', () => {
  const selected = { components: fixture.components.map(({id}) => id), wires: fixture.wires.map(({id}) => id), notes:[1] };
  const moved = transformSelection(fixture, selected, 'translate', [0,0], [270,-100]);
  assert.deepEqual(junctions(moved), [[430,-100]]);
  assert.equal(moved.notes[0].x, 310);
  assert.deepEqual(moved.wires.map(({start,end}) => [start,end]), fixture.wires.map(({start,end}) => [start,end]));
  const rotated = transformSelection(moved, selected, 'clockwise', [300,30]);
  assert.equal(rotated.notes[0].width, fixture.notes[0].width);
  assert.equal(rotated.components[2].rotation, 180);
  assert.deepEqual(junctions(rotated), [[430,160]]);
  assert.deepEqual(readDocument(structuredClone(rotated)).doc, rotated);
});

test('clipboard preserves bare nodes and detaches unselected terminals without aliasing them', () => {
  const selected = { ...emptySelection(), wires: [1,2,3,4] };
  const bytes = copyFragment(fixture, selected);
  const fragment = readDocument(JSON.parse(bytes).document).doc;
  assert.equal(fragment.nodes.length, 6);
  assert.ok(fragment.nodes.some(({id,x,y}) => id === 1 && x === 160 && y === 0));
  assert.deepEqual(junctions(fragment), [[160,0]]);
  const pasted = pasteFragment(fixture, bytes, [500,300]);
  assert.equal(pasted.selection.wires.length, 4);
  assert.equal(pasted.doc.wires.length, 9);
  assert.equal(junctions(pasted.doc).length, 2);
  const cropped = deleteSelection(fixture, {components:[2], notes:[1], wires:[1]});
  assert.equal(cropped.notes.length, 0);
  assert.ok(cropped.wires.every(({start,end}) => start.component !== 2 && end.component !== 2));
  assert.deepEqual(readDocument(structuredClone(cropped)).doc, cropped);
});

test('pasted components get fresh IDs and references while retaining their local layout', () => {
  const bytes = copyFragment(fixture, {components:[3],wires:[],notes:[1]});
  const pasted = pasteFragment(fixture, bytes, [600,300]);
  const component = pasted.doc.components.at(-1);
  assert.equal(property(component,'reference').value, 'C2');
  assert.deepEqual(component.propertyBlockOffset, fixture.components[2].propertyBlockOffset);
  assert.deepEqual(pasted.selection, {components:[6],wires:[],notes:[2]});
  const conflict = structuredClone(fixture);
  conflict.symbols.find(({id}) => id === 'Capacitor').name = 'Other';
  assert.throws(() => pasteFragment(conflict, bytes, [600,300]), /Conflicting symbol/);
  assert.throws(() => pasteFragment(blankDocument(), '{}', [0,0]), /clipboard/);
});

test('hand-drawn output has stable controls and retains corners and closure', () => {
  const path = linePath([[0,0],[40,0],[40,30]]);
  const sketched = sketchPath(path, 22, 1);
  assert.deepEqual(sketched, sketchPath(path, 22, 1));
  assert.notDeepEqual(sketched, sketchPath(path, 23, 1));
  assert.deepEqual(sketchPath(path, 22, 0), path);
  assert.ok(sketched.slice(1).every(([op]) => op === 'C'));
  assert.deepEqual(sketched[3].slice(-2), [40,0]);
  assert.deepEqual(sketched.at(-1).slice(-2), [40,30]);
  const circle = primitivePath({kind:'Circle',points:[[0,0]],radius:3});
  assert.deepEqual(sketchPath(circle, 1, 1).at(-1), ['Z']);
  assert.equal(symbolSeed('Resistor', 1, 'consistent'), symbolSeed('Resistor', 2, 'consistent'));
});
