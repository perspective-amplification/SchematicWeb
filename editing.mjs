// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 Oliver Gardiner
import { axis, endpointKey, endpointPosition, near, property, same, transform, validRoute } from './document.mjs';
import { layoutClosure } from './symbol-library.mjs';

export const mapById = (items) => new Map(items.map((item) => [item.id, item]));
const sides = ['start', 'end'];
const otherSide = (side) => side === 'start' ? 'end' : 'start';
const oriented = (points, side) => side === 'start' ? points : [...points].reverse();
const copyWiring = (doc) => structuredClone({ wires: doc.wires, nodes: doc.nodes });
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
function snapValue(value, spacing) {
  if (!Number.isFinite(value)) throw new Error('The position must be finite.');
  const snapped = Math.sign(value) * Math.round(Math.abs(value) / spacing) * spacing;
  return Number.isFinite(snapped) ? snapped || 0 : value;
}

export const blankDocument = () => ({
  formatVersion: 15, grid: { spacing: 10 }, components: [], symbols: [], nodes: [], wires: [], notes: [],
});
export const snapPoint = (doc, point) => point.map((value) => snapValue(value, doc.grid.spacing));

export function nextId(items) {
  const id = items.reduce((maximum, item) => Math.max(maximum, item.id), 0) + 1;
  if (id > 0xffffffff) throw new Error('This document has exhausted its available IDs.');
  return id;
}

export function resolvePosition(doc) {
  const parts = mapById(doc.components);
  const symbols = mapById(doc.symbols);
  const nodes = mapById(doc.nodes);
  return (endpoint) => endpointPosition(endpoint, parts, symbols, nodes);
}

export function terminalSites(doc) {
  const symbols = mapById(doc.symbols);
  return doc.components.flatMap((part) => symbols.get(part.kind).terminals.map((pin, terminal) => ({
    point: transform(part, [pin.x, pin.y]), endpoint: { component: part.id, terminal },
  })));
}

function compact(points) {
  const result = [];
  for (const point of points) {
    if (result.length && same(result.at(-1), point)) continue;
    while (result.length >= 2) {
      const a = result.at(-2), b = result.at(-1);
      const direction = axis(a, b);
      if (direction < 0 || axis(b, point) !== direction ||
          (b[direction] - a[direction]) * (point[direction] - b[direction]) <= 0) break;
      result.pop();
    }
    result.push(point);
  }
  return result;
}

export function extendRoute(points, target) {
  const last = points.at(-1);
  if (!last) return [target];
  if (same(last, target)) return points;
  const corner = axis(last, target) < 0 ? [[target[0], last[1]]] : [];
  return compact([...points, ...corner, target]);
}

function fitEndpoints(points, start, end, allowAlternate) {
  if (points.length < 2) throw new Error('The edit would collapse a wire.');
  const changedStart = !same(points[0], start);
  const changedEnd = !same(points.at(-1), end);
  const base = [start, ...points.slice(1, -1), end];
  while (changedStart && base.length > 2 && same(base[0], base[1])) base.splice(1, 1);
  while (changedEnd && base.length > 2 && same(base.at(-1), base.at(-2))) base.splice(-2, 1);
  function bend(route, atStart, alternate) {
    const tip = atStart ? route[0] : route.at(-1);
    const adjacent = atStart ? route[1] : route.at(-2);
    if (axis(tip, adjacent) >= 0 || same(tip, adjacent)) return;
    route.splice(atStart ? 1 : route.length - 1, 0,
      alternate ? [adjacent[0], tip[1]] : [tip[0], adjacent[1]]);
  }
  for (let choice = 0; choice < (allowAlternate ? 4 : 1); choice++) {
    const route = [...base];
    if (changedStart) bend(route, true, choice & 1);
    if (changedEnd) bend(route, false, choice & 2);
    const result = compact(route);
    if (validRoute(result)) return result;
  }
  throw new Error('The edit would create an invalid wire route.');
}

function project(location, start, end, spacing = 0) {
  const along = axis(start, end);
  const target = [...start];
  const coordinate = spacing ? snapValue(location[along], spacing) : location[along];
  target[along] = Math.max(Math.min(start[along], end[along]), Math.min(Math.max(start[along], end[along]), coordinate));
  return target;
}

