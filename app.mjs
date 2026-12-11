// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 Oliver Gardiner
import { axis, property, readDocument } from './document.mjs';
import { addConnection, blankDocument, changeGrid, connectionAt, deleteSelection, editComponent, extendRoute,
  moveComponent, moveWireSegment, placeComponent, snapPoint, terminalSites, wireHit } from './editing.mjs';
import { drawing, exportSvg, svg } from './drawing.mjs';
import { loadBundledSymbols } from './symbol-library.mjs';

const byId = (id) => document.getElementById(id);
const viewport = byId('viewport');
const artwork = byId('artwork');
const overlays = byId('overlays');
const storageKey = 'schematicweb.recovery.v1';
const undo = [];
const redo = [];
let doc;
let sourceName;
let selected;
let selectedWire;
let gesture;
let camera;
let tool = 'select';
let wireDraft;
let cursor;
let storedDraft = null;
let storageKnown = false;
let opening = false;
let bundledSymbols;
let palette;

function report(message, error = false) {
  byId('status').textContent = message;
  byId('status').toggleAttribute('data-error', error);
}

function draftStatus(message, error = false) {
  byId('draft').textContent = message;
  byId('draft').toggleAttribute('data-error', error);
}

function withDraftLock(callback) {
  if (!navigator.locks) throw new Error('Browser recovery requires Web Locks.');
  return navigator.locks.request(storageKey, callback);
}

function conflictingDraft() {
  draftStatus('The recovery draft changed in another tab. Download this drawing, then reload to review the draft.', true);
}

async function persistDraft() {
  const record = JSON.stringify({ doc, sourceName, timestamp: new Date().toISOString() });
  try {
    await withDraftLock(() => {
      if (!storageKnown || localStorage.getItem(storageKey) !== storedDraft) {
        conflictingDraft();
        return;
      }
      localStorage.setItem(storageKey, record);
      storedDraft = record;
      draftStatus('Recovery draft saved in this browser.');
    });
  } catch {
    draftStatus('Could not save recovery. Download the project to keep these edits.', true);
  }
}

window.addEventListener('storage', (event) => {
  if (event.storageArea === localStorage && (event.key === storageKey || event.key === null) &&
      event.newValue !== storedDraft) conflictingDraft();
});

function refresh() {
  for (const id of ['save', 'export', 'fit', 'wire-tool', 'spacing']) byId(id).disabled = !doc;
  byId('undo').disabled = !undo.length;
  byId('redo').disabled = !redo.length;
  byId('empty').hidden = Boolean(doc);
  byId('spacing').value = doc?.grid.spacing ?? '';
  byId('place').disabled = !palette;
  byId('place').draggable = Boolean(palette);
  byId('select-tool').setAttribute('aria-pressed', tool === 'select');
  byId('wire-tool').setAttribute('aria-pressed', tool === 'wire');
  byId('place').setAttribute('aria-pressed', tool === 'place');
  viewport.dataset.tool = tool;
  const part = doc?.components.find((item) => item.id === selected);
  const wire = doc?.wires.find((item) => item.id === selectedWire);
  byId('inspector').hidden = !part;
  byId('object-actions').hidden = !part && !wire;
  byId('rotate').hidden = !part;
  byId('mirror').hidden = !part;
  byId('selection').textContent = part ? property(part, 'reference').value || part.kind :
    wire ? 'Wire selected' : 'Select a component to edit its value.';
  byId('value').value = part ? property(part, 'value').value : '';
  byId('tool-help').textContent = {
    select: 'Drag a component or wire segment to move it. Drag the background to pan. Scroll to zoom.',
    place: 'Click the grid to place the chosen symbol. Press Escape to select.',
    wire: 'Click a terminal, junction or wire to start or connect. Click empty space for a corner, or double-click to finish a free end. Press Escape to cancel.',
  }[tool];
}

const toolOverlay = svg('g', { 'pointer-events': 'none' });
viewport.append(toolOverlay);

