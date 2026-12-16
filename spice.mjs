// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 Oliver Gardiner

import { endpointKey, property } from './document.mjs';

const ports = new Set(['Jack', 'Port.Input', 'Port.Output', 'Port.Bidirectional']);
const devices = new Map([['Resistor', 'R'], ['Capacitor', 'C']]);
const npnKind = 'NPN.Compact30';
export const npnRoles = ['collector', 'base', 'emitter'];
const npnModel = '.model BiasNpn NPN(IS=1e-14 BF=100)';
export const terminal = (id, index = 0) => endpointKey({ component: id, terminal: index });

export function spiceAnchors(doc) {
  return doc.components.filter((part) => ports.has(part.kind)).map((part) => {
    const reference = property(part, 'reference').value;
    const value = property(part, 'value').value;
    return { id: part.id, reference, value };
  });
}

export function circuitNets(doc, returnKeys = []) {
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

  for (const key of [...returnKeys, ...ground.map(({id}) => terminal(id))]) {
    if (neighbours.has(key)) label(key, '0');
  }
  if (!nets.size) throw new Error('Connect a Ground symbol to provide the source return.');
  let next = 1;
  for (const key of neighbours.keys()) {
    if (!nets.has(key)) label(key, 'n' + next++);
  }
  return nets;
}

function anchorNet(doc, nets, id, role) {
  const anchors = spiceAnchors(doc);
  if (!anchors.some((anchor) => anchor.id === id)) throw new Error('Choose a port for the ' + role + '.');
  const net = nets.get(terminal(id));
  if (!net || net === '0') throw new Error('Connect the ' + role + ' port to a signal net.');
  return net;
}

export function spiceTransistors(doc) {
  return doc.components.filter(({kind}) => kind === npnKind);
}

function npnInstance(doc, nets, binding) {
  const part = spiceTransistors(doc).find(({id}) => id === binding?.id);
  if (!part) throw new Error('Assign the NPN bias model to a transistor.');
  const reference = property(part, 'reference').value;
  const terminals = doc.symbols.find(({id}) => id === part.kind).terminals;
  const pins = npnRoles.map((role) => binding.pins?.[role]);
  if (new Set(pins).size !== 3 || pins.some((pin) => !Number.isInteger(pin) || !terminals[pin])) {
    throw new Error('Map collector, base and emitter to three distinct terminals on ' + reference + '.');
  }
  const nodes = pins.map((pin) => nets.get(terminal(part.id, pin)));
  if (nodes.some((node) => !node)) throw new Error('Connect all mapped terminals on ' + reference + '.');
  if (new Set(nodes).size !== 3) throw new Error('Connect the three terminals on ' + reference + ' to distinct nets.');
  return { part, nodes };
}

export function exportSpice(doc, source, probe) {
  const nets = circuitNets(doc);
  const input = anchorNet(doc, nets, source, 'source');
  const output = anchorNet(doc, nets, probe, 'probe');
  if (input === output) throw new Error('Choose source and probe ports on different nets.');

  const lines = ['SchematicWeb AC sweep', 'Vinput ' + input + ' 0 AC 1'];
  lines.push(...deviceLines(doc, nets), '.ac dec 200 10 1meg', '.print ac vm(' + output + ')', '.end', '');
  return lines.join('\n');
}

export function exportSpiceBias(doc, supply, volts, binding) {
  if (!Number.isFinite(volts) || volts <= 0) throw new Error('Enter a positive DC supply voltage.');
  const nets = circuitNets(doc);
  const rail = anchorNet(doc, nets, supply, 'supply');
  const {part, nodes} = npnInstance(doc, nets, binding);
  const instance = 'Q' + part.id;
  const lines = ['SchematicWeb NPN operating point', 'Vsupply ' + rail + ' 0 DC ' + volts];
  lines.push(...deviceLines(doc, nets, part.id));
  lines.push('* ' + instance + ' nodes: ' + npnRoles.map((role, i) => role + '=' + nodes[i]).join(' '),
    [instance, ...nodes, 'BiasNpn'].join(' '), npnModel, '.op', '.end', '');
  return lines.join('\n');
}

function deviceLines(doc, nets, mappedId) {
  const lines = [];
  for (const part of doc.components) {
    if (part.id === mappedId || ports.has(part.kind) || part.kind === 'Ground') continue;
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
  return lines;
}
