// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 Oliver Gardiner

import { svg } from './drawing.mjs';

export function showTransientResult(container, result, reference, setReference) {
  const summary = document.createElement('p');
  const gain = result.gainDb === null ? 'No measurable output fundamental' : result.gainDb.toFixed(3) + ' dB fundamental gain';
  const thd = result.thd === null ? '' : ', ' + (result.thd * 100).toFixed(2) + '% THD (harmonics 2–5)';
  summary.textContent = gain + ' relative to the sine generator' + thd + '.';
  const peak = document.createElement('p');
  peak.textContent = 'OUT minimum ' + result.minimum.toFixed(5) + ' V · maximum ' + result.maximum.toFixed(5) + ' V';
  const input = document.createElement('p');
  input.textContent = 'Generator ' + result.peak + ' V peak · IN fundamental ' + result.inputFundamental.toFixed(5) + ' V peak';
  const compression = document.createElement('p');
  compression.id = 'spice-compression';
  const referenceButton = document.createElement('button');
  referenceButton.type = 'button';
  referenceButton.textContent = 'Use as small-signal reference';
  referenceButton.disabled = result.gainDb === null;
  function describeReference(value) {
    compression.textContent = value === null || result.gainDb === null ?
      'Run at a low level and set a reference to measure gain compression.' :
      'Gain compression: ' + (value - result.gainDb).toFixed(3) + ' dB.';
  }
  describeReference(reference);
  referenceButton.onclick = () => {
    setReference(result.gainDb);
    describeReference(result.gainDb);
  };

  const plot = svg('svg', {viewBox: '0 0 440 228', role: 'img',
    'aria-label': 'Settled input and output voltages on separate vertical scales over five sine periods'});
  const start = result.time[0], duration = result.time.at(-1) - start;
  const x = (t) => 68 + 355 * (t - start) / duration;
  for (const [label, values, top] of [['IN', result.input, 15], ['OUT', result.output, 112]]) {
    const maximum = Math.max(...values), minimum = Math.min(...values);
    const span = maximum - minimum || 1;
    const y = (v) => top + 77 * (maximum - v) / span;
    plot.append(svg('path', {d: 'M68 ' + top + 'v77h355', fill: 'none', stroke: 'currentColor'}));
    plot.append(svg('polyline', {points: values.map((v, i) => x(result.time[i]) + ',' + y(v)).join(' '),
      fill: 'none', stroke: 'currentColor', 'stroke-width': 1.5}));
    for (const [text, dy] of [[maximum.toFixed(4), 5], [label + ' (V)', 43], [minimum.toFixed(4), 77]]) {
      plot.append(svg('text', {x: 63, y: top + dy, 'text-anchor': 'end', fill: 'currentColor', 'font-size': 10}, text));
    }
  }
  for (let i = 0; i <= 5; i++) {
    const time = start + duration * i / 5;
    plot.append(svg('text', {x: x(time), y: 205, 'text-anchor': 'middle', fill: 'currentColor', 'font-size': 10},
      (time * 1000).toFixed(2)));
  }
  plot.append(svg('text', {x: 245, y: 224, 'text-anchor': 'middle', fill: 'currentColor', 'font-size': 11}, 'Time (ms)'));
  container.append(input, summary, peak, compression);
  if (setReference) container.append(referenceButton);
  container.append(plot);
}