function hitTolerance() {
  return 7 / (viewport.getScreenCTM()?.a || 1);
}

function drawToolOverlay() {
  toolOverlay.replaceChildren();
  if (!doc || tool === 'select') return;
  const scale = hitTolerance() / 7;
  if (tool === 'wire') {
    for (const { point: [cx, cy] } of terminalSites(doc)) {
      toolOverlay.append(svg('circle', { cx, cy, r: 2.5 * scale, fill: 'white', stroke: '#247e83',
        'vector-effect': 'non-scaling-stroke' }));
    }
    for (const { x: cx, y: cy } of doc.nodes) {
      toolOverlay.append(svg('circle', { cx, cy, r: 3 * scale, fill: 'none', stroke: '#247e83',
        'vector-effect': 'non-scaling-stroke' }));
    }
  }
  if (!cursor) return;
  const hit = tool === 'wire' ? connectionAt(doc, cursor, hitTolerance()) : undefined;
  const [cx, cy] = hit?.point ?? snapPoint(doc, cursor);
  const colour = hit?.ambiguous ? '#983823' : '#247e83';
  if (wireDraft) toolOverlay.append(svg('polyline', {
    points: extendRoute(wireDraft.vertices, [cx, cy]).join(' '), fill: 'none', stroke: colour,
    'stroke-width': 1.5, 'vector-effect': 'non-scaling-stroke',
  }));
  toolOverlay.append(svg('circle', { cx, cy, r: 4 * scale, fill: 'none', stroke: colour,
    'vector-effect': 'non-scaling-stroke' }));
}

function draw(model = doc, selection = selected) {
  if (!model) return;
  artwork.replaceChildren(drawing(model, artwork));
  overlays.replaceChildren();
  const wire = model.wires.find(({id}) => id === selectedWire);
  if (wire) overlays.append(svg('polyline', { points: wire.points.join(' '), fill: 'none',
    stroke: '#247e83', 'stroke-width': 2, 'vector-effect': 'non-scaling-stroke', 'pointer-events': 'none' }));
  for (const group of artwork.querySelectorAll('[data-component]')) {
    const { x, y, width, height } = group.getBBox();
    const component = Number(group.dataset.component);
    overlays.append(svg('rect', { x: x - 3, y: y - 3, width: width + 6, height: height + 6,
      fill: 'transparent', class: 'hit', 'data-component': component,
      stroke: component === selection ? '#247e83' : 'none', 'stroke-dasharray': '3 2' }));
  }
  drawToolOverlay();
}

function setCamera(view) {
  camera = view;
  const { x, y, width, height } = view;
  viewport.setAttribute('viewBox', `${x} ${y} ${width} ${height}`);
  const grid = byId('grid');
  const spacing = doc.grid.spacing;
  const minimumVisible = Math.max(width, height) / 160;
  const multiple = Math.ceil(minimumVisible / spacing);
  const visibleSpacing = Number.isFinite(multiple) ? Math.max(spacing, multiple * spacing) : minimumVisible;
  grid.setAttribute('width', visibleSpacing);
  grid.setAttribute('height', visibleSpacing);
  grid.firstElementChild.setAttribute('cx', visibleSpacing / 2);
  grid.firstElementChild.setAttribute('cy', visibleSpacing / 2);
  grid.setAttribute('patternTransform', `translate(${-visibleSpacing / 2} ${-visibleSpacing / 2})`);
  const area = byId('grid-area');
  area.setAttribute('x', x);
  area.setAttribute('y', y);
  area.setAttribute('width', width);
  area.setAttribute('height', height);
  drawToolOverlay();
}

function fit() {
  const { x, y, width, height } = artwork.getBBox();
  const aspect = Math.max(1, viewport.clientWidth) / Math.max(1, viewport.clientHeight);
  if (!doc.components.length && !doc.wires.length && !doc.notes.length) {
    setCamera({ x: -40, y: -85, width: 400, height: 400 / aspect });
    return;
  }
  const w = Math.max(width + 60, (height + 60) * aspect);
  const h = w / aspect;
  setCamera({ x: x + (width - w) / 2, y: y + (height - h) / 2, width: w, height: h });
}

