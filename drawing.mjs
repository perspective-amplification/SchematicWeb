// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 Oliver Gardiner
import { junctions, transform } from './document.mjs';
import { defaultAppearance, linePath, pathData, primitivePath, sketchPath, symbolSeed } from './hand-drawn.mjs';

const namespace = 'http://www.w3.org/2000/svg';
const measure = document.createElement('canvas').getContext('2d');
const anchor = { left: 'start', middle: 'middle', right: 'end' };

export function svg(tag, attributes = {}, content) {
  const element = document.createElementNS(namespace, tag);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  if (content !== undefined) element.textContent = content;
  return element;
}

function textLine(x, y, content, alignment, size, font) {
  return svg('text', { x, y, 'text-anchor': anchor[alignment], 'font-size': size,
    'font-family': font, 'xml:space': 'preserve', fill: 'black', stroke: 'none' }, content);
}

function outline(primitive, appearance, seed) {
  const [start, end] = primitive.points ?? [];
  const fill = primitive.filled ? primitive.fillColor ?? 'white' : 'none';
  if (appearance.style === 'hand-drawn' && appearance.looseness) {
    const path = primitivePath(primitive);
    const attributes = { 'fill-rule': primitive.fillRule ?? (primitive.kind === 'Path' ? 'nonzero' : 'evenodd') };
    const group = svg('g');
    group.append(svg('path', { ...attributes, fill: ['Line', 'Polyline'].includes(primitive.kind) ? 'none' : fill,
      d: pathData(sketchPath(path, seed, appearance.looseness)) }));
    if (appearance.strokes === 2) group.append(svg('path', {
      fill: 'none', d: pathData(sketchPath(path, seed ^ 0x9e3779b9, appearance.looseness)),
    }));
    return group;
  }
  switch (primitive.kind) {
    case 'Line':
      return svg('line', { x1: start[0], y1: start[1], x2: end[0], y2: end[1] });
    case 'Polyline':
      return svg('polyline', { points: primitive.points.join(' ') });
    case 'Polygon':
      return svg('polygon', { points: primitive.points.join(' '), fill, 'fill-rule': 'evenodd' });
    case 'Circle':
      return svg('circle', { cx: start[0], cy: start[1], r: primitive.radius, fill });
    case 'Path':
      return svg('path', { d: primitive.segments.map((segment) => segment.join(' ')).join(' '),
        fill, 'fill-rule': primitive.fillRule ?? 'nonzero' });
  }
}

export function symbolThumbnail(symbol) {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const primitive of symbol.primitives) {
    for (const [, ...points] of primitivePath(primitive)) {
      for (let i = 0; i < points.length; i += 2) {
        left = Math.min(left, points[i]);
        right = Math.max(right, points[i]);
        top = Math.min(top, points[i + 1]);
        bottom = Math.max(bottom, points[i + 1]);
      }
    }
  }
  const padding = Math.max(right - left, bottom - top, 10) * 0.1;
  const preview = svg('svg', {
    viewBox: `${left - padding} ${top - padding} ${right - left + 2 * padding} ${bottom - top + 2 * padding}`,
    'aria-hidden': 'true', fill: 'none', stroke: 'black', 'stroke-width': 1,
  });
  for (const primitive of symbol.primitives) {
    const shape = outline(primitive, defaultAppearance, 0);
    shape.setAttribute('vector-effect', 'non-scaling-stroke');
    preview.append(shape);
  }
  return preview;
}

function extents(part, shape) {
  const { x, y, width, height } = shape.getBBox();
  // Because placement is mirrored and rotated by right angles, opposite
  // corners still bound the transformed artwork.
  const [first, last] = [[x, y], [x + width, y + height]].map((point) => transform(part, point));
  return {
    left: Math.min(first[0], last[0]),
    right: Math.max(first[0], last[0]),
    bottom: Math.max(first[1], last[1]),
  };
}

function metrics(size, font) {
  measure.font = `${size}px ${font}`;
  const sample = measure.measureText('Mg');
  const ascent = sample.fontBoundingBoxAscent ?? size * 1.125;
  const height = Math.ceil(ascent + (sample.fontBoundingBoxDescent ?? size * 0.25));
  return { ascent, height };
}