function segmentHits(wire, point) {
  const hits = [];
  for (let i = 0; i < wire.points.length - 1; i++) {
    const [a, b] = wire.points.slice(i, i + 2);
    if (same(project(point, a, b), point)) {
      if (hits.at(-1) === i - 1 && same(point, a)) continue;
      hits.push(i);
    }
  }
  return hits;
}

export function wireHit(doc, point, tolerance) {
  let best;
  for (const wire of doc.wires) {
    for (let segment = 0; segment < wire.points.length - 1; segment++) {
      const [a, b] = wire.points.slice(segment, segment + 2);
      const gap = distance(point, project(point, a, b));
      if (gap <= tolerance && (!best || gap < best.gap)) best = { wire, segment, gap };
    }
  }
  return best;
}

function routeSite(doc, point, ignored = new Set()) {
  const sites = new Map();
  for (const wire of doc.wires) {
    if (ignored.has(wire.id)) continue;
    if (same(point, wire.points[0])) sites.set(endpointKey(wire.start), { point: wire.points[0], endpoint: wire.start });
    if (same(point, wire.points.at(-1))) sites.set(endpointKey(wire.end), { point: wire.points.at(-1), endpoint: wire.end });
    const hits = segmentHits(wire, point);
    // An interior hit is distinct even if it overlaps another endpoint.
    const interior = hits.length - Number(same(point, wire.points[0])) - Number(same(point, wire.points.at(-1)));
    if (interior > 0) sites.set(`wire:${wire.id}`, { point, wire: wire.id, ambiguous: interior > 1 });
  }
  if (sites.size > 1) return { ambiguous: true };
  return sites.values().next().value;
}

export function connectionAt(doc, point, tolerance) {
  let nearest;
  for (const site of terminalSites(doc).concat(doc.nodes.map(({id, x, y}) => ({
    point: [x, y], endpoint: { node: id },
  })))) {
    const gap = distance(point, site.point);
    if (gap > tolerance) continue;
    if (!nearest || gap < nearest.gap - 1e-9) nearest = { ...site, gap };
    else if (near(gap, nearest.gap)) nearest.ambiguous = true;
  }
  if (nearest) return nearest;
  const hit = wireHit(doc, point, tolerance);
  if (!hit) return undefined;
  const [a, b] = hit.wire.points.slice(hit.segment, hit.segment + 2);
  return routeSite(doc, project(point, a, b, doc.grid.spacing));
}

export function newNode(doc, [x, y]) {
  const id = nextId(doc.nodes);
  doc.nodes.push({ id, x, y });
  return { node: id };
}

function splitWire(doc, wire, point, endpoint) {
  const segment = segmentHits(wire, point)[0];
  if (segment === undefined) throw new Error('The branch is no longer on its wire.');
  const left = compact([...wire.points.slice(0, segment + 1), point]);
  const right = compact([point, ...wire.points.slice(segment + 1)]);
  if (!validRoute(left) || !validRoute(right)) throw new Error('The branch must be inside the route.');
  const tail = { id: nextId(doc.wires), start: endpoint, end: wire.end, points: right };
  wire.end = endpoint;
  wire.points = left;
  doc.wires.splice(doc.wires.indexOf(wire) + 1, 0, tail);
  return tail;
}

function incidentLegs(doc) {
  const groups = new Map();
  for (const wire of doc.wires) {
    for (const side of sides) {
      const key = endpointKey(wire[side]);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push({ wire, side });
    }
  }
  return groups;
}

function direction(a, b) {
  const along = axis(a, b);
  return along < 0 ? -1 : along * 2 + Number(b[along] < a[along]);
}

