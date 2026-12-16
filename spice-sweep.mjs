// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 Oliver Gardiner

export const sweepDefaults = {
  start: 0.01, stop: 3, step: 0.25, detail: true,
  detailStart: 2.3, detailStop: 2.7, detailStep: 0.025,
};

const maxPoints = 60;

export function sweepLevels(settings) {
  const {start, stop, step, detail, detailStart, detailStop, detailStep} = settings;
  function range(first, last, increment, label) {
    if (![first, last, increment].every(Number.isFinite) || first <= 0 || first >= last || increment <= 0) {
      throw new Error('Enter ascending positive amplitudes and a positive step for the ' + label + '.');
    }
    const count = Math.max(1, Math.ceil((last - first) / increment - 1e-10));
    if (count >= maxPoints) throw new Error('Use at most ' + maxPoints + ' amplitude points.');
    return Array.from({length: count + 1}, (_, i) =>
      i === count ? last : Number((first + i * increment).toPrecision(13)));
  }

  const levels = range(start, stop, step, 'sweep');
  if (detail) {
    if (detailStart < start || detailStop > stop) throw new Error('Keep the fine range inside the sweep.');
    levels.push(...range(detailStart, detailStop, detailStep, 'fine range'));
  }
  const unique = [...new Set(levels)].sort((a, b) => a - b);
  if (unique.length > maxPoints) throw new Error('Use at most ' + maxPoints + ' amplitude points.');
  return unique;
}

export function measureSweep(waveforms) {
  const reference = waveforms[0]?.gainDb;
  return waveforms.map(({peak, gainDb, thd, minimum, maximum}) => ({
    peak, gainDb, minimum, maximum,
    compressionDb: Number.isFinite(reference) && Number.isFinite(gainDb) ? reference - gainDb : null,
    thdPercent: Number.isFinite(thd) ? thd * 100 : null,
  }));
}

export function sweepCsv(points) {
  const fields = [
    ['peak', 'generator_peak_v'], ['gainDb', 'fundamental_gain_db'],
    ['compressionDb', 'gain_compression_db'], ['thdPercent', 'thd_percent_h2_h5'],
    ['minimum', 'output_min_v'], ['maximum', 'output_max_v'],
  ];
  return [
    fields.map(([, name]) => name).join(','),
    ...points.map((point) => fields.map(([key]) => point[key] ?? '').join(',')),
    '',
  ].join('\n');
}
