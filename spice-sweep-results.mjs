// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 Oliver Gardiner

import { svg } from './drawing.mjs';
import { measureSweep, sweepCsv } from './spice-sweep.mjs';
import { showTransientResult } from './spice-waveform.mjs';

export function sweepChart(series, key, label, unit, selectPoint, reference) {
  const plot = svg('svg', { viewBox: '0 0 440 160', role: 'img', 'aria-label': label + ' versus generator amplitude' });
  const points = series.flatMap((trace) => trace.points);
  const values = points.map((point) => point[key]).filter(Number.isFinite);
  const low = Math.min(0, ...values);
  const high = Math.max(1, ...values);
  const start = Math.min(...points.map(({peak}) => peak)), end = Math.max(...points.map(({peak}) => peak));
  const x = (amplitude) => 62 + (amplitude - start) / (end - start) * 350;
  const y = (value) => 115 - (value - low) / (high - low) * 89;
  const addText = (text, x, y, anchor = 'middle') =>
    plot.append(svg('text', {x, y, 'text-anchor': anchor, fill: 'currentColor', 'font-size': 10}, text));

  addText(label, 237, 14);
  plot.append(svg('path', {d: 'M62 26v89h350', fill: 'none', stroke: 'currentColor'}));
  for (const value of new Set([low, 0, high])) {
    if (value === 0 && low < 0 && y(0) - y(high) < 12) continue;
    addText(value.toFixed(1) + ' ' + unit, 57, y(value) + 3, 'end');
  }
  const ticks = [start, (start + end) / 2, end];
  for (const value of ticks) addText(value.toPrecision(3), x(value), 133);
  addText('Generator amplitude (V peak)', 237, 151);

  if (reference !== undefined) {
    const ordinate = y(reference);
    plot.append(svg('path', {d: 'M62 ' + ordinate + 'H412', stroke: 'currentColor', 'stroke-dasharray': '4 3'}));
    const title = svg('title', {}, '1 dB compression reference');
    plot.lastElementChild.append(title);
  }
  const markers = new Map();
  for (const [traceIndex, trace] of series.entries()) {
    let path = '';
    let previous = false;
    const dots = [];
    trace.points.forEach((point, index) => {
      const value = point[key];
      if (value === null) {
        previous = false;
        return;
      }
      const px = x(point.peak), py = y(value);
      path += (previous ? 'L' : 'M') + px + ',' + py;
      previous = true;
      const dot = svg('circle', {cx: px, cy: py, r: 3, fill: trace.colour, class: 'sweep-point'});
      const description = point.peak + ' V peak: ' + value.toFixed(3) + ' ' + unit;
      dot.append(svg('title', {}, trace.label ? trace.label + ' · ' + description : description));
      dot.addEventListener('click', () => selectPoint(traceIndex, index));
      markers.set(traceIndex + ':' + index, dot);
      dots.push(dot);
    });
    plot.append(svg('path', {d: path, fill: 'none', stroke: trace.colour}), ...dots);
  }
  return {
    plot,
    highlight(traceIndex, index) {
      for (const [point, marker] of markers) marker.setAttribute('r', point === traceIndex + ':' + index ? '5' : '3');
    },
  };
}

export function showSweepResults(container, waveforms, { saveCsv, saveDeck }) {
  const points = measureSweep(waveforms);
  const summary = document.createElement('p');
  const baseline = points[0];
  summary.textContent = 'Reference: ' + baseline.peak + ' V peak at ' + waveforms[0].frequency + ' Hz.';
  if (baseline.gainDb === null) summary.append(' The reference has no measurable output fundamental.');
  const picker = document.createElement('select');
  picker.id = 'spice-sweep-point';
  for (const [index, point] of points.entries()) picker.add(new Option(point.peak + ' V peak', index));
  const label = document.createElement('label');
  label.htmlFor = picker.id;
  label.textContent = 'Inspect waveform';
  const waveform = document.createElement('div');
  waveform.id = 'spice-sweep-waveform';
  const csv = document.createElement('button');
  csv.type = 'button';
  csv.textContent = 'Save sweep CSV';
  csv.onclick = () => saveCsv(sweepCsv(points));
  const deck = document.createElement('button');
  deck.type = 'button';
  deck.textContent = 'Save selected .cir';
  deck.onclick = () => saveDeck(Number(picker.value));

  const series = [{points, colour: 'currentColor'}];
  const choose = (_, index) => selectPoint(index);
  const charts = [
    sweepChart(series, 'compressionDb', 'Gain compression', 'dB', choose, 1),
    sweepChart(series, 'thdPercent', 'THD (harmonics 2–5)', '%', choose),
  ];
  function selectPoint(index) {
    picker.value = String(index);
    for (const chart of charts) chart.highlight(0, index);
    waveform.replaceChildren();
    showTransientResult(waveform, waveforms[index], baseline.gainDb);
  }
  picker.onchange = () => selectPoint(Number(picker.value));
  container.append(summary, ...charts.map(({plot}) => plot), label, picker, csv, deck, waveform);
  selectPoint(0);
}