function joinSharedStretch(doc, legs, group) {
  const endpoint = group[0].wire[group[0].side];
  const routes = group.map(({ wire, side }) => ({ wire, side, points: oriented(wire.points, side) }));
  if (new Set(routes.map(({wire}) => wire.id)).size !== routes.length) return false;
  const origin = routes[0].points[0];
  const shortest = routes.reduce((best, route) =>
    distance(origin, route.points[1]) < distance(origin, best.points[1]) ? route : best);
  const divergence = shortest.points[1];
  const consumed = routes.filter(({points}) => points.length === 2 && same(points[1], divergence));
  const far = new Map(consumed.map(({wire, side}) => {
    const end = wire[otherSide(side)];
    return [endpointKey(end), end];
  }));
  const terminals = [...far.values()].filter((end) => 'component' in end);
  if (far.has(endpointKey(endpoint)) || terminals.length > 1) return false;

  const wiringBefore = copyWiring(doc);
  const slide = 'node' in endpoint && group.length === legs.length;
  const target = terminals[0] ?? (slide ? endpoint : far.values().next().value ?? newNode(doc, divergence));
  const targetKey = endpointKey(target);
  const trunk = slide ? undefined : consumed.find(({wire, side}) => endpointKey(wire[otherSide(side)]) === targetKey);
  for (const route of routes) {
    if (consumed.includes(route)) continue;
    route.wire[route.side] = target;
    route.wire.points = oriented(compact([divergence, ...route.points.slice(1)]), route.side);
  }
  if (!slide && !trunk) doc.wires.push({ id: nextId(doc.wires), start: endpoint, end: target, points: [origin, divergence] });
  const removed = new Set(consumed.filter((route) => route !== trunk).map(({wire}) => wire.id));
  doc.wires = doc.wires.filter(({id}) => !removed.has(id));
  if (slide) far.set(endpointKey(endpoint), endpoint);
  far.delete(targetKey);
  for (const wire of doc.wires) {
    for (const side of sides) if (far.has(endpointKey(wire[side]))) wire[side] = target;
  }
  if ('node' in target) {
    const node = doc.nodes.find(({id}) => id === target.node);
    [node.x, node.y] = divergence;
  }
  const resolve = resolvePosition(doc);
  if (doc.wires.every(({points, start, end}) => validRoute(points) &&
      same(points[0], resolve(start)) && same(points.at(-1), resolve(end)))) return true;
  Object.assign(doc, wiringBefore);
  return false;
}

function splitSharedLeg(doc, groups) {
  for (const legs of groups.values()) {
    if (legs.length < 2) continue;
    const directions = [[], [], [], []];
    for (const leg of legs) {
      const [from, to] = oriented(leg.wire.points, leg.side);
      directions[direction(from, to)]?.push(leg);
    }
    for (const group of directions) {
      if (group.length < 2) continue;
      if (joinSharedStretch(doc, legs, group)) return true;
      // A rolled-back split installs fresh wire objects. Rebind the existing
      // leg records before attempting another candidate.
      const byId = mapById(doc.wires);
      for (const ends of groups.values()) for (const leg of ends) leg.wire = byId.get(leg.wire.id);
    }
  }
  return false;
}

function mergeThroughNode(doc, groups) {
  for (const legs of groups.values()) {
    if (legs.length !== 2 || legs[0].wire === legs[1].wire || !('node' in legs[0].wire[legs[0].side])) continue;
    const [first, second] = [...legs].sort((a, b) => a.wire.id - b.wire.id);
    const [before, after] = first.side === 'end' ? [first, second] : [second, first];
    const points = compact([...oriented(before.wire.points, otherSide(before.side)),
      ...oriented(after.wire.points, after.side).slice(1)]);
    if (!validRoute(points)) continue;
    const start = before.wire[otherSide(before.side)];
    const end = after.wire[otherSide(after.side)];
    Object.assign(first.wire, { start, end, points });
    doc.wires.splice(doc.wires.indexOf(second.wire), 1);
    return true;
  }
  return false;
}

export function tidy(doc) {
  const limit = 16 * (doc.wires.length + doc.nodes.length) + 64;
  for (let i = 0; i < limit; i++) {
    const groups = incidentLegs(doc);
    if (!splitSharedLeg(doc, groups) && !mergeThroughNode(doc, groups)) break;
  }
  const used = incidentLegs(doc);
  doc.nodes = doc.nodes.filter(({id}) => used.has(`n:${id}`));
  return doc;
}

