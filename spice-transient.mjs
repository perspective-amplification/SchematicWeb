// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 Oliver Gardiner

const cycles = 5;
const samplesPerCycle = 256;

export function analyseTransient(times, input, output, frequency, peak) {
  if (times.length < 2 || input.length !== times.length || output.length !== times.length ||
      !Number.isFinite(frequency) || frequency <= 0 || !Number.isFinite(peak) || peak <= 0 ||
      !times.every((time, i) => Number.isFinite(time) && (!i || time > times[i - 1])) ||
      !input.every(Number.isFinite) || !output.every(Number.isFinite)) {
    throw new Error('ngspice returned invalid transient data.');
  }
  const end = times.at(-1);
  const duration = cycles / frequency;
  const start = end - duration;
  if (times[0] > start) throw new Error('ngspice did not return five complete sine periods.');

  const count = cycles * samplesPerCycle;
  const samples = { time: [], input: [], output: [] };
  let upper = 1;
  for (let i = 0; i <= count; i++) {
    const time = i === count ? end : start + duration * i / count;
    while (times[upper] < time) upper++;
    const fraction = (time - times[upper - 1]) / (times[upper] - times[upper - 1]);
    samples.time.push(time);
    for (const [series, raw] of [['input', input], ['output', output]]) {
      samples[series].push(raw[upper - 1] + fraction * (raw[upper] - raw[upper - 1]));
    }
  }

  function harmonic(wave, order) {
    let sine = 0, cosine = 0;
    for (let i = 0; i < count; i++) {
      const angle = 2 * Math.PI * order * i / samplesPerCycle;
      sine += wave[i] * Math.sin(angle);
      cosine += wave[i] * Math.cos(angle);
    }
    return 2 * Math.hypot(sine, cosine) / count;
  }
  const outputFundamental = harmonic(samples.output, 1);
  const inputFundamental = harmonic(samples.input, 1);
  const harmonicPower = [2, 3, 4, 5].reduce((power, order) => power + harmonic(samples.output, order) ** 2, 0);
  return {
    ...samples, peak, frequency, outputFundamental, inputFundamental,
    minimum: Math.min(...samples.output), maximum: Math.max(...samples.output),
    gainDb: outputFundamental > 0 ? 20 * Math.log10(outputFundamental / peak) : null,
    thd: outputFundamental > 0 ? Math.sqrt(harmonicPower) / outputFundamental : null,
  };
}

export function transientReferenceKey(netlist) {
  return netlist.replace(/^(Vinput stimulus 0 DC \S+ SIN\(\S+) \S+ /m, '$1 <peak> ')
    .replace(/^(\* sine \S+) \S+$/m, '$1');
}
