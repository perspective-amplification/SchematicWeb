// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 Oliver Gardiner

import { endpointKey, property } from './document.mjs';

const ports = new Set(['Jack', 'Port.Input', 'Port.Output', 'Port.Bidirectional']);
const devices = new Map([['Resistor', 'R'], ['Capacitor', 'C']]);
const terminal = (id, index = 0) => endpointKey({ component: id, terminal: index });

export function spiceAnchors(doc) {
  return doc.components.filter((part) => ports.has(part.kind)).map((part) => {
    const reference = property(part, 'reference').value;
    const value = property(part, 'value').value;
    return { id: part.id, reference, value };
  });
}

function circuitNets(doc) {
  const neighbours = new Map();
  for (const { start, end } of doc.wires) {
    const a = endpointKey(start), b = endpointKey(end);
    if (!neighbours.has(a)) neighbours.set(a, []);
    if (!neighbours.has(b)) neighbours.set(b, []);
    neighbours.get(a).push(b);
    neighbours.get(b).push(a);
  }

  const ground = doc.components.filter(({kind}) => kind === 'Ground');
  const nets = new Map();
  function label(start, name) {
    const queue = [start];
    for (let i = 0; i < queue.length; i++) {
      const key = queue[i];
      if (nets.has(key)) continue;
      nets.set(key, name);
      queue.push(...neighbours.get(key));
    }
  }

  for (const part of ground) {
    const key = terminal(part.id);
    if (neighbours.has(key)) label(key, '0');
  }
  if (!nets.size) throw new Error('Connect a Ground symbol to provide the AC source return.');
  let next = 1;
  for (const key of neighbours.keys()) {
    if (!nets.has(key)) label(key, 'n' + next++);
  }
  return nets;
}

export function exportSpice(doc, source, probe) {
  const nets = circuitNets(doc);
  const anchors = spiceAnchors(doc);
  function anchorNet(id, role) {
    if (!anchors.some((anchor) => anchor.id === id)) throw new Error('Choose a port for the ' + role + '.');
    const net = nets.get(terminal(id));
    if (!net || net === '0') throw new Error('Connect the ' + role + ' port to a signal net.');
    return net;
  }
  const input = anchorNet(source, 'source');
  const output = anchorNet(probe, 'probe');
  if (input === output) throw new Error('Choose source and probe ports on different nets.');

  const lines = ['SchematicWeb AC sweep', 'Vinput ' + input + ' 0 AC 1'];
  for (const part of doc.components) {
    if (ports.has(part.kind) || part.kind === 'Ground') continue;
    const reference = property(part, 'reference').value;
    const prefix = devices.get(part.kind);
    if (!prefix) throw new Error('SPICE export does not support ' + reference + ' (' + part.kind + ').');
    const a = nets.get(terminal(part.id)), b = nets.get(terminal(part.id, 1));
    if (!a || !b) throw new Error('Connect both terminals of ' + reference + '.');
    const value = property(part, 'value').value.trim();
    // Accept numeric SPICE values with a single engineering suffix.
    const match = /^(\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+|meg|[tgkmunpf])?$/i.exec(value);
    if (!match || !(Number(match[1]) > 0) || !Number.isFinite(parseFloat(value))) {
      throw new Error('Enter a positive SPICE value for ' + reference + ', such as 10k or 10n.');
    }
    // Use the stable instance ID to avoid duplicate or invalid drawing references.
    lines.push([prefix + part.id, a, b, value].join(' '));
  }
  lines.push('.ac dec 200 10 1meg', '.print ac vm(' + output + ')', '.end', '');
  return lines.join('\n');
}
