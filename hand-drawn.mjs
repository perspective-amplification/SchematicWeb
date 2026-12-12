// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 Oliver Gardiner

export const defaultAppearance = {
  style: 'standard', variation: 'individual', strokes: 1, looseness: 1,
  standard: { family: 'Segoe UI', labels: 8, notes: 10 },
  'hand-drawn': { family: 'Segoe UI', labels: 8, notes: 10 },
};

export function symbolSeed(symbol, id, variation) {
  if (variation !== 'consistent') return Math.imul(id, 2654435761) >>> 0;
  let seed = 2166136261;
  for (const byte of new TextEncoder().encode(symbol)) seed = Math.imul(seed ^ byte, 16777619);
  return seed >>> 0;
}

export const pathData = (segments) => segments.map((segment) => segment.join(' ')).join(' ');
export const linePath = (points) => points.map((point, i) => [i === 0 ? 'M' : 'L', ...point]);

export function primitivePath(primitive) {
  if (primitive.kind === 'Path') return primitive.segments;
  if (primitive.kind === 'Circle') {
    const [[x, y]] = primitive.points;
    const r = primitive.radius, c = r * 0.5522847498;
    return [['M', x + r, y], ['C', x + r, y + c, x + c, y + r, x, y + r],
      ['C', x - c, y + r, x - r, y + c, x - r, y],
      ['C', x - r, y - c, x - c, y - r, x, y - r],
      ['C', x + c, y - r, x + r, y - c, x + r, y], ['Z']];
  }
  const path = linePath(primitive.points);
  if (primitive.kind === 'Polygon') path.push(['Z']);
  return path;
}

export function sketchPath(segments, seed, looseness) {
  if (!looseness) return segments;
  const result = [];
  let current, start;
  const variation = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed & 0xffff) / 65535 * 2 - 1;
  };
  const pi = Math.PI;
  function line(end) {
    const delta = [end[0] - current[0], end[1] - current[1]];
    const length = Math.hypot(...delta);
    if (!length) return;
    const normal = [-delta[1] / length, delta[0] / length];
    const amplitude = Math.min(0.65, length * 0.035) * looseness;
    const phase = variation() * pi;
    const count = Math.max(1, Math.min(256, Math.ceil(length / 16)));
    const offset = (t) => amplitude * Math.sin(pi * t) * Math.sin(2 * pi * t + phase);
    const derivative = (t) => amplitude * pi * (Math.cos(pi * t) * Math.sin(2 * pi * t + phase) +
      2 * Math.sin(pi * t) * Math.cos(2 * pi * t + phase));
    const at = (t) => current.map((value, i) => value + delta[i] * t + normal[i] * offset(t));
    for (let i = 0; i < count; i++) {
      const a = i / count, b = (i + 1) / count, step = (b - a) / 3;
      const from = i === 0 ? current : at(a);
      const to = i + 1 === count ? end : at(b);
      result.push(['C', ...from.map((value, j) => value + (delta[j] + normal[j] * derivative(a)) * step),
        ...to.map((value, j) => value - (delta[j] + normal[j] * derivative(b)) * step), ...to]);
    }
    current = end;
  }
  for (const [command, ...coords] of segments) {
    if (command === 'M') {
      current = start = coords;
      result.push(['M', ...coords]);
    } else if (command === 'L') {
      line(coords);
    } else if (command === 'Z') {
      line(start);
      result.push(['Z']);
    } else {
      const dx = variation() * 0.45 * looseness, dy = variation() * 0.45 * looseness;
      current = coords.slice(4);
      result.push(['C', coords[0] + dx, coords[1] + dy, coords[2] + dx, coords[3] + dy, ...current]);
    }
  }
  return result;
}
