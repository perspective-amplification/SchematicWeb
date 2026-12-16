// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 Oliver Gardiner

function csvCell(value) {
  if (value == null) return '';
  const text = String(value);
  // Treat user-entered text as text in spreadsheet applications.
  const safe = typeof value === 'string' && /^\s*[=+@-]/.test(text) ? "'" + text : text;
  return /[",\r\n]/.test(safe) ? '"' + safe.replaceAll('"', '""') + '"' : safe;
}

function csv(header, rows) {
  return [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

const knobsHeader = ['first_knob', 'first_position_percent', 'second_knob', 'second_position_percent'];
const positions = (group) => [group.knobs[0], group.first * 100, group.knobs[1], group.second * 100];

export function knobComparisonCsv(groups) {
  const header = [...knobsHeader, 'generator_peak_v', 'frequency_hz', 'refinement', 'supply_current_a', 'out_bias_v',
    'fundamental_gain_db', 'gain_compression_db', 'thd_percent_h2_h5', 'output_min_v', 'output_max_v',
    'flattening_lower_peak_v', 'flattening_upper_peak_v', 'compression_1db_lower_peak_v', 'compression_1db_upper_peak_v'];
  const rows = groups.flatMap((group) => {
    const outBias = group.dc.probes.find(({label}) => label === 'OUT')?.voltage;
    const bracket = group.bracket;
    return group.points.map((point, index) => [
      ...positions(group), point.peak, group.waveforms[index].frequency, !group.levels.includes(point.peak),
      group.dc.supplyCurrent, outBias, point.gainDb, point.compressionDb, point.thdPercent,
      point.minimum, point.maximum, bracket?.lower, bracket?.upper, group.compression?.[0], group.compression?.[1],
    ]);
  });
  return csv(header, rows);
}

export function knobWaveformCsv(group, index) {
  const {time, input, output, peak, frequency} = group.waveforms[index];
  const context = [...positions(group), peak, frequency];
  return csv(['time_s', 'in_v', 'out_v', ...knobsHeader, 'generator_peak_v', 'frequency_hz'],
    time.map((seconds, i) => [seconds, input[i], output[i], ...context]));
}