function activate(parsed, name, restored = false) {
  draw(parsed.doc, null);
  doc = parsed.doc;
  sourceName = name;
  selected = undefined;
  selectedWire = undefined;
  tool = 'select';
  wireDraft = undefined;
  undo.length = 0;
  redo.length = 0;
  fit();
  draw();
  refresh();
  const warnings = byId('warnings');
  warnings.hidden = !parsed.warnings.length;
  warnings.open = false;
  byId('warning-list').replaceChildren(...parsed.warnings.map((message) => {
    const item = document.createElement('li');
    item.textContent = message;
    return item;
  }));
  const migration = parsed.version === 15 ? '' : ` Version ${parsed.version} will download as v15.`;
  report(`${restored ? 'Restored' : 'Opened'} ${name}.${migration}`);
}

function commit(next, message) {
  if (next === doc) return;
  undo.push(doc);
  redo.length = 0;
  doc = next;
  if (!doc.components.some(({id}) => id === selected)) selected = undefined;
  if (!doc.wires.some(({id}) => id === selectedWire)) selectedWire = undefined;
  void persistDraft();
  setCamera(camera);
  draw();
  refresh();
  report(message);
}

function travel(from, to, message) {
  if (gesture || !from.length) return;
  to.push(doc);
  doc = from.pop();
  selected = undefined;
  selectedWire = undefined;
  wireDraft = undefined;
  setCamera(camera);
  void persistDraft();
  draw();
  refresh();
  report(message);
}

function getLibrary() {
  bundledSymbols ??= loadBundledSymbols(async (file) => {
    const response = await fetch(new URL(`./symbols/${file}`, import.meta.url));
    if (!response.ok) throw new Error(`Could not load bundled symbol data (${file}).`);
    return response.json();
  }).catch((error) => {
    bundledSymbols = undefined;
    throw error;
  });
  return bundledSymbols;
}

async function populatePalette() {
  try {
    palette = await getLibrary();
    const groups = new Map();
    for (const symbol of palette.values()) {
      if (symbol.paletteVisible === false) continue;
      if (!groups.has(symbol.category)) {
        const group = document.createElement('optgroup');
        group.label = symbol.category;
        groups.set(symbol.category, group);
      }
      groups.get(symbol.category).append(new Option(symbol.name, symbol.id));
    }
    byId('symbol').replaceChildren(...groups.values());
    byId('symbol').disabled = false;
    refresh();
  } catch (error) {
    byId('symbol').replaceChildren(new Option('Symbols unavailable'));
    report(error.message, true);
  }
}

function confirmSwitch() {
  return !undo.length && !redo.length && !storedDraft ||
    confirm('Open another drawing? Download the current drawing first if you want to keep it. The recovery draft stays until the next committed edit in this tab.');
}

async function openProject(read, name) {
  if (opening || gesture) return;
  opening = true;
  try {
    const project = JSON.parse((await read()).replace(/^\uFEFF/, ''));
    const bundled = [1, 2].includes(project?.formatVersion) ? await getLibrary() : undefined;
    const parsed = readDocument(project, bundled);
    if (!confirmSwitch()) return;
    activate(parsed, name);
  } catch (error) {
    report(`Could not open ${name}. ${error.message}`, true);
  } finally {
    opening = false;
  }
}

