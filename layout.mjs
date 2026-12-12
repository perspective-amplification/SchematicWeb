// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 Oliver Gardiner
import { endpointKey, property, readDocument } from './document.mjs';
import { attachTerminals, blankDocument, mapById, newNode, nextId, resolvePosition, snapPoint, tidy } from './editing.mjs';
import { layoutClosure } from './symbol-library.mjs';

export const emptySelection = () => ({ components: [], wires: [], notes: [] });
export const selectionSize = ({components, wires, notes}) => components.length + wires.length + notes.length;
export const selectedObjects = (doc, selection) => Object.fromEntries(Object.keys(selection).map((type) =>
  [type, doc[type].filter(({id}) => selection[type].includes(id))]));

function checked(doc, candidate) {
  if (JSON.stringify(doc) === JSON.stringify(candidate)) return doc;
  return readDocument(candidate).doc;
}

export function updateProperties(doc, ids, changes, layout = {}, newProperty) {
  const next = structuredClone(doc);
  for (const part of next.components) {
    if (!ids.includes(part.id)) continue;
    for (const { id, remove, ...patch } of changes) {
      const existing = property(part, id);
      if (remove) {
        if (id === 'reference' || id === 'value') throw new Error('Reference and Value cannot be removed.');
        part.properties = part.properties.filter((entry) => entry.id !== id);
      } else if (existing) Object.assign(existing, patch);
    }
    if (newProperty) {
      const name = newProperty.trim();
      if (!name) throw new Error('Enter a property name.');
      const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'property';
      const base = /^[a-z]/.test(slug) ? slug : `property_${slug}`;
      let id = base;
      for (let suffix = 2; property(part, id); suffix++) id = `${base}_${suffix}`;
      part.properties.push({ id, name, value: '', visible: true });
    }
    if (layout.reset) delete part.propertyBlockOffset;
    if (layout.justification) part.propertyBlockJustification = layout.justification;
    if (layout.offset) part.propertyBlockOffset = layout.offset;
    if (layout.valueFontSize !== undefined) part.valueFontSize = layout.valueFontSize;
  }
  return checked(doc, next);
}

export function addNote(doc, location) {
  const [x, y] = snapPoint(doc, location);
  const id = nextId(doc.notes);
  return { id, doc: { ...doc, notes: [...doc.notes, {
    id, x, y, width: 160, text: 'Note', justification: 'left', fillColor: 'none', outlineColor: 'none',
  }] } };
}

export function updateNote(doc, id, changes) {
  const next = { ...doc, notes: doc.notes.map((note) => note.id === id ? { ...note, ...changes } : note) };
  if (JSON.stringify(doc.notes) === JSON.stringify(next.notes)) return doc;
  const note = next.notes.find((item) => item.id === id);
  if (!note || !Number.isFinite(note.x) || !Number.isFinite(note.y) || !Number.isFinite(note.x + note.width) ||
      note.width < 20 || note.width > 1e6 || typeof note.text !== 'string' || note.text.includes('\0') ||
      !['left', 'middle', 'right'].includes(note.justification) ||
      ![note.fillColor, note.outlineColor].every((value) => value === 'none' || /^#[0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?$/.test(value))) {
    throw new Error('Use a width between 20 and 1,000,000, plain text, and colours in hex or none.');
  }
  return next;
}

export const fragmentFormat = 'schematicweb-fragment-v1';

export function copyFragment(doc, selection) {
  if (!selectionSize(selection)) return '';
  const items = structuredClone(selectedObjects(doc, selection));
  const resolve = resolvePosition(doc);
  const fragment = { ...blankDocument(), ...items, grid: { ...doc.grid } };
  const parts = new Set(fragment.components.map(({id}) => id));
  const sourceNodes = mapById(doc.nodes);
  const usedNodes = new Set(fragment.wires.flatMap(({start, end}) => [start.node, end.node]).filter(Boolean));
  fragment.nodes = [...usedNodes].map((id) => ({ ...sourceNodes.get(id) }));
  const detached = new Map();
  for (const wire of fragment.wires) {
    for (const side of ['start', 'end']) {
      const end = wire[side];
      if ('component' in end && !parts.has(end.component)) {
        const key = endpointKey(end);
        if (!detached.has(key)) detached.set(key, newNode(fragment, resolve(end)));
        wire[side] = detached.get(key);
      }
    }
  }
  const symbols = mapById(doc.symbols);
  fragment.symbols = layoutClosure(fragment.components.map(({kind}) => kind), symbols).map((id) => symbols.get(id));
  return JSON.stringify({ format: fragmentFormat, document: fragment });
}

function sameData(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => Object.hasOwn(b, key) && sameData(a[key], b[key]));
}

export function pasteFragment(doc, source, location) {
  const packet = JSON.parse(source);
  if (packet?.format !== fragmentFormat) throw new Error('The clipboard does not contain a schematic selection.');
  const fragment = readDocument(packet.document).doc;
  const selected = emptySelection();
  const next = structuredClone(doc);
  const symbols = mapById(next.symbols);
  for (const definition of fragment.symbols) {
    const existing = symbols.get(definition.id);
    if (existing && !sameData(existing, definition)) throw new Error(`Conflicting symbol definition: ${definition.id}.`);
    symbols.set(definition.id, definition);
  }
  const positions = [...fragment.wires.flatMap(({points}) => points),
    ...[...fragment.components, ...fragment.notes].map(({x,y}) => [x,y])];
  if (!positions.length) return { doc, selection: selected };
  const centre = [0, 1].map((axis) => {
    let low = Infinity, high = -Infinity;
    for (const point of positions) {
      low = Math.min(low, point[axis]);
      high = Math.max(high, point[axis]);
    }
    return (low + high) / 2;
  });
  const target = snapPoint(doc, location);
  const map = ([x, y]) => [x + target[0] - centre[0], y + target[1] - centre[1]];
  const components = new Map(), nodes = new Map();
  const refs = new Set(next.components.map((part) => property(part, 'reference').value));
  for (const part of fragment.components) {
    const id = nextId(next.components);
    components.set(part.id, id);
    part.id = id;
    [part.x, part.y] = map([part.x, part.y]);
    const ref = property(part, 'reference');
    const prefix = symbols.get(part.kind).referencePrefix;
    let sequence = 1;
    while (refs.has(prefix + sequence)) sequence++;
    ref.value = prefix + sequence;
    refs.add(ref.value);
    selected.components.push(id);
    next.components.push(part);
  }
  for (const {id, x, y} of fragment.nodes) nodes.set(id, newNode(next, map([x,y])));
  const endpoint = (end) => 'node' in end ? nodes.get(end.node) :
    { component: components.get(end.component), terminal: end.terminal };
  for (const wire of fragment.wires) {
    const id = nextId(next.wires);
    next.wires.push({ id, points: wire.points.map(map), start: endpoint(wire.start), end: endpoint(wire.end) });
    selected.wires.push(id);
  }
  for (const note of fragment.notes) {
    note.id = nextId(next.notes);
    [note.x, note.y] = map([note.x, note.y]);
    next.notes.push(note);
    selected.notes.push(note.id);
  }
  next.symbols = layoutClosure(next.components.map(({kind}) => kind), symbols).map((id) => symbols.get(id));
  const ignored = new Set(selected.wires);
  for (const part of next.components) {
    if (selected.components.includes(part.id)) attachTerminals(next, part, ignored);
  }
  return { doc: readDocument(tidy(next)).doc, selection: selected };
}
