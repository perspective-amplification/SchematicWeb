// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 Oliver Gardiner

import { property } from './document.mjs';
import { circuitNets, terminal } from './spice.mjs';

const families = new Map([
  ['NChannelJFET.Compact30', {prefix: 'J', type: 'njf', pins: ['drain', 'gate', 'source']}],
  ['PNP.Compact30', {prefix: 'Q', type: 'pnp', pins: ['collector', 'base', 'emitter']}],
  ['NPN.Compact30', {prefix: 'Q', type: 'npn', pins: ['collector', 'base', 'emitter']}],
  ['OpAmp.Grid10.NoSupplies', {prefix: 'X', type: 'subckt'}],
]);
export const mappedDevice = (kind) => families.get(kind);

const portKinds = new Set(['Port.Input', 'Port.Output', 'Rail.VCC']);
const name = /^[a-z0-9_]+$/i;

function positive(value, label) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    throw new Error('Invalid ' + label + ' in the simulation setup.');
  }
  return value;
}

function passiveValue(value) {
  const scales = { r: 1, k: 1e3, meg: 1e6, m: 1e-3, u: 1e-6, n: 1e-9, p: 1e-12 };
  const text = value.trim().toLowerCase().replace(/[µμ]/g, 'u');
  const marked = /^(\d+)(r|k|meg|m|u|n|p)(\d+)$/.exec(text);
  const plain = /^(\d+(?:\.\d*)?|\.\d+)(meg|[rkmunp])?(?:f|ohm|Ω)?$/u.exec(text);
  const match = marked ?? plain;
  if (!match) throw new Error('Unsupported passive value ' + value + '.');
  return positive(Number(marked ? match[1] + '.' + match[3] : match[1]) * (scales[match[2]] ?? 1), value);
}

// The lightweight WASM build lacks XSPICE. Preserve linear E/F POLY sources as B sources.
function linearPolySource(line) {
  const match = /^([ef]\w*)\s+(\w+)\s+(\w+)\s+poly\((\d+)\)\s+(.+)$/i.exec(line);
  if (!match) return line;
  const [, instance, plus, minus, countText, tail] = match;
  const voltage = instance[0].toLowerCase() === 'e';
  const count = Number(countText);
  const controls = voltage ? [...tail.matchAll(/\((\w+)\s*,\s*(\w+)\)/g)] : [];
  const rest = voltage ? tail.replace(/\(\w+\s*,\s*\w+\)/g, '').trim().split(/\s+/) : tail.split(/\s+/);
  const variables = voltage ? controls.map(([, a, b]) => 'v(' + a + ',' + b + ')') :
    rest.splice(0, count).map((control) => 'i(' + control + ')');
  if (variables.length !== count || rest.length !== count + 1 ||
      !rest.every((value) => /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value))) {
    throw new Error('Only linear POLY sources are supported: ' + instance + '.');
  }
  const expression = [rest[0], ...variables.map((v, i) => '(' + rest[i + 1] + ')*' + v)].join('+');
  return ['B_' + instance, plus, minus, (voltage ? 'V=' : 'I=') + expression].join(' ');
}