export function attachTerminals(doc, part, ignored) {
  const definition = doc.symbols.find(({id}) => id === part.kind);
  const skipped = [];
  for (const [terminal, {x, y, name}] of definition.terminals.entries()) {
    const point = transform(part, [x, y]);
    const hit = routeSite(doc, point, ignored);
    if (!hit) continue;
    if (hit.ambiguous || hit.endpoint?.component) {
      skipped.push(name);
      continue;
    }
    const target = { component: part.id, terminal };
    if (hit.endpoint) {
      for (const wire of doc.wires) {
        for (const side of sides) {
          if (wire[side].node !== hit.endpoint.node) continue;
          wire[side] = target;
          wire.points[side === 'start' ? 0 : wire.points.length - 1] = point;
          if (!validRoute(wire.points)) throw new Error('Joining the terminal would collapse a wire.');
        }
      }
    } else {
      splitWire(doc, doc.wires.find(({id}) => id === hit.wire), point, target);
    }
  }
  return skipped;
}

export function placeComponent(doc, availableSymbols, kind, location) {
  const next = structuredClone(doc);
  const symbols = new Map(availableSymbols);
  for (const definition of next.symbols) symbols.set(definition.id, definition);
  const definition = symbols.get(kind);
  if (!definition) throw new Error('Requested symbol is unavailable.');
  const [x, y] = snapPoint(doc, location);
  const references = new Set(next.components.map((item) => property(item, 'reference').value));
  let sequence = 1;
  while (references.has(definition.referencePrefix + sequence)) sequence++;
  const part = {
    id: nextId(next.components), kind, x, y, rotation: 0, mirrored: false,
    propertyBlockJustification: definition.defaultPropertyJustification ?? 'left',
    properties: [
      { id: 'reference', value: definition.referencePrefix + sequence, visible: definition.showsReference },
      { id: 'value', value: definition.defaultValue?.trim() ?? '', visible: true },
    ],
  };
  next.components.push(part);
  next.symbols = layoutClosure(next.components.map((item) => item.kind), symbols).map((id) => symbols.get(id));
  const skipped = attachTerminals(next, part, new Set());
  return { doc: tidy(next), id: part.id, skipped };
}

export function editComponent(doc, id, changes) {
  const next = structuredClone(doc);
  const part = next.components.find((item) => item.id === id);
  if (!part || Object.entries(changes).every(([key, value]) => part[key] === value)) return { doc, skipped: [] };
  const before = { ...part };
  const inverseRotation = { x: 0, y: 0, rotation: (360 - before.rotation) % 360, mirrored: false };
  Object.assign(part, changes);
  const resolve = resolvePosition(next);
  const ignored = new Set();
  for (const wire of next.wires) {
    if (wire.start.component !== id && wire.end.component !== id) continue;
    ignored.add(wire.id);
    if (wire.start.component === id && wire.end.component === id) {
      wire.points = wire.points.map(([x, y]) => {
        const [localX, localY] = transform(inverseRotation, [x - before.x, y - before.y]);
        return transform(part, [before.mirrored ? -localX : localX, localY]);
      });
    }
    wire.points = fitEndpoints(wire.points, resolve(wire.start), resolve(wire.end), true);
  }
  const skipped = attachTerminals(next, part, ignored);
  return { doc: tidy(next), skipped };
}

export function moveComponent(doc, component, x, y) {
  const [snappedX, snappedY] = snapPoint(doc, [x, y]);
  return editComponent(doc, component, { x: snappedX, y: snappedY });
}

export function changeSymbolLayout(doc, id, key, choiceKey) {
  const next = structuredClone(doc);
  const part = next.components.find((item) => item.id === id);
  const symbols = mapById(next.symbols);
  const before = symbols.get(part.kind);
  const control = before.layoutControls?.find((item) => item.key === key);
  const choice = control?.choices.find((item) => item.key === choiceKey);
  if (!choice || control.current === choiceKey) return doc;
  const after = symbols.get(choice.symbol);
  const destinations = new Map(choice.terminals.map(({from,to}) => [from,after.terminals.findIndex((pin) => pin.name===to)]));
  part.kind = after.id;
  const resolve = resolvePosition(next);
  for (const wire of next.wires) {
    if (wire.start.component !== id && wire.end.component !== id) continue;
    for (const side of sides) {
      const end = wire[side];
      if (end.component === id) end.terminal = destinations.get(before.terminals[end.terminal].name);
    }
    wire.points = fitEndpoints(wire.points,resolve(wire.start),resolve(wire.end),true);
  }
  next.symbols = layoutClosure(next.components.map((item)=>item.kind),symbols).map((symbol)=>symbols.get(symbol));
  return tidy(next);
}

