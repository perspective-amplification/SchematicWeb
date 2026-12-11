// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 Oliver Gardiner
import { moveComponent, property, readDocument } from './document.mjs';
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
let gesture;
let camera;
let storedDraft = null;
let storageKnown = false;
let opening = false;
let bundledSymbols;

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
  for (const id of ['save', 'export', 'fit']) byId(id).disabled = !doc;
  byId('undo').disabled = !undo.length;
  byId('redo').disabled = !redo.length;
  byId('empty').hidden = Boolean(doc);
  const part = doc?.components.find((item) => item.id === selected);
  byId('inspector').hidden = !part;
  byId('selection').textContent = part ? property(part, 'reference').value || part.kind :
    'Select a component to edit its value.';
  byId('value').value = part ? property(part, 'value').value : '';
}

function draw(model = doc, selection = selected) {
  if (!model) return;
  artwork.replaceChildren(drawing(model, artwork));
  overlays.replaceChildren();
  for (const group of artwork.querySelectorAll('[data-component]')) {
    const { x, y, width, height } = group.getBBox();
    const component = Number(group.dataset.component);
    overlays.append(svg('rect', { x: x - 3, y: y - 3, width: width + 6, height: height + 6,
      fill: 'transparent', class: 'hit', 'data-component': component,
      stroke: component === selection ? '#247e83' : 'none', 'stroke-dasharray': '3 2' }));
  }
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
}

function fit() {
  const { x, y, width, height } = artwork.getBBox();
  const aspect = Math.max(1, viewport.clientWidth) / Math.max(1, viewport.clientHeight);
  const w = Math.max(width + 60, (height + 60) * aspect);
  const h = w / aspect;
  setCamera({ x: x + (width - w) / 2, y: y + (height - h) / 2, width: w, height: h });
}

function activate(parsed, name, restored = false) {
  draw(parsed.doc, null);
  doc = parsed.doc;
  sourceName = name;
  selected = undefined;
  undo.length = 0;
  redo.length = 0;
  fit();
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
  void persistDraft();
  draw();
  refresh();
  report(message);
}

function travel(from, to, message) {
  if (gesture || !from.length) return;
  to.push(doc);
  doc = from.pop();
  void persistDraft();
  draw();
  refresh();
  report(message);
}

async function openProject(read, name) {
  if (opening || gesture) return;
  opening = true;
  try {
    const project = JSON.parse((await read()).replace(/^\uFEFF/, ''));
    let bundled;
    if ([1, 2].includes(project?.formatVersion)) {
      bundledSymbols ??= loadBundledSymbols(async (file) => {
        const response = await fetch(new URL(`./symbols/${file}`, import.meta.url));
        if (!response.ok) throw new Error(`Could not load bundled symbol data (${file}).`);
        return response.json();
      }).catch((error) => {
        bundledSymbols = undefined;
        throw error;
      });
      bundled = await bundledSymbols;
    }
    const parsed = readDocument(project, bundled);
    if (undo.length || redo.length || storedDraft) {
      if (!confirm('Open another drawing? Download the current drawing first if you want to keep it. The recovery draft stays until the next committed edit in this tab.')) return;
    }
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

viewport.addEventListener('pointerdown', (event) => {
  if (!doc || opening || gesture || !event.isPrimary || event.button !== 0) return;
  const hit = event.target.closest('.hit');
  const component = hit && doc.components.find((part) => part.id === Number(hit.dataset.component));
  selected = component?.id;
  const matrix = viewport.getScreenCTM().inverse();
  gesture = { component, matrix, start: worldPoint(event, matrix), camera, pointer: event.pointerId };
  viewport.setPointerCapture(event.pointerId);
  draw();
  refresh();
});

viewport.addEventListener('pointermove', (event) => {
  if (gesture?.pointer !== event.pointerId) return;
  const point = worldPoint(event, gesture.matrix);
  const dx = point.x - gesture.start.x;
  const dy = point.y - gesture.start.y;
  if (!gesture.component) {
    setCamera({ ...gesture.camera, x: gesture.camera.x - dx, y: gesture.camera.y - dy });
    return;
  }
  const part = gesture.component;
  try {
    gesture.preview = moveComponent(doc, part.id, part.x + dx, part.y + dy);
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
  const { preview, error } = gesture;
  gesture = undefined;
  if (!cancelled && preview && preview !== doc) commit(preview, 'Moved component.');
  else draw();
  if (!cancelled && error) report(error, true);
}

viewport.onpointerup = (event) => finishGesture(event, false);
viewport.onpointercancel = (event) => finishGesture(event, true);
viewport.onlostpointercapture = (event) => finishGesture(event, true);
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
  if (!doc || byId('recovery').open || !(event.ctrlKey || event.metaKey)) return;
  const key = event.key.toLowerCase();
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