// Import model declarations and self-contained subcircuits, with no SPICE control commands.
export function readModels(texts) {
  const models = new Map();
  for (const text of texts) {
    let entry;
    let subcircuit;
    for (const raw of text.replace(/^\uFEFF|\x1a\s*$/g, '').split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith('*')) continue;
      const tokens = line.split(/\s+/);
      const directive = tokens[0].toLowerCase();
      if (directive === '.model' || directive === '.subckt') {
        if (!name.test(tokens[1] ?? '') || !tokens[2]) throw new Error('Invalid model declaration: ' + line);
        if (subcircuit && directive === '.subckt') throw new Error('Nested subcircuits are outside this setup.');
        if (subcircuit) {
          subcircuit.lines.push(line);
          entry = subcircuit;
          continue;
        }
        const key = tokens[1].toLowerCase();
        if (models.has(key)) throw new Error('Duplicate imported model ' + tokens[1] + '.');
        entry = { key, type: directive === '.model' ? tokens[2].split('(')[0].toLowerCase() : 'subckt',
          ports: directive === '.subckt' ? tokens.slice(2) : [], lines: [line] };
        models.set(key, entry);
        if (directive === '.subckt') subcircuit = entry;
      } else if (directive === '.ends' && subcircuit) {
        subcircuit.lines.push(line);
        entry = subcircuit = undefined;
      } else if (entry && (line.startsWith('+') || (subcircuit && /^[rcldvefgihqjmb][a-z0-9_]+\s/i.test(line)))) {
        // Desktop ngspice ignores these four parameters on the onsemi NJF card.
        if (entry.key === 'mmbfj201' && entry.type === 'njf' &&
            /^\+\s*(isr|nr|alpha|vk)\s*=\s*\S+\s*$/i.test(line)) continue;
        entry.lines.push(linearPolySource(line));
      } else {
        throw new Error('Unsupported model line: ' + line);
      }
    }
    if (subcircuit) throw new Error('An imported subcircuit is missing .ends.');
  }
  return models;
}

function transientOptions(value) {
  const peak = positive(value?.peak, 'sine peak amplitude');
  const frequency = positive(value?.frequency, 'sine frequency');
  const duration = positive(value?.duration, 'transient duration');
  const step = positive(value?.step, 'maximum time step');
  const offset = value?.offset;
  if (!Number.isFinite(offset)) throw new Error('Enter a finite sine DC offset.');
  if (duration * frequency < 6) throw new Error('Run for at least six sine periods.');
  if (step * frequency > 0.05) throw new Error('Set the maximum time step to at most one twentieth of the sine period.');
  if (duration / step > 200000) throw new Error('Shorten the run or increase the maximum time step to stay within 200,000 steps.');
  return {peak, frequency, duration, step, offset};
}

export function exportMappedSpice(doc, setup, texts, analysis) {
  return mappedDeck(doc, setup, readModels(texts), analysis);
}

export function validateSetupTerminals(doc, setup) {
  mappedDeck(doc, setup, null, 'dc');
}