export function addConnection(doc, startSite, vertices, endSite) {
  if (startSite.wire && startSite.wire === endSite.wire) {
    throw new Error('Choose a different wire for the second branch.');
  }
  const next = structuredClone(doc);
  function materialise(site) {
    if (site.ambiguous) throw new Error('Choose a terminal or a single wire away from the crossing.');
    if (site.endpoint) return site.endpoint;
    if (!site.wire) return newNode(next, site.point);
    const wire = next.wires.find(({id}) => id === site.wire);
    if (!wire) throw new Error('The branch is no longer on its wire.');
    if (same(wire.points[0], site.point)) return wire.start;
    if (same(wire.points.at(-1), site.point)) return wire.end;
    const node = newNode(next, site.point);
    splitWire(next, wire, site.point, node);
    return node;
  }
  const start = materialise(startSite);
  const end = materialise(endSite);
  if (endpointKey(start) === endpointKey(end)) throw new Error('Choose a different endpoint.');
  const points = extendRoute(vertices, endSite.point);
  if (!validRoute(points) || !same(points[0], startSite.point)) throw new Error('Choose a route without diagonal segments or reversals.');
  next.wires.push({ id: nextId(next.wires), start, end, points });
  return tidy(next);
}

export function deleteSelection(doc, selected) {
  const next = structuredClone(doc);
  const parts = new Set(selected.components ?? [selected.component]);
  const wires = new Set(selected.wires ?? [selected.wire]);
  const notes = new Set(selected.notes ?? []);
  next.wires = next.wires.filter(({id}) => !wires.has(id));
  next.notes = next.notes.filter(({id}) => !notes.has(id));
  const resolve = resolvePosition(next);
  const detached = new Map();
  for (const wire of next.wires) {
    for (const side of sides) {
      const end = wire[side];
      if (!parts.has(end.component) || !('component' in end)) continue;
      const key = endpointKey(end);
      if (!detached.has(key)) detached.set(key, newNode(next, resolve(end)));
      wire[side] = detached.get(key);
    }
  }
  next.components = next.components.filter(({id}) => !parts.has(id));
  if (next.components.length === doc.components.length && next.wires.length === doc.wires.length &&
      next.notes.length === doc.notes.length) return doc;
  const symbols = mapById(next.symbols);
  next.symbols = layoutClosure(next.components.map((part) => part.kind), symbols).map((id) => symbols.get(id));
  return tidy(next);
}

function stationaryThrough(legs, moving) {
  const directions = new Set();
  for (const { wire, side } of legs) {
    if (moving.has(wire.id)) continue;
    const [a, b] = oriented(wire.points, side);
    directions.add(direction(a, b));
  }
  return [0, 2].some((dir) => directions.has(dir) && directions.has(dir + 1));
}