function download(contents, type, name) {
  const url = URL.createObjectURL(new Blob([contents], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

function saveProject() {
  if (!doc) return;
  const name = /\.schematic$/i.test(sourceName) ? sourceName : `${sourceName}.schematic`;
  download(JSON.stringify(doc, null, 2) + '\n', 'application/json', name);
  report(`Download requested for ${name}.`);
}

function selectTool(next) {
  if (gesture) return;
  tool = next;
  wireDraft = undefined;
  if (next !== 'select') {
    selected = undefined;
    selectedWire = undefined;
  }
  draw();
  refresh();
}

function placeAt(point, kind = byId('symbol').value) {
  try {
    const result = placeComponent(doc, palette, kind, point);
    selected = result.id;
    const warning = result.skipped.length ? ` Left ${result.skipped.join(', ')} unconnected at an ambiguous or occupied site.` : '';
    commit(result.doc, `Placed component.${warning}`);
  } catch (error) {
    report(error.message, true);
  }
}

function applyTransform(action) {
  const part = doc?.components.find(({id}) => id === selected);
  if (!part || gesture) return;
  const rotation = {
    clockwise: part.rotation + 90, counterclockwise: part.rotation - 90,
    horizontal: -part.rotation, vertical: 180 - part.rotation,
  }[action];
  const mirrored = ['horizontal', 'vertical'].includes(action) ? !part.mirrored : part.mirrored;
  try {
    const next = editComponent(doc, selected, { rotation: (rotation + 360) % 360, mirrored });
    const warning = next.skipped.length ? ` Left ${next.skipped.join(', ')} unconnected.` : '';
    commit(next.doc, `Transformed component.${warning}`);
  } catch (error) {
    report(error.message, true);
  }
}

byId('new').onclick = () => {
  if (!opening && !gesture && confirmSwitch()) {
    activate({ doc: blankDocument(), version: 15, warnings: [] }, 'untitled.schematic');
    report('New drawing.');
  }
};
byId('select-tool').onclick = () => selectTool('select');
byId('wire-tool').onclick = () => selectTool('wire');
byId('place').onclick = () => {
  if (!doc) byId('new').click();
  if (doc) selectTool('place');
};
byId('place').ondragstart = (event) => {
  if (!doc) byId('new').click();
  if (!doc) return event.preventDefault();
  event.dataTransfer.setData('application/x-schematic-symbol', byId('symbol').value);
  event.dataTransfer.effectAllowed = 'copy';
  selectTool('place');
};
viewport.ondragover = (event) => {
  if (doc && event.dataTransfer.types.includes('application/x-schematic-symbol')) event.preventDefault();
};
viewport.ondrop = (event) => {
  const kind = event.dataTransfer.getData('application/x-schematic-symbol');
  if (!doc || !palette?.has(kind)) return;
  event.preventDefault();
  const point = worldPoint(event);
  placeAt([point.x, point.y], kind);
};
byId('spacing').onchange = () => {
  if (!doc) return;
  try {
    commit(changeGrid(doc, byId('spacing').valueAsNumber), 'Changed grid spacing.');
  } catch (error) {
    byId('spacing').value = doc.grid.spacing;
    report(error.message, true);
  }
};
byId('rotate').onclick = () => applyTransform('clockwise');
byId('mirror').onclick = () => applyTransform('horizontal');
byId('delete').onclick = () => {
  if (!doc || gesture) return;
  try {
    commit(deleteSelection(doc, { component: selected, wire: selectedWire }), 'Deleted selection.');
  } catch (error) {
    report(error.message, true);
  }
};
byId('open').onclick = () => byId('file').click();
byId('file').onchange = (event) => {
  const file = event.target.files[0];
  event.target.value = '';
  if (file) void openProject(() => file.text(), file.name);
};
byId('sample').onclick = () => openProject(async () => {
  const response = await fetch('./rc-low-pass.schematic');
  if (!response.ok) throw new Error('The bundled RC example is unavailable.');
  return response.text();
}, 'rc-low-pass.schematic');
byId('save').onclick = saveProject;
byId('export').onclick = () => {
  const name = sourceName.replace(/(?:\.schematic)?$/i, '.svg');
  download(exportSvg(doc, viewport), 'image/svg+xml', name);
  report(`Download requested for ${name}.`);
};
byId('fit').onclick = fit;
byId('undo').onclick = () => travel(undo, redo, 'Undid edit.');
byId('redo').onclick = () => travel(redo, undo, 'Redid edit.');
byId('inspector').onsubmit = (event) => {
  event.preventDefault();
  if (gesture) return;
  const next = structuredClone(doc);
  const entry = property(next.components.find((part) => part.id === selected), 'value');
  const value = byId('value').value.trim();
  if (/[\r\n\0\u2028\u2029]/.test(value)) {
    report('Component values must be single-line text.', true);
    return;
  }
  if (entry.value === value) return;
  entry.value = value;
  commit(next, 'Updated component value.');
};

function worldPoint(event, matrix = viewport.getScreenCTM().inverse()) {
  return new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix);
}

viewport.addEventListener('click', (event) => {
  if (!doc || opening || tool === 'select') return;
  const point = worldPoint(event);
  cursor = [point.x, point.y];
  if (tool === 'place') {
    if (event.detail < 2) placeAt(cursor);
    return;
  }
  const hit = connectionAt(doc, cursor, hitTolerance());
  if (hit?.ambiguous) {
    report('Choose a terminal or a single wire away from the crossing.', true);
    return;
  }
  if (!wireDraft) {
    if (event.detail > 1) return;
    if (!hit) return report('Start at a terminal, junction or wire.');
    wireDraft = { start: hit, vertices: [hit.point] };
    report('Wire started.');
  } else if (hit || event.detail > 1) {
    const end = hit ?? { point: snapPoint(doc, cursor) };
    try {
      const next = addConnection(doc, wireDraft.start, wireDraft.vertices, end);
      wireDraft = undefined;
      commit(next, 'Connected wire.');
    } catch (error) {
      report(error.message, true);
    }
  } else {
    wireDraft.vertices = extendRoute(wireDraft.vertices, snapPoint(doc, cursor));
  }
  drawToolOverlay();
});

viewport.addEventListener('pointerdown', (event) => {
  if (!doc || opening || gesture || !event.isPrimary || ![0, 1].includes(event.button)) return;
  if (tool !== 'select' && event.button === 0) return;
  const matrix = viewport.getScreenCTM().inverse();
  const start = worldPoint(event, matrix);
  const hit = event.target.closest('.hit');
  const component = event.button === 0 && hit && doc.components.find((part) => part.id === Number(hit.dataset.component));
  const segment = event.button === 0 && !component && wireHit(doc, [start.x, start.y], hitTolerance());
  if (event.button === 0) {
    selected = component?.id;
    selectedWire = segment?.wire?.id;
  }
  if (event.button === 1) event.preventDefault();
  gesture = { component, segment, matrix, start, camera, pointer: event.pointerId };
  viewport.setPointerCapture(event.pointerId);
  draw();
  refresh();
});

viewport.addEventListener('pointermove', (event) => {
  if (gesture?.pointer !== event.pointerId) {
    if (doc && tool !== 'select') {
      const point = worldPoint(event);
      cursor = [point.x, point.y];
      drawToolOverlay();
    }
    return;
  }
  const point = worldPoint(event, gesture.matrix);
  const dx = point.x - gesture.start.x;
  const dy = point.y - gesture.start.y;
  if (!gesture.component && !gesture.segment) {
    setCamera({ ...gesture.camera, x: gesture.camera.x - dx, y: gesture.camera.y - dy });
    return;
  }
  try {
    if (gesture.component) {
      const part = gesture.component;
      const result = moveComponent(doc, part.id, part.x + dx, part.y + dy);
      gesture.preview = result.doc;
      gesture.warning = result.skipped.length ? ` Left ${result.skipped.join(', ')} unconnected.` : '';
    } else {
      const { wire, segment } = gesture.segment;
      const a = wire.points[segment];
      const horizontal = axis(a, wire.points[segment + 1]) === 0;
      gesture.preview = moveWireSegment(doc, wire.id, segment, horizontal ? a[1] + dy : a[0] + dx);
    }
    gesture.error = undefined;
    draw(gesture.preview);
  } catch (error) {
    gesture.preview = undefined;
    gesture.error = error.message;
    draw();
  }
});

function finishGesture(event, cancelled) {
  if (gesture?.pointer !== event.pointerId) return;
  const { preview, error, segment, warning } = gesture;
  gesture = undefined;
  if (!cancelled && preview && preview !== doc) commit(preview, segment ? 'Reshaped wire.' : `Moved component.${warning}`);
  else draw();
  if (!cancelled && error) report(error, true);
}

viewport.onpointerup = (event) => finishGesture(event, false);
viewport.onpointercancel = (event) => finishGesture(event, true);
viewport.onlostpointercapture = (event) => finishGesture(event, true);
viewport.onpointerleave = () => {
  cursor = undefined;
  drawToolOverlay();
};
viewport.addEventListener('wheel', (event) => {
  if (!doc) return;
  event.preventDefault();
  if (gesture) return;
  const point = worldPoint(event);
  const width = Math.min(100000, Math.max(20, camera.width * (event.deltaY < 0 ? 0.85 : 1 / 0.85)));
  const scale = width / camera.width;
  setCamera({ x: point.x + (camera.x - point.x) * scale, y: point.y + (camera.y - point.y) * scale,
    width, height: camera.height * scale });
}, { passive: false });
window.addEventListener('resize', () => { if (doc && !gesture) fit(); });
window.addEventListener('keydown', (event) => {
  if (!doc || byId('recovery').open) return;
  const key = event.key.toLowerCase();
  if (key === 'escape' && gesture) {
    finishGesture({ pointerId: gesture.pointer }, true);
    return;
  }
  if (!event.ctrlKey && !event.metaKey) {
    if (event.target.closest?.('input, select, textarea')) return;
    if (key === 'escape') selectTool('select');
    else if (key === 'w') selectTool('wire');
    else if (key === 'delete') byId('delete').click();
    else if (key === 'r') applyTransform(event.shiftKey ? 'counterclockwise' : 'clockwise');
    else if (key === 'h') applyTransform('horizontal');
    else if (key === 'v') applyTransform('vertical');
    return;
  }
  if (key === 's') {
    event.preventDefault();
    saveProject();
  } else if (['z', 'y'].includes(key) && !event.target.closest?.('input')) {
    event.preventDefault();
    if (key === 'y' || event.shiftKey) byId('redo').click();
    else byId('undo').click();
  }
});

const recovery = byId('recovery');
recovery.addEventListener('cancel', (event) => event.preventDefault());
try {
  storedDraft = localStorage.getItem(storageKey);
  storageKnown = true;
  if (storedDraft) {
    let parsed;
    let record;
    try {
      record = JSON.parse(storedDraft);
      if (typeof record.sourceName !== 'string' || !record.sourceName ||
          !Number.isFinite(Date.parse(record.timestamp))) throw new Error('Invalid recovery information.');
      parsed = readDocument(record.doc);
    } catch {
      byId('restore').disabled = true;
    }
    byId('recovery-detail').textContent = parsed ?
      `${record.sourceName} · ${new Date(record.timestamp).toLocaleString()}` :
      'This recovery draft cannot be read. Discard it to start over.';
    byId('restore').onclick = () => {
      activate(parsed, record.sourceName, true);
      draftStatus('Recovery draft restored.');
      recovery.close();
    };
    byId('discard').onclick = async () => {
      byId('discard').disabled = true;
      const restoreWasDisabled = byId('restore').disabled;
      byId('restore').disabled = true;
      try {
        await withDraftLock(() => {
          if (localStorage.getItem(storageKey) !== storedDraft) {
            conflictingDraft();
            return;
          }
          localStorage.removeItem(storageKey);
          storedDraft = null;
          draftStatus('Recovery draft discarded.');
        });
        recovery.close();
      } catch {
        draftStatus('Unable to discard the stored draft.', true);
        recovery.close();
      } finally {
        byId('discard').disabled = false;
        byId('restore').disabled = restoreWasDisabled;
      }
    };
    recovery.showModal();
  }
} catch {
  draftStatus('Recovery unavailable in this browser session.', true);
}
void populatePalette();
