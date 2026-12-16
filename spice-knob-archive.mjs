// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 Oliver Gardiner

import { knobPositions } from './spice-knob-sweep.mjs';

export const knobResultsMaxBytes = 24 * 1024 * 1024;

const format = 'schematicweb-knob-results';
const sampleCount = 1281;
const validText = (value) => typeof value === 'string' && value.length > 0 && value.length <= 255;
const positive = (value) => Number.isFinite(value) && value > 0;
const ordered = (values) => values.every((value, i) => Number.isFinite(value) && (!i || value > values[i - 1]));
const finiteSeries = (values) => Array.isArray(values) && values.length === sampleCount && values.every(Number.isFinite);

export function saveKnobResults(metadata, groups, view) {
  const saved = groups.map(({first, second, levels, dc, waveforms}) => ({
    first, second, levels, dc: { supplyCurrent: dc.supplyCurrent, probes: dc.probes }, waveforms,
  }));
  return JSON.stringify({format, version: 1, metadata, groups: saved, view}) + '\n';
}

export function readKnobResults(text) {
  const archive = JSON.parse(text.replace(/^\uFEFF/, ''));
  if (archive?.format !== format || archive.version !== 1) {
    throw new Error('Expected a version 1 SchematicWeb knob results file.');
  }
  const {metadata, groups, view} = archive;
  const sine = metadata?.sine;
  if (!validText(metadata?.drawing) || !validText(metadata?.engine) || !validText(metadata?.createdAt) ||
      !Array.isArray(metadata.knobs) || metadata.knobs.length !== 2 || !metadata.knobs.every(validText) ||
      metadata.knobs[0] === metadata.knobs[1] ||
      !Array.isArray(metadata.models) || metadata.models.length > 255 || !metadata.models.every(validText) ||
      !positive(sine?.frequency) || !positive(sine?.duration) || !positive(sine?.step) || !Number.isFinite(sine?.offset)) {
    throw new Error('Invalid run metadata in the knob results file.');
  }
  if (!Array.isArray(groups) || groups.length !== 9) {
    throw new Error('The results file must contain all nine knob settings.');
  }
  const [firstKnob, secondKnob] = metadata.knobs;
  const restored = groups.map((group, index) => {
    const first = knobPositions[Math.floor(index / 3)], second = knobPositions[index % 3];
    if (group?.first !== first || group.second !== second ||
        !Array.isArray(group.levels) || group.levels.length < 2 || group.levels.length > 16 ||
        !ordered(group.levels) || !positive(group.levels[0]) ||
        !Array.isArray(group.waveforms) || group.waveforms.length < group.levels.length ||
        group.waveforms.length > group.levels.length + 3 ||
        !Number.isFinite(group.dc?.supplyCurrent) || !Array.isArray(group.dc?.probes) ||
        !group.dc.probes.every((probe) => validText(probe?.label) && Number.isFinite(probe.voltage))) {
      throw new Error('Invalid data for knob setting ' + (index + 1) + '.');
    }
    for (const wave of group.waveforms) {
      if (!positive(wave?.peak) || wave.frequency !== sine.frequency ||
          !finiteSeries(wave.time) || !ordered(wave.time) || !finiteSeries(wave.input) || !finiteSeries(wave.output) ||
          ![wave.minimum, wave.maximum, wave.inputFundamental, wave.outputFundamental].every(Number.isFinite) ||
          wave.minimum > wave.maximum || !(wave.gainDb === null || Number.isFinite(wave.gainDb)) ||
          !(wave.thd === null || Number.isFinite(wave.thd))) {
        throw new Error('Invalid waveform data for knob setting ' + (index + 1) + '.');
      }
    }
    const peaks = group.waveforms.map(({peak}) => peak);
    if (!ordered(peaks) || peaks[0] !== group.levels[0] || peaks.at(-1) !== group.levels.at(-1) ||
        group.levels.some((peak) => !peaks.includes(peak))) {
      throw new Error('Missing or unordered sweep points for knob setting ' + (index + 1) + '.');
    }
    const label = firstKnob + ' ' + first * 100 + '% · ' + secondKnob + ' ' + second * 100 + '%';
    return {...group, knobs: metadata.knobs, label};
  });
  const caseIndex = view?.caseIndex, pointIndex = view?.pointIndex;
  const validIndex = (value) => Number.isInteger(value) && value >= 0 && value < groups.length;
  if (!validIndex(caseIndex) || !Number.isInteger(pointIndex) || pointIndex < 0 ||
      pointIndex >= groups[caseIndex].waveforms.length || !Array.isArray(view.visible) ||
      !view.visible.every(validIndex) || new Set(view.visible).size !== view.visible.length) {
    throw new Error('Invalid plot selection in the knob results file.');
  }
  return {metadata, groups: restored, view};
}