export function transformSelection(doc, selection, action, pivot, delta = [0, 0]) {
  if (action === 'translate' && same(delta, [0, 0])) return doc;
  const next = structuredClone(doc);
  const parts = new Set(selection.components);
  const notes = new Set(selection.notes);
  const moving = new Set(selection.wires);
  const steps = { clockwise: 90, counterclockwise: 270, horizontal: 0, vertical: 180 };
  const flip = action === 'horizontal' || action === 'vertical';
  const rotation = steps[action] ?? 0;
  const map = ([x, y]) => action === 'translate' ? [x + delta[0], y + delta[1]] :
    transform({ x: pivot[0], y: pivot[1], rotation, mirrored: flip }, [x - pivot[0], y - pivot[1]]);
  for (const part of next.components) {
    if (!parts.has(part.id)) continue;
    [part.x, part.y] = map([part.x, part.y]);
    part.rotation = (360 + rotation + (flip ? -part.rotation : part.rotation)) % 360;
    if (flip) part.mirrored = !part.mirrored;
  }
  for (const note of next.notes) {
    if (notes.has(note.id)) [note.x, note.y] = map([note.x, note.y]);
  }
  for (const { id, start, end } of doc.wires) {
    if (parts.has(start.component) && parts.has(end.component)) moving.add(id);
  }
  if (!parts.size && !moving.size) return next;
  const groups = incidentLegs(doc);
  for (const node of next.nodes) {
    const legs = groups.get(`n:${node.id}`) ?? [];
    if (!legs.some(({wire}) => moving.has(wire.id))) continue;
    if (legs.every(({wire}) => moving.has(wire.id)) || (action === 'translate' && !stationaryThrough(legs, moving))) {
      [node.x, node.y] = map([node.x, node.y]);
    }
  }
  const resolve = resolvePosition(next);
  for (const wire of next.wires) {
    const start = resolve(wire.start), end = resolve(wire.end);
    const moves = moving.has(wire.id);
    if (!moves && same(wire.points[0], start) && same(wire.points.at(-1), end)) continue;
    if (moves) wire.points = compact(wire.points.map(map));
    if (moves && action === 'translate' && wire.points.length === 2) {
      const along = axis(...wire.points), across = 1 - along;
      const corners = [start, end].map((point, i) => {
        const corner = [...point];
        corner[across] = wire.points[i][across];
        return corner;
      });
      wire.points = compact([start, ...corners, end]);
    }
    wire.points = fitEndpoints(wire.points, start, end, true);
  }
  for (const part of next.components) {
    if (!parts.has(part.id)) continue;
    const ignored = new Set(next.wires.filter(({start, end}) =>
      start.component === part.id || end.component === part.id).map(({id}) => id));
    attachTerminals(next, part, ignored);
  }
  return tidy(next);
}

export function moveWireSegment(doc, wireId, segment, coordinate) {
  const next = structuredClone(doc);
  const wire = next.wires.find(({id}) => id === wireId);
  if (!wire || !wire.points[segment + 1]) return doc;
  const points = wire.points;
  const along = axis(points[segment], points[segment + 1]);
  const across = 1 - along;
  const target = snapValue(coordinate, doc.grid.spacing);
  if (near(target, points[segment][across])) return doc;
  let first = segment, last = segment;
  while (first > 0 && axis(points[first - 1], points[first]) === along) first--;
  while (last + 2 < points.length && axis(points[last + 1], points[last + 2]) === along) last++;
  const touchesEnd = last === points.length - 2;
  const groups = incidentLegs(next);
  for (const side of sides) {
    if ((side === 'start' && first !== 0) || (side === 'end' && !touchesEnd) ||
        !('node' in wire[side])) continue;
    const nodeId = wire[side].node;
    if (!stationaryThrough(groups.get(`n:${nodeId}`), new Set([wire.id]))) {
      next.nodes.find(({id}) => id === nodeId)[across === 0 ? 'x' : 'y'] = target;
    }
  }
  for (let i = first; i <= last + 1; i++) points[i][across] = target;
  const resolve = resolvePosition(next);
  for (const route of next.wires) {
    const start = resolve(route.start), end = resolve(route.end);
    if (route !== wire) {
      if (!same(route.points[0], start) || !same(route.points.at(-1), end)) {
        route.points = fitEndpoints(route.points, start, end, true);
      }
      continue;
    }
    if (first === 0 && !same(points[0], start)) points.unshift(start);
    if (touchesEnd && !same(points.at(-1), end)) points.push(end);
    route.points = fitEndpoints(points, start, end, false);
  }
  return tidy(next);
}

export function changeGrid(doc, spacing) {
  if (!Number.isFinite(spacing) || spacing <= 0) throw new Error('Grid spacing must be a positive number.');
  return spacing === doc.grid.spacing ? doc : { ...doc, grid: { ...doc.grid, spacing } };
}