function mappedDeck(doc, setup, models, analysis) {
  if (setup?.version !== 1 || !['dc', 'ac', 'tran'].includes(analysis)) throw new Error('Unsupported simulation setup.');
  const symbols = new Map(doc.symbols.map((symbol) => [symbol.id, symbol]));
  const refs = new Map(doc.components.map((part) => [property(part, 'reference').value, part]));
  function key(ref, pin) {
    const part = refs.get(ref);
    const index = symbols.get(part?.kind)?.terminals.findIndex(({name}) => name === pin);
    if (index === undefined || index < 0) throw new Error('Unknown terminal ' + ref + '.' + pin + '.');
    return terminal(part.id, index);
  }
  const terminalKey = (anchor) => key(anchor?.[0], anchor?.[1]);
  const nets = circuitNets(doc, [terminalKey(setup.return)]);
  function node(ref, pin) {
    const result = nets.get(key(ref, pin));
    if (!result) throw new Error('Unwired terminal ' + ref + '.' + pin + '.');
    return result;
  }
  const at = (anchor) => node(anchor?.[0], anchor?.[1]);
  const supply = at(setup.supply?.at), bias = at(setup.bias?.at);
  const input = at(setup.input?.at), output = at(setup.output?.at);
  if (new Set(['0', supply, bias, input, output]).size !== 5) throw new Error('Setup anchors must be on distinct nets.');
  const sine = analysis === 'tran' ? transientOptions(setup.transient) : null;
  const stimulus = sine ? 'SIN(' + sine.offset + ' ' + sine.peak + ' ' + sine.frequency + ')' : 'AC 1';
  const lines = ['SchematicWeb mapped circuit', 'Vsupply ' + supply + ' 0 DC ' + positive(setup.supply.volts, 'supply'),
    'Vbias ' + bias + ' 0 DC ' + positive(setup.bias.volts, 'reference voltage'),
    'Vinput stimulus 0 DC ' + (sine?.offset ?? 0) + ' ' + stimulus, 'Rsource stimulus ' + input + ' ' + positive(setup.input.ohms, 'source impedance'),
    'Rload ' + output + ' 0 ' + positive(setup.output.ohms, 'load impedance')];
  for (const [ref, part] of refs) {
    const family = families.get(part.kind);
    if (portKinds.has(part.kind) || part.kind === 'Ground') continue;
    if (family) {
      const binding = setup.bindings?.[ref];
      if (typeof binding?.model !== 'string') throw new Error('No model binding for ' + ref + '.');
      const model = models?.get(binding.model.toLowerCase());
      if (models && (!model || model.type !== family.type)) {
        throw new Error('Import the ' + family.type + ' model ' + binding.model + ' for ' + ref + '.');
      }
      const pinCount = family.pins?.length ?? model?.ports.length ?? binding.pins?.length;
      if (!Array.isArray(binding.pins) || binding.pins.length !== pinCount) throw new Error('Incomplete pin map for ' + ref + '.');
      if (family.pins && binding.pins.some((pin, i) => pin !== family.pins[i])) {
        throw new Error('Expected ' + family.pins.join(', ') + ' in the model pin map for ' + ref + '.');
      }
      if (!family.pins) {
        const visible = binding.pins.filter((pin) => typeof pin === 'string');
        const terminals = symbols.get(part.kind).terminals;
        if (visible.length !== terminals.length || terminals.some(({name}) => !visible.includes(name))) {
          throw new Error('Map every visible terminal on ' + ref + ' exactly once.');
        }
      }
      const pins = binding.pins.map((pin) => Array.isArray(pin) ? at(pin) : node(ref, pin));
      lines.push([family.prefix + part.id, ...pins, binding.model].join(' '));
      continue;
    }
    const value = property(part, 'value').value;
    if (part.kind === 'Potentiometer') {
      const fraction = positive(setup.wipers?.[ref], ref + ' wiper position');
      if (fraction >= 1) throw new Error('Use a wiper position between 0 and 1 for ' + ref + '.');
      const total = passiveValue(value.replace(/^[a-c](?=\d)/i, ''));
      const wiper = node(ref, 'wiper');
      for (const [end, ratio] of [['1', fraction], ['2', 1 - fraction]]) {
        const net = node(ref, end);
        if (net !== wiper) lines.push(['Rpot' + part.id + end, net, wiper, total * ratio].join(' '));
      }
    } else {
      const suffix = part.kind === 'Resistor' ? 'R' : part.kind === 'Capacitor' ? 'C' : '';
      if (!suffix) throw new Error('Unsupported component ' + ref + ' (' + part.kind + ').');
      lines.push([suffix + part.id, node(ref, '1'), node(ref, '2'), passiveValue(value)].join(' '));
    }
  }
  if (models) for (const model of models.values()) lines.push(...model.lines);
  if (analysis === 'dc') {
    for (const [label, anchor] of Object.entries(setup.probes ?? {})) {
      if (!name.test(label)) throw new Error('Use letters, digits or underscores in probe names.');
      lines.push('* probe ' + label + ' ' + at(anchor));
    }
    lines.push('.op');
  } else if (sine) {
    const start = Math.max(0, sine.duration - 6 / sine.frequency);
    lines.push('* sine ' + sine.frequency + ' ' + sine.peak,
      '.tran ' + [sine.step, sine.duration, start, sine.step].join(' '),
      '.print tran v(' + input + ') v(' + output + ')');
  } else {
    lines.push('.ac dec 200 10 1meg', '.print ac vm(' + output + ')');
  }
  lines.push('.end', '');
  return lines.join('\n');
}