function drawComponent(parent, part, symbol, appearance) {
  const group = svg('g', { 'data-component': part.id });
  const shape = svg('g', { 'data-glyph': '', transform: `translate(${part.x} ${part.y}) rotate(${part.rotation}) scale(${part.mirrored ? -1 : 1} 1)` });
  let seed = symbolSeed(symbol.id, part.id, appearance.variation);
  shape.append(...symbol.primitives.map((primitive) => outline(primitive, appearance, ++seed)));
  group.append(shape);
  parent.append(group);

  const { left, right, bottom } = extents(part, shape);
  const alignment = part.propertyBlockJustification ?? symbol.defaultPropertyJustification ?? 'left';
  const automaticX = { left: left - 0.5, middle: (left + right) / 2, right: right + 0.5 }[alignment];
  const x = part.propertyBlockOffset ? part.x + part.propertyBlockOffset.x : automaticX;
  const y = part.propertyBlockOffset ? part.y + part.propertyBlockOffset.y : bottom + 4.5;
  const block = svg('g', { 'data-property-block': '', 'data-x': x, 'data-y': y });
  const { family, labels } = appearance[appearance.style];
  const font = `${family}, sans-serif`;
  const { ascent, height } = metrics(labels, font);
  let row = 0;
  for (const item of part.properties) {
    if (!item.visible || !item.value) continue;
    if (item.id === 'value' && symbol.centeredValue) {
      const size = part.valueFontSize || labels;
      const label = textLine(part.x, part.y, item.value, 'middle', size, font);
      group.append(label);
      const bounds = label.getBBox();
      label.setAttribute('y', 2 * part.y - bounds.y - bounds.height / 2);
      continue;
    }
    const content = item.name ? `${item.name}: ${item.value}` : item.value;
    block.append(textLine(x, y + ascent + row * height, content, alignment, labels, font));
    row++;
  }
  if (row) group.append(block);
}

function wrap(text, width, size, font) {
  measure.font = `${size}px ${font}`;
  const lines = [];
  for (const paragraph of text.split(/\r\n|[\r\n\u2028\u2029]/)) {
    let line = '';
    for (const token of paragraph.match(/[^\S\u00a0]+|[\S\u00a0]+/gu) ?? []) {
      if (line && measure.measureText(line + token).width > width) {
        lines.push(line.trimEnd());
        line = '';
      }
      if (!line && !token.trim() && lines.length) continue;
      for (const character of token) {
        if (line && measure.measureText(line + character).width > width) {
          lines.push(line);
          line = '';
        }
        line += character;
      }
    }
    lines.push(line);
  }
  return lines;
}

function noteColor(color) {
  // Qt stores eight-digit note colours as #AARRGGBB. SVG uses #RRGGBBAA.
  return color.length === 9 ? `#${color.slice(3)}${color.slice(1, 3)}` : color;
}

function drawNote(note, appearance) {
  const { family, notes } = appearance[appearance.style];
  const font = `${family}, sans-serif`;
  const { ascent, height } = metrics(notes, font);
  const lines = wrap(note.text, Math.max(1, note.width - 8), notes, font);
  const group = svg('g', { 'data-note': note.id });
  group.append(svg('rect', { x: note.x, y: note.y, width: note.width, height: lines.length * height + 8,
    fill: noteColor(note.fillColor), stroke: noteColor(note.outlineColor),
  }));
  const alignment = note.justification ?? 'left';
  const offset = { left: 4, middle: note.width / 2, right: note.width - 4 }[alignment];
  lines.forEach((line, row) => group.append(textLine(note.x + offset, note.y + 4 + ascent + row * height,
    line, alignment, notes, font)));
  return group;
}

export function drawing(doc, target, appearance = defaultAppearance) {
  const group = svg('g', { fill: 'none', stroke: 'black', 'stroke-width': 1,
    'stroke-linecap': 'square', 'stroke-linejoin': 'bevel' });
  target.append(group);
  try {
    for (const wire of doc.wires) {
      if (appearance.style === 'hand-drawn' && appearance.looseness) {
        const path = linePath(wire.points);
        const strokes = sketchPath(path, wire.id, appearance.looseness);
        if (appearance.strokes === 2) strokes.push(...sketchPath(path, wire.id ^ 0x9e3779b9, appearance.looseness));
        group.append(svg('path', { d: pathData(strokes) }));
      } else group.append(svg('polyline', { points: wire.points.join(' ') }));
    }
    for (const [cx, cy] of junctions(doc)) group.append(svg('circle', { cx, cy, r: 2.5, fill: 'black', stroke: 'none' }));
    const symbols = new Map(doc.symbols.map((symbol) => [symbol.id, symbol]));
    for (const part of doc.components) drawComponent(group, part, symbols.get(part.kind), appearance);
    for (const note of doc.notes) group.append(drawNote(note, appearance));
    return group;
  } catch (error) {
    group.remove();
    throw error;
  }
}

export function exportSvg(doc, viewport, appearance) {
  const group = drawing(doc, viewport, appearance);
  try {
    const { x, y, width, height } = group.getBBox();
    const margin = 10.5; // Include the half-unit stroke outside the geometry bounds.
    const result = svg('svg', { viewBox: `${x - margin} ${y - margin} ${width + 2 * margin} ${height + 2 * margin}`,
      width: width + 2 * margin, height: height + 2 * margin });
    for (const item of group.querySelectorAll('[data-component], [data-glyph], [data-note], [data-property-block]')) {
      for (const key of Object.keys(item.dataset)) delete item.dataset[key];
    }
    result.append(group);
    return new XMLSerializer().serializeToString(result) + '\n';
  } finally {
    group.remove();
  }
}
