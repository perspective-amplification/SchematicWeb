// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 Oliver Gardiner

'use strict';
importScripts('./vendor/ngspice/ngspice.js');

self.onmessage = async ({data: {netlist, mode}}) => {
  const log = [];
  const record = (line) => log.push(String(line));
  try {
    const engine = await createNgspice({
      locateFile: (name) => new URL('./vendor/ngspice/' + name, self.location).href,
      ngOut: record,
      ngExit: (status) => record('ngspice exited with status ' + status),
      print: record,
      printErr: record,
    });
    const command = engine.cwrap('ngw_cmd', 'number', ['string']);
    const scripts = '/usr/local/share/ngspice/scripts';
    engine.FS.mkdirTree(scripts);
    engine.FS.writeFile(scripts + '/spinit', '* SchematicWeb\nset noaskquit\n');
    engine.FS.writeFile('/circuit.cir', netlist);
    engine._ngw_init();
    if (command('source /circuit.cir') || command('run')) throw new Error('ngspice failed to run the netlist.');

    const transistor = /^\* (Q\d+) nodes: collector=(\w+) base=(\w+) emitter=(\w+)$/m.exec(netlist);
    if (mode === 'dc' && (!transistor || command('let collector_current = @' + transistor[1].toLowerCase() + '[ic]'))) {
      throw new Error('ngspice could not read the collector current.');
    }
    const plots = JSON.parse(engine.UTF8ToString(engine._ngw_plots()));
    const kind = mode.endsWith('dc') ? 'op' : mode === 'setup-tran' ? 'tran' : 'ac';
    const plot = plots.find(({name}) => name.startsWith(kind));
    if (!plot) throw new Error('ngspice did not return results for this analysis.');

    function vector(name) {
      const entry = plot.vecs.find((vec) => [name, 'v(' + name + ')'].includes(vec.name.toLowerCase()));
      if (!entry?.ptr || !entry.len) throw new Error('ngspice did not return ' + name + '.');
      const start = entry.ptr / 8;
      return Array.from({length: entry.len}, (_, i) => {
        const offset = start + i * (entry.complex ? 2 : 1);
        const value = engine.HEAPF64[offset];
        return entry.complex && name !== plot.scale ? Math.hypot(value, engine.HEAPF64[offset + 1]) : value;
      });
    }

    if (mode === 'dc') {
      const voltage = (node) => node === '0' ? 0 : vector(node)[0];
      const values = {
        collector: voltage(transistor[2]), base: voltage(transistor[3]), emitter: voltage(transistor[4]),
        current: vector('collector_current')[0],
      };
      if (!Object.values(values).every(Number.isFinite)) throw new Error('ngspice returned a non-finite operating point.');
      self.postMessage({mode, values, log});
    } else if (mode === 'setup-dc') {
      const probes = Array.from(netlist.matchAll(/^\* probe (\w+) (\w+)$/gm), ([, label, node]) => ({
        label, voltage: node === '0' ? 0 : vector(node)[0],
      }));
      const supplyCurrent = -vector('vsupply#branch')[0];
      if (![supplyCurrent, ...probes.map(({voltage}) => voltage)].every(Number.isFinite)) {
        throw new Error('ngspice returned a non-finite operating point.');
      }
      self.postMessage({mode, probes, supplyCurrent, log});
    } else if (mode === 'setup-tran') {
      const probes = /^\.print tran v\((n\d+)\) v\((n\d+)\)$/m.exec(netlist);
      const sine = /^\* sine (\S+) (\S+)$/m.exec(netlist);
      if (!probes || !sine) throw new Error('Missing sine or waveform settings.');
      const { analyseTransient } = await import('./spice-transient.mjs');
      const waveform = analyseTransient(vector('time'), vector(probes[1]), vector(probes[2]),
        Number(sine[1]), Number(sine[2]));
      self.postMessage({mode, waveform, log});
    } else {
      const probe = /^\.print ac vm\((n\d+)\)$/m.exec(netlist)?.[1];
      const frequencies = vector('frequency');
      const magnitude = vector(probe);
      if (frequencies.length !== magnitude.length || frequencies.length < 2 ||
          !frequencies.every((f, i) => Number.isFinite(f) && f > (frequencies[i - 1] ?? 0)) ||
          !magnitude.every((v) => Number.isFinite(v) && v >= 0)) {
        throw new Error('ngspice returned an invalid AC sweep.');
      }
      const target = magnitude[0] / Math.SQRT2;
      const upper = magnitude.findIndex((value, i) => i > 0 && target > 0 && value <= target);
      let cutoff = null;
      if (upper > 0) {
        const fraction = (magnitude[upper - 1] - target) / (magnitude[upper - 1] - magnitude[upper]);
        cutoff = frequencies[upper - 1] * (frequencies[upper] / frequencies[upper - 1]) ** fraction;
      }
      self.postMessage({mode, frequencies, magnitude, cutoff, log});
    }
  } catch (error) {
    self.postMessage({error: error.message, log});
  }
};
