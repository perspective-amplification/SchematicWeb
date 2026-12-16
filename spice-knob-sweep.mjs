// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 Oliver Gardiner

import { exportMappedSpice } from './mapped-spice.mjs';
import { measureSweep, sweepLevels } from './spice-sweep.mjs';

export const knobPositions = [.1, .5, .9];

export function knobCases(doc, setup, modelTexts) {
  const knobs = setup.knobSweep;
  if (!Array.isArray(knobs) || knobs.length !== 2 || knobs[0] === knobs[1] ||
      knobs.some((ref) => !Number.isFinite(setup.wipers?.[ref]))) {
    throw new Error('Choose two different potentiometers with valid wiper settings.');
  }
  const levels = sweepLevels({...setup.sweep, detail: false});
  if (levels.length > 16) throw new Error('Use at most 16 coarse amplitude points for a knob comparison.');
  return knobPositions.flatMap((first) => knobPositions.map((second) => {
    const variant = {...setup, wipers: {...setup.wipers, [knobs[0]]: first, [knobs[1]]: second}};
    const label = knobs[0] + ' ' + (first * 100) + '% · ' + knobs[1] + ' ' + (second * 100) + '%';
    return {
      label, knobs: [...knobs], first, second, levels, waveforms: [],
      dcDeck: exportMappedSpice(doc, variant, modelTexts, 'dc'),
      deck: (peak) => exportMappedSpice(doc, {...variant, transient: {...variant.transient, peak}}, modelTexts, 'tran'),
    };
  }));
}

// On a sine wave, roughly 6% of a cycle lies within 1% of either voltage extreme.
export function flattened(waveform) {
  const cycleLength = (waveform.output.length - 1) / 5;
  if (!Number.isInteger(cycleLength) || cycleLength < 20) return false;
  let votes = 0;
  for (let cycle = 0; cycle < 5; cycle++) {
    const samples = waveform.output.slice(cycle * cycleLength, (cycle + 1) * cycleLength);
    const high = Math.max(...samples), low = Math.min(...samples);
    const tolerance = (high - low) * .01;
    if (!(tolerance > 0)) continue;
    const bottom = samples.filter((voltage) => voltage <= low + tolerance).length;
    const top = samples.filter((voltage) => voltage >= high - tolerance).length;
    if (Math.max(top, bottom) >= cycleLength * .12) votes++;
  }
  return votes >= 3;
}

export function clippingBracket(waveforms) {
  const upper = waveforms.findIndex(flattened);
  return upper < 0 ? null : {
    lower: waveforms[upper - 1]?.peak ?? null,
    upper: waveforms[upper].peak,
  };
}

export function refineBracket(waveforms) {
  const bracket = clippingBracket(waveforms);
  if (bracket?.lower == null) return [];
  return [.25, .5, .75].map((fraction) =>
    Number((bracket.lower + (bracket.upper - bracket.lower) * fraction).toPrecision(12)));
}

export function knobSummary(waveforms) {
  const points = measureSweep(waveforms);
  const crossing = points.findIndex(({compressionDb}) => compressionDb !== null && compressionDb >= 1);
  return {
    points, bracket: clippingBracket(waveforms),
    compression: crossing > 0 ? [points[crossing - 1].peak, points[crossing].peak] : null,
  };
}
