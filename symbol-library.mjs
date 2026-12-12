// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 Oliver Gardiner
const finite = Number.isFinite;
const pair = (value) => Array.isArray(value) && value.length === 2 && value.every(finite);
const clean = (value) => typeof value === 'string' && value.length > 0 &&
  value === value.trim() && !/[\r\n\0]/.test(value);
const key = (value) => typeof value === 'string' && /^[a-z][a-z0-9_]*$/.test(value);
const size = { M: 3, L: 3, C: 7, Z: 1 };
const kinds = new Set(['Line', 'Polyline', 'Polygon', 'Circle', 'Path']);

function validPrimitive(item) {
  if (!item || !kinds.has(item.kind) ||
      (item.filled !== undefined && typeof item.filled !== 'boolean') ||
      (item.fillColor !== undefined && !['white', 'black'].includes(item.fillColor))) return false;
  const open = item.kind === 'Line' || item.kind === 'Polyline';
  if (item.fillColor === 'black' && (!item.filled || open)) return false;
  if (item.kind === 'Path') {
    return item.points === undefined && item.radius === undefined &&
      (item.fillRule === undefined || ['nonzero', 'evenodd'].includes(item.fillRule)) &&
      Array.isArray(item.segments) && item.segments[0]?.[0] === 'M' &&
      item.segments.every((segment) => Array.isArray(segment) && Object.hasOwn(size, segment[0]) &&
        segment.length === size[segment[0]] && segment.slice(1).every(finite));
  }
  if (!Array.isArray(item.points) || !item.points.every(pair) ||
      item.segments !== undefined || item.fillRule !== undefined) return false;
  const count = item.points.length;
  if (item.kind === 'Circle') return count === 1 && finite(item.radius) && item.radius > 0;
  return item.radius === undefined && (item.kind === 'Line' ? count === 2 :
    count >= (item.kind === 'Polyline' ? 2 : 3));
}

function validateControls(symbol) {
  const controls = symbol.layoutControls;
  if (controls === undefined) return;
  if (!Array.isArray(controls)) throw new Error(`Invalid layout controls in ${symbol.id}.`);
  const controlsSeen = new Set();
  const terminals = new Set(symbol.terminals.map((pin) => pin.name));
  for (const control of controls) {
    if (!control || !key(control.key) || controlsSeen.has(control.key) || !clean(control.label) ||
        !Array.isArray(control.choices) || control.choices.length < 2) {
      throw new Error(`Invalid layout control in ${symbol.id}.`);
    }
    controlsSeen.add(control.key);
    const visited = new Set();
    for (const choice of control.choices) {
      const current = choice?.key === control.current;
      if (!choice || !key(choice.key) || visited.has(choice.key) || !clean(choice.label) ||
          !clean(choice.symbol) || (choice.symbol === symbol.id) !== current ||
          !Array.isArray(choice.terminals) || choice.terminals.length !== terminals.size) {
        throw new Error(`Invalid layout choice in ${symbol.id}.`);
      }
      visited.add(choice.key);
      const from = new Set();
      const to = new Set();
      for (const mapping of choice.terminals) {
        if (!mapping || !terminals.has(mapping.from) || !clean(mapping.to) ||
            from.has(mapping.from) || to.has(mapping.to) || (current && mapping.from !== mapping.to)) {
          throw new Error(`Invalid layout terminal mapping in ${symbol.id}.`);
        }
        from.add(mapping.from);
        to.add(mapping.to);
      }
    }
    if (!visited.has(control.current)) throw new Error(`Missing current layout in ${symbol.id}.`);
  }
}

export function symbolIndex(definitions) {
  if (!Array.isArray(definitions)) throw new Error('Missing embedded symbol list.');
  const symbols = new Map();
  for (const symbol of definitions) {
    if (!symbol || !clean(symbol.id) || symbols.has(symbol.id) ||
        typeof symbol.name !== 'string' || !symbol.name.trim() ||
        typeof symbol.category !== 'string' || !symbol.category.split('/').every(clean) ||
        typeof symbol.referencePrefix !== 'string' || !symbol.referencePrefix.trim() ||
        typeof symbol.showsReference !== 'boolean' ||
        (symbol.paletteVisible !== undefined && typeof symbol.paletteVisible !== 'boolean') ||
        (symbol.centeredValue !== undefined && typeof symbol.centeredValue !== 'boolean') ||
        (symbol.defaultValue !== undefined && (typeof symbol.defaultValue !== 'string' ||
          /[\r\n\0\u2028\u2029]/.test(symbol.defaultValue))) ||
        (symbol.defaultPropertyJustification !== undefined &&
          !['left', 'middle', 'right'].includes(symbol.defaultPropertyJustification))) {
      throw new Error(`Invalid or duplicate symbol: ${symbol?.id ?? '(missing ID)'}.`);
    }
    if (!Array.isArray(symbol.primitives) || !symbol.primitives.length || !symbol.primitives.every(validPrimitive)) {
      throw new Error(`Invalid artwork in ${symbol.id}.`);
    }
    if (!Array.isArray(symbol.terminals) || !symbol.terminals.length ||
        !symbol.terminals.every((pin) => pin && typeof pin.name === 'string' && pin.name.trim() &&
          finite(pin.x) && finite(pin.y)) ||
        new Set(symbol.terminals.map((pin) => pin.name)).size !== symbol.terminals.length ||
        new Set(symbol.terminals.map((pin) => `${pin.x},${pin.y}`)).size !== symbol.terminals.length) {
      throw new Error(`Invalid terminals in ${symbol.id}.`);
    }
    validateControls(symbol);
    symbols.set(symbol.id, symbol);
  }
  return symbols;
}

export function layoutClosure(roots, symbols) {
  const pending = [...roots];
  const used = new Set();
  while (pending.length) {
    const id = pending.pop();
    if (used.has(id)) continue;
    const symbol = symbols.get(id);
    if (!symbol) throw new Error(`Missing symbol ${id}.`);
    used.add(id);
    for (const control of symbol.layoutControls ?? []) {
      for (const choice of control.choices) {
        const target = symbols.get(choice.symbol);
        const targetControl = target?.layoutControls?.find((item) => item.key === control.key);
        if (targetControl?.current !== choice.key || target.terminals.length !== symbol.terminals.length ||
            !choice.terminals.every(({ to }) => target.terminals.some((pin) => pin.name === to))) {
          throw new Error(`Invalid layout alternative ${choice.symbol} for ${id}.`);
        }
        pending.push(choice.symbol);
      }
    }
  }
  return [...used].sort();
}

export async function loadBundledSymbols(readJson) {
  const manifest = await readJson('manifest.json');
  const entries = new Map();
  function walk(categories, parent = []) {
    for (const { name, symbols = [], children = [] } of categories) {
      const category = [...parent, name];
      for (const file of symbols) {
        if (!/^[a-z0-9-]+\.json$/.test(file) || entries.has(file)) {
          throw new Error(`Invalid or duplicate bundled symbol filename: ${file}.`);
        }
        entries.set(file, category.join('/'));
      }
      walk(children, category);
    }
  }
  walk(manifest.categories);
  const definitions = await Promise.all(Array.from(entries, async ([file, category]) => {
    const symbol = await readJson(file);
    if (symbol.category !== category) throw new Error(`Incorrect category for ${file}.`);
    return symbol;
  }));
  const symbols = symbolIndex(definitions);
  layoutClosure(symbols.keys(), symbols);
  return symbols;
}
