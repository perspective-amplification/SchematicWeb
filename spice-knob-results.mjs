// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 Oliver Gardiner

import { knobComparisonCsv, knobWaveformCsv } from './spice-knob-csv.mjs';
import { knobSummary } from './spice-knob-sweep.mjs';
import { sweepChart } from './spice-sweep-results.mjs';
import { showTransientResult } from './spice-waveform.mjs';

const colours = ['#1977b9', '#ba4a24', '#55942f', '#ac509f', '#327f86',
  '#9276db', '#bf7915', '#94775f', '#667786'];

function bracketLabel(bracket) {
  if (!bracket) return 'None in sweep';
  return bracket.lower === null ? '≤ ' + bracket.upper : bracket.lower + '–' + bracket.upper;
}

export function showKnobResults(container, groups, { metadata, saveCsv, saveResults, view, shareLink }) {
  const cases = groups.map((group, index) => ({
    ...group, ...knobSummary(group.waveforms), colour: colours[index],
  }));
  const run = document.createElement('p');
  run.textContent = metadata.drawing + ' · ' + metadata.engine + ' · ' + metadata.sine.frequency + ' Hz';
  const summary = document.createElement('p');
  summary.textContent = 'Each curve uses its own low-level gain reference. Flattening flags a waveform that spends at least 12% of a cycle near either output extreme.';
  const table = document.createElement('table');
  table.createCaption().textContent = 'Knob comparison';
  const header = table.createTHead().insertRow();
  const lastPeak = cases[0].points.at(-1).peak;
  const hasOutputProbe = cases.every(({dc}) => dc.probes.some(({label}) => label === 'OUT'));
  const headings = ['Settings', 'DC supply (mA)'];
  if (hasOutputProbe) headings.push('OUT bias (V)');
  headings.push('Reference gain (dB)', 'THD at ' + lastPeak + ' V peak (%)', 'Flattening (V peak)', '1 dB crossing (V peak)');
  for (const title of headings) {
    const cell = document.createElement('th');
    cell.scope = 'col';
    cell.textContent = title;
    header.append(cell);
  }

  const body = table.createTBody();
  const visible = new Set(view?.visible ?? [4]);
  let caseIndex = view?.caseIndex ?? 4, pointIndex = view?.pointIndex ?? 0, charts = [], displayed = [];
  const picks = document.createElement('div');
  const chooseCase = document.createElement('select');
  chooseCase.id = 'spice-knob-case';
  const choosePoint = document.createElement('select');
  choosePoint.id = 'spice-knob-point';
  for (const [id, text, control] of [
    [chooseCase.id, 'Knob setting', chooseCase],
    [choosePoint.id, 'Inspect waveform', choosePoint],
  ]) {
    const label = document.createElement('label');
    label.htmlFor = id;
    label.textContent = text;
    picks.append(label, control);
  }
  const plots = document.createElement('div');
  const waveform = document.createElement('div');
  waveform.id = 'spice-knob-waveform';
  const comparison = document.createElement('button');
  comparison.type = 'button';
  comparison.id = 'save-knob-comparison';
  comparison.textContent = 'Save comparison CSV';
  comparison.onclick = () => saveCsv(knobComparisonCsv(cases), 'knob-comparison');
  const save = document.createElement('button');
  save.type = 'button';
  save.id = 'save-knob-results';
  save.textContent = 'Save sweep results';
  const selection = () => ({visible: [...visible].sort((a, b) => a - b), caseIndex, pointIndex});
  save.onclick = () => saveResults(selection());
  const share = document.createElement('button');
  share.type = 'button';
  share.id = 'copy-knob-view-link';
  share.textContent = 'Copy link to this view';
  const sharedUrl = document.createElement('input');
  sharedUrl.type = 'url';
  sharedUrl.readOnly = true;
  sharedUrl.hidden = true;
  sharedUrl.setAttribute('aria-label', 'Link to this view');
  const shareStatus = document.createElement('span');
  shareStatus.setAttribute('role', 'status');
  share.onclick = async () => {
    sharedUrl.value = shareLink(selection());
    sharedUrl.hidden = false;
    try {
      await navigator.clipboard.writeText(sharedUrl.value);
      shareStatus.textContent = 'Link copied.';
    } catch {
      sharedUrl.select();
      shareStatus.textContent = 'Link selected for copying.';
    }
  };
  const waveformDownload = document.createElement('button');
  waveformDownload.type = 'button';
  waveformDownload.id = 'save-knob-waveform';
  waveformDownload.textContent = 'Save selected waveform CSV';
  waveformDownload.onclick = () => {
    const group = cases[caseIndex];
    const point = group.points[pointIndex];
    const suffix = [group.first * 100 + 'pct', group.second * 100 + 'pct', point.peak + 'V'].join('-');
    saveCsv(knobWaveformCsv(group, pointIndex), 'knob-waveform-' + suffix);
  };

  cases.forEach((group, index) => {
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = visible.has(index);
    checkbox.onchange = () => {
      if (checkbox.checked) visible.add(index);
      else visible.delete(index);
      updatePlots();
    };
    const label = document.createElement('label');
    label.append(checkbox, ' ', group.label);
    label.style.borderInlineStart = '3px solid ' + group.colour;
    label.style.paddingInlineStart = '4px';
    const row = body.insertRow();
    row.insertCell().append(label);
    const gain = group.points[0].gainDb;
    row.insertCell().textContent = (group.dc.supplyCurrent * 1000).toFixed(3);
    if (hasOutputProbe) row.insertCell().textContent = group.dc.probes.find(({label}) => label === 'OUT').voltage.toFixed(3);
    row.insertCell().textContent = gain === null ? '—' : gain.toFixed(2);
    const thd = group.points.at(-1).thdPercent;
    row.insertCell().textContent = thd === null ? '—' : thd.toFixed(2);
    row.insertCell().textContent = bracketLabel(group.bracket);
    row.insertCell().textContent = group.compression?.join('–') ?? 'None in sweep';
    chooseCase.add(new Option(group.label, index));
  });

  function highlight() {
    for (const chart of charts) chart.highlight(displayed.indexOf(caseIndex), pointIndex);
  }

  function inspect(index, point) {
    const group = cases[index];
    if (index !== caseIndex || !choosePoint.options.length) {
      choosePoint.replaceChildren();
      for (const [i, trace] of group.waveforms.entries()) choosePoint.add(new Option(trace.peak + ' V peak', i));
    }
    caseIndex = index;
    pointIndex = point;
    chooseCase.value = String(index);
    choosePoint.value = String(point);
    waveform.replaceChildren();
    showTransientResult(waveform, group.waveforms[point], group.points[0].gainDb);
    highlight();
  }

  function updatePlots() {
    displayed = [...visible].sort((a, b) => a - b);
    plots.replaceChildren();
    if (!displayed.length) {
      charts = [];
      plots.textContent = 'Select a knob setting in the table to plot it.';
      return;
    }
    const series = displayed.map((index) => cases[index]);
    const choose = (trace, point) => inspect(displayed[trace], point);
    charts = [
      sweepChart(series, 'compressionDb', 'Gain compression', 'dB', choose, 1),
      sweepChart(series, 'thdPercent', 'THD (harmonics 2–5)', '%', choose),
    ];
    plots.append(...charts.map(({plot}) => plot));
    highlight();
  }

  chooseCase.onchange = () => inspect(Number(chooseCase.value), 0);
  choosePoint.onchange = () => inspect(caseIndex, Number(choosePoint.value));
  const tableArea = document.createElement('div');
  tableArea.className = 'knob-table';
  tableArea.append(table);
  container.replaceChildren(run, summary, save, comparison, tableArea, plots, picks, waveformDownload, waveform);
  if (shareLink) comparison.after(share, sharedUrl, shareStatus);
  updatePlots();
  inspect(caseIndex, pointIndex);
}
