// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 Oliver Gardiner
import { layoutClosure, symbolIndex } from './symbol-library.mjs';

const list = (value) => Array.isArray(value);
const number = (value) => Number.isFinite(value);
const id = (value) => Number.isInteger(value) && value > 0 && value <= 0xffffffff;
const point = (value) => list(value) && value.length === 2 && value.every(number);
const position = (value) => value && number(value.x) && number(value.y);
const justification = (value) => ['left', 'middle', 'right'].includes(value);
const color = (value) => typeof value === 'string' && /^(?:none|#[\da-fA-F]{6}|#[\da-fA-F]{8})$/.test(value);
const singleLine = (value) => typeof value === 'string' && !/[\r\n\0\u2028\u2029]/.test(value);
export const near = (a, b) => Math.abs(a - b) <= 1e-9;
export const same = (a, b) => near(a[0], b[0]) && near(a[1], b[1]);

function require(condition, message) {
  if (!condition) throw new Error(message);
}

function index(items, validId, label) {
  require(list(items), `Missing ${label} list.`);
  const result = new Map();
  for (const item of items) {
    require(item && validId(item.id) && !result.has(item.id), `Invalid or duplicate ${label} ID.`);
    result.set(item.id, item);
  }
  return result;
}

export function transform(part, [x, y]) {
  if (part.mirrored) x = -x;
  const [dx, dy] = [[x, y], [-y, x], [-x, -y], [y, -x]][((part.rotation / 90) % 4 + 4) % 4];
  return [part.x + dx, part.y + dy];
}

export const property = (part, name) => part.properties.find((item) => item.id === name);
export const endpointKey = (end) => 'node' in end ? `n:${end.node}` : `c:${end.component}:${end.terminal}`;

export function endpointPosition(end, parts, symbols, nodes) {
  require(end && typeof end === 'object', 'Missing wire endpoint.');
  if ('node' in end) {
    const node = nodes.get(end.node);
    require(node && !('component' in end) && !('terminal' in end), 'Invalid wire node.');
    return [node.x, node.y];
  }
  const part = parts.get(end.component);
  const terminal = part && symbols.get(part.kind).terminals[end.terminal];
  require(Number.isInteger(end.terminal) && terminal, 'Invalid wire terminal.');
  return transform(part, [terminal.x, terminal.y]);
}

export function axis(a, b) {
  if (same(a, b)) return -1;
  if (near(a[1], b[1])) return 0;
  if (near(a[0], b[0])) return 1;
  return -1;
}

export function validRoute(points) {
  if (!list(points) || points.length < 2 || !points.every(point)) return false;
  for (let i = 1; i < points.length; i++) {
    const direction = axis(points[i - 1], points[i]);
    if (direction < 0) return false;
    if (i >= 2 && axis(points[i - 2], points[i - 1]) === direction &&
        (points[i - 1][direction] - points[i - 2][direction]) *
        (points[i][direction] - points[i - 1][direction]) < 0) return false;
  }
  return true;
}

function canonicalRoute(points, start, end) {
  require(list(points) && points.length >= 2 && points.every(point), 'Invalid wire vertices.');
  const route = [start, ...points.slice(1, -1), end];
  require(validRoute(route), 'A wire is diagonal, collapsed or reverses direction.');
  return route;
}

function migrateProperties(part, symbol, version) {
  if (version < 5) {
    require((part.reference === undefined || typeof part.reference === 'string') &&
      (part.value === undefined || typeof part.value === 'string'), 'Invalid legacy reference or value.');
    part.properties = [
      { id: 'reference', value: part.reference?.trim() ?? '', visible: symbol.showsReference },
      { id: 'value', value: part.value?.trim() ?? '', visible: true },
    ];
    delete part.reference;
    delete part.value;
  } else {
    require(part.reference === undefined && part.value === undefined, 'Unexpected legacy reference or value.');
  }
  index(part.properties, (key) => typeof key === 'string' && /^[a-z][a-z0-9_]*$/.test(key), 'property');
  require(part.properties[0]?.id === 'reference' && part.properties[1]?.id === 'value',
    'Reference and Value must be the first two properties.');
  const names = new Set(['reference', 'value']);
  for (const [i, entry] of part.properties.entries()) {
    require(typeof entry.value === 'string' && typeof entry.visible === 'boolean', 'Invalid property value.');
    entry.value = entry.value.trim();
    require(singleLine(entry.value), 'Property values must be single-line text.');
    if (i < 2) {
      require(entry.name === undefined || entry.name === '', 'Reserved properties cannot be renamed.');
      delete entry.name;
    } else {
      const name = entry.name;
      require(singleLine(name) && name && name === name.trim() && !names.has(name.toLowerCase()),
        'Invalid or duplicate property name.');
      names.add(name.toLowerCase());
    }
  }
  require(version < 5 || part.properties[0].value, 'Reference must not be empty.');
}

function migrateStyle(doc, version) {
  if (version >= 11 && version <= 14) {
    require(['standard', 'hand-drawn'].includes(doc.drawingStyle), 'Invalid drawing style.');
    if (version >= 12) {
      require(['individual', 'consistent'].includes(doc.drawingVariation) && [1, 2].includes(doc.drawingStrokes),
        'Invalid drawing variation or stroke count.');
    }
    if (version >= 13) {
      require(number(doc.drawingLooseness) && doc.drawingLooseness >= 0 && doc.drawingLooseness <= 3,
        'Invalid drawing looseness.');
    }
  }
  delete doc.drawingStyle;
  delete doc.drawingVariation;
  delete doc.drawingStrokes;
  delete doc.drawingLooseness;
}

export function readDocument(doc, bundled) {
  const version = doc?.formatVersion;
  require(Number.isInteger(version) && version >= 1 && version <= 15, 'Expected a project version from 1 to 15.');
  const warnings = [];
  require(number(doc.grid?.spacing) && doc.grid.spacing > 0, 'Invalid grid spacing.');
  const parts = index(doc.components, id, 'component');
  const nodes = index(doc.nodes, id, 'node');
  const symbols = version < 3 ? bundled : symbolIndex(doc.symbols);
  require(symbols, 'The bundled library is required for this legacy project.');
  const wires = index(doc.wires, id, 'wire');
  if (version < 9) doc.notes = [];
  const notes = index(doc.notes, id, 'note');
  const references = new Set();
  for (const part of parts.values()) {
    const symbol = symbols.get(part.kind);
    require(symbol && position(part) && [0, 90, 180, 270].includes(part.rotation),
      `Invalid component or missing symbol ${part.kind}.`);
    require(version === 1 ? part.mirrored === undefined : typeof part.mirrored === 'boolean',
      'Invalid component mirror state.');
    if (version === 1) part.mirrored = false;
    require(version < 8 ? part.propertyBlockJustification === undefined : justification(part.propertyBlockJustification),
      'Invalid property justification.');
    if (version < 8) part.propertyBlockJustification = 'left';
    require((part.propertyBlockOffset === undefined || (version >= 6 && position(part.propertyBlockOffset))) &&
      (part.valueFontSize === undefined || (version >= 14 && Number.isInteger(part.valueFontSize) &&
        part.valueFontSize >= 0 && part.valueFontSize <= 72)),
      'Invalid property placement.');
    migrateProperties(part, symbol, version);
    const reference = part.properties[0].value;
    require(!reference || !references.has(reference), `Duplicate reference ${reference}.`);
    if (reference) references.add(reference);
  }
  for (const part of parts.values()) {
    if (part.properties[0].value) continue;
    const prefix = symbols.get(part.kind).referencePrefix;
    let count = 1;
    while (references.has(prefix + count)) count++;
    part.properties[0].value = prefix + count;
    references.add(prefix + count);
    warnings.push(`Generated reference ${prefix + count} for component ${part.id}.`);
  }
  const closure = layoutClosure(doc.components.map(({ kind }) => kind), symbols);
  if (version < 3) {
    doc.symbols = structuredClone(closure.map((key) => symbols.get(key)));
  } else {
    require(closure.length === symbols.size, 'The project contains unused embedded symbols.');
    require(doc.symbols.every((symbol) => (version >= 7 || symbol.layoutControls === undefined) &&
      (version >= 14 || symbol.centeredValue === undefined)), 'Symbol metadata requires a newer format version.');
  }
  for (const note of notes.values()) {
    require(position(note) && typeof note.text === 'string' && !note.text.includes('\0') &&
      number(note.width) && note.width >= 20 && note.width <= 1e6 && number(note.x + note.width), 'Invalid note.');
    if (version === 9) Object.assign(note, { justification: 'left', fillColor: 'none', outlineColor: 'none' });
    require(justification(note.justification) && color(note.fillColor) && color(note.outlineColor),
      'Invalid note appearance.');
  }
  for (const node of nodes.values()) require(position(node), 'Invalid node position.');
  const used = new Set();
  for (const wire of wires.values()) {
    const start = endpointPosition(wire.start, parts, symbols, nodes);
    const end = endpointPosition(wire.end, parts, symbols, nodes);
    const route = canonicalRoute(wire.points, start, end);
    if (!same(wire.points[0], start)) warnings.push(`Recalculated the start of wire ${wire.id}.`);
    if (!same(wire.points.at(-1), end)) warnings.push(`Recalculated the end of wire ${wire.id}.`);
    wire.points = route;
    used.add(endpointKey(wire.start));
    used.add(endpointKey(wire.end));
  }
  doc.nodes = doc.nodes.filter(({ id }) => {
    if (used.has(`n:${id}`)) return true;
    warnings.push(`Discarded unreferenced node ${id}.`);
    return false;
  });
  migrateStyle(doc, version);
  doc.formatVersion = 15;
  return { doc, version, warnings };
}

export function junctions(doc) {
  const counts = new Map();
  for (const wire of doc.wires) {
    for (const [end, location] of [[wire.start, wire.points[0]], [wire.end, wire.points.at(-1)]]) {
      const key = endpointKey(end);
      if (!counts.has(key)) counts.set(key, { location, count: 'node' in end ? 0 : 1 });
      counts.get(key).count++;
    }
  }
  return [...counts.values()].filter(({ count }) => count >= 3).map(({ location }) => location);
}
