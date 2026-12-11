// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 Oliver Gardiner
import { junctions, transform } from './document.mjs';

const namespace = 'http://www.w3.org/2000/svg';
const font = 'Segoe UI, sans-serif';
const measure = document.createElement('canvas').getContext('2d');
const anchor = { left: 'start', middle: 'middle', right: 'end' };

export function svg(tag, attributes = {}, content) {
  const element = document.createElementNS(namespace, tag);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  if (content !== undefined) element.textContent = content;
  return element;
}

function textLine(x, y, content, alignment, size) {
  return svg('text', { x, y, 'text-anchor': anchor[alignment], 'font-size': size,
    'font-family': font, 'xml:space': 'preserve', fill: 'black', stroke: 'none' }, content);
}

function outline(primitive) {
  const [start, end] = primitive.points ?? [];
  const fill = primitive.filled ? primitive.fillColor ?? 'white' : 'none';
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

function drawComponent(parent, part, symbol) {
  const group = svg('g', { 'data-component': part.id });
  const shape = svg('g', { transform: `translate(${part.x} ${part.y}) rotate(${part.rotation}) scale(${part.mirrored ? -1 : 1} 1)` });
  shape.append(...symbol.primitives.map(outline));
  group.append(shape);
  parent.append(group);

  const { left, right, bottom } = extents(part, shape);
  const alignment = part.propertyBlockJustification ?? symbol.defaultPropertyJustification ?? 'left';
  const automaticX = { left: left - 0.5, middle: (left + right) / 2, right: right + 0.5 }[alignment];
  const x = part.propertyBlockOffset ? part.x + part.propertyBlockOffset.x : automaticX;
  let y = part.propertyBlockOffset ? part.y + part.propertyBlockOffset.y : bottom + 4.5;
  for (const item of part.properties) {
    if (!item.visible || !item.value) continue;
    if (item.id === 'value' && symbol.centeredValue) {
      const size = part.valueFontSize || 8;
      const label = textLine(part.x, part.y, item.value, 'middle', size);
      group.append(label);
      const bounds = label.getBBox();
      label.setAttribute('y', 2 * part.y - bounds.y - bounds.height / 2);
      continue;
    }
    const content = item.name ? `${item.name}: ${item.value}` : item.value;
    group.append(textLine(x, y + 9, content, alignment, 8));
    y += 11;
  }
}

function wrap(text, width) {
  measure.font = `10px ${font}`;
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

function drawNote(note) {
  const lines = wrap(note.text, Math.max(1, note.width - 8));
  const group = svg('g');
  if (note.fillColor !== 'none' || note.outlineColor !== 'none') {
    group.append(svg('rect', { x: note.x, y: note.y, width: note.width, height: lines.length * 13 + 8,
      fill: noteColor(note.fillColor), stroke: noteColor(note.outlineColor) }));
  }
  const alignment = note.justification ?? 'left';
  const offset = { left: 4, middle: note.width / 2, right: note.width - 4 }[alignment];
  lines.forEach((line, row) => group.append(textLine(note.x + offset, note.y + 15 + row * 13, line, alignment, 10)));
  return group;
}

export function drawing(doc, target) {
  const group = svg('g', { fill: 'none', stroke: 'black', 'stroke-width': 1,
    'stroke-linecap': 'square', 'stroke-linejoin': 'bevel' });
  target.append(group);
  try {
    for (const wire of doc.wires) group.append(svg('polyline', { points: wire.points.join(' ') }));
    for (const [cx, cy] of junctions(doc)) group.append(svg('circle', { cx, cy, r: 2.5, fill: 'black', stroke: 'none' }));
    const symbols = new Map(doc.symbols.map((symbol) => [symbol.id, symbol]));
    for (const part of doc.components) drawComponent(group, part, symbols.get(part.kind));
    for (const note of doc.notes) group.append(drawNote(note));
    return group;
  } catch (error) {
    group.remove();
    throw error;
  }
}

export function exportSvg(doc, viewport) {
  const group = drawing(doc, viewport);
  try {
    const { x, y, width, height } = group.getBBox();
    const margin = 10.5; // Include the half-unit stroke outside the geometry bounds.
    const result = svg('svg', { viewBox: `${x - margin} ${y - margin} ${width + 2 * margin} ${height + 2 * margin}`,
      width: width + 2 * margin, height: height + 2 * margin });
    for (const part of group.querySelectorAll('[data-component]')) part.removeAttribute('data-component');
    result.append(group);
    return new XMLSerializer().serializeToString(result) + '\n';
  } finally {
    group.remove();
  }
}
