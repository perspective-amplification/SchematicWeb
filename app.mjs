// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 Oliver Gardiner
import { exportSpice, exportSpiceBias, npnRoles, spiceAnchors, spiceTransistors } from './spice.mjs';
import { exportMappedSpice, validateSetupTerminals } from './mapped-spice.mjs';
import { axis, property, readDocument } from './document.mjs';
import { addConnection, blankDocument, changeGrid, changeSymbolLayout, connectionAt, deleteSelection, editComponent, extendRoute,
  moveComponent, moveWireSegment, placeComponent, snapPoint, terminalSites, transformSelection, wireHit } from './editing.mjs';
import { drawing, exportSvg, svg, symbolThumbnail } from './drawing.mjs';
import { defaultAppearance } from './hand-drawn.mjs';
import { transientReferenceKey } from './spice-transient.mjs';
import { knobCases, refineBracket } from './spice-knob-sweep.mjs';
import { knobResultsMaxBytes, readKnobResults, saveKnobResults } from './spice-knob-archive.mjs';
import { fetchHostedResults, hostedResultsUrl, sharedKnobView, shareKnobUrl } from './spice-knob-share.mjs';
import { showKnobResults } from './spice-knob-results.mjs';
import { sweepLevels } from './spice-sweep.mjs';
import { showSweepResults } from './spice-sweep-results.mjs';
import { showTransientResult } from './spice-waveform.mjs';
import { setupModelFolderManager } from './spice-model-folder-manager.mjs';
import { setupSpiceEditor } from './spice-setup-editor.mjs';
import { setupSymbolWorkflow } from './symbol-workflow.mjs';
import { addNote, copyFragment, emptySelection, fragmentFormat, pasteFragment, selectionSize,
  updateNote, updateProperties } from './layout.mjs';
import { loadBundledSymbols } from './symbol-library.mjs';

const byId = (id) => document.getElementById(id);
const theme = byId('theme');
const themeKey = 'schematicweb.theme';
const themes = ['light', 'dark', 'auto'];
try {
  const saved = localStorage.getItem(themeKey);
  if (themes.includes(saved)) theme.value = saved;
} catch {
  // Theme still works for this session if storage is unavailable.
}
document.documentElement.dataset.theme = theme.value;
theme.addEventListener('change', () => {
  document.documentElement.dataset.theme = theme.value;
  try { localStorage.setItem(themeKey, theme.value); } catch {}
});
const viewport = byId('viewport');
const artwork = byId('artwork');
const overlays = byId('overlays');
const storageKey = 'schematicweb.recovery.v1';
const undo = [];
const redo = [];
let doc;
let sourceName;
let selection = emptySelection();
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
let globalPalette;
let selectedSymbol;
let suppressPanMenu = false;
const symbolsWorkflow = setupSymbolWorkflow({ getBundled:getLibrary,setPalette,
  projectSymbols:()=>doc?.symbols ?? [],download,report });
let clipboard = '';
let appearance = structuredClone(defaultAppearance);
let appearanceDraft;
const appearanceKey = 'schematicweb.appearance.v1';
try {
  const saved = JSON.parse(localStorage.getItem(appearanceKey));
  if (saved && ['standard', 'hand-drawn'].includes(saved.style) &&
      ['individual', 'consistent'].includes(saved.variation) && [1, 2].includes(saved.strokes) &&
      Number.isFinite(saved.looseness) && saved.looseness >= 0 && saved.looseness <= 3 &&
      ['standard','hand-drawn'].every((style) => typeof saved[style]?.family === 'string' &&
        ['labels', 'notes'].every((field) => Number.isInteger(saved[style][field]) &&
          saved[style][field] >= 1 && saved[style][field] <= 72))) appearance = saved;
} catch {
  // Appearance preferences are optional.
}

// Load the bundled drawing font before canvas measurement or SVG export.
await document.fonts.load('12px "Patrick Hand"').catch(() => {
  // The renderer's fallback also covers an unavailable local font asset.
});

const textTarget = (target) => target?.closest?.('input, textarea, select, [contenteditable]');
const modalOpen = () => Boolean(document.querySelector('dialog[open]'));
const pickedParts = () => doc?.components.filter(({id}) => selection.components.includes(id)) ?? [];
const pickedNote = () => selectionSize(selection) === 1 ? doc?.notes.find(({id}) => id === selection.notes[0]) : undefined;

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
  for (const id of ['save', 'export', 'spice', 'fit', 'wire-tool', 'note-tool', 'spacing', 'paste']) byId(id).disabled = !doc;
  byId('undo').disabled = !undo.length;
  byId('redo').disabled = !redo.length;
  byId('empty').hidden = Boolean(doc);
  byId('spacing').value = doc?.grid.spacing ?? '';
  byId('select-tool').setAttribute('aria-pressed', tool === 'select');
  byId('wire-tool').setAttribute('aria-pressed', tool === 'wire');
  byId('note-tool').setAttribute('aria-pressed', tool === 'note');
  for (const tile of byId('symbol-palette').querySelectorAll('.symbol-tile')) {
    tile.setAttribute('aria-pressed', tool === 'place' && tile.dataset.symbol === selectedSymbol);
  }
  viewport.dataset.tool = tool;
  const parts = pickedParts();
  const note = pickedNote();
  const count = selectionSize(selection);
  byId('inspector').hidden = !parts.length;
  byId('note-inspector').hidden = !note;
  byId('object-actions').hidden = !count;
  byId('selection').textContent = count > 1 ? `${count} objects selected` : parts.length ?
    property(parts[0], 'reference').value : note ? 'Text note selected' :
      count ? 'Wire selected' : 'Select an object on the canvas.';
  if (parts.length) showProperties(parts);
  showLayouts(count === 1 ? parts[0] : undefined);
  if (note) {
    for (const [id, field] of Object.entries({ text: 'text', width: 'width', align: 'justification', fill: 'fillColor', outline: 'outlineColor' })) {
      byId(`note-${id}`).value = note[field];
    }
  }
  byId('tool-help').textContent = {
    select: 'Drag to move or box-select. Right-drag or middle-drag to pan. Scroll to zoom.',
    place: 'Click the grid to place the chosen symbol. Press Escape to select.',
    wire: 'Click a terminal, junction or wire to start or connect. Click empty space for a corner, or double-click to finish a free end. Press Escape to cancel.',
    note: 'Click the grid to place a text note. Press Escape to cancel.',
  }[tool];
}

function showLayouts(part) {
  const rows=byId('layout-choices');
  rows.replaceChildren();
  if (!part) return;
  const symbol=doc.symbols.find(({id})=>id===part.kind);
  for (const control of symbol.layoutControls ?? []) {
    const label=document.createElement('label');
    label.textContent=control.label;
    const select=document.createElement('select');
    select.replaceChildren(...control.choices.map(({key,label})=>new Option(label,key)));
    select.value=control.current;
    select.onchange=()=>{
      try { commit(changeSymbolLayout(doc,part.id,control.key,select.value),'Changed symbol layout.'); }
      catch (error) { select.value=control.current;report(error.message,true); }
    };
    label.append(select);
    rows.append(label);
  }
}

function showProperties(parts) {
  const rows = byId('property-rows');
  rows.replaceChildren();
  for (const entry of parts[0].properties) {
    const group = parts.map((part) => property(part, entry.id));
    if (parts.length > 1 && (entry.id === 'reference' || group.some((item) => !item || item.name !== entry.name))) continue;
    const row = document.createElement('div');
    row.className = 'property-row';
    row.dataset.propertyId = entry.id;
    const title = entry.name || (entry.id === 'reference' ? 'Reference' : 'Value');
    const value = document.createElement('input');
    value.id = entry.id === 'value' || entry.id === 'reference' ? entry.id : `property-${entry.id}`;
    value.dataset.field = 'value';
    value.value = group.every((item) => item.value === entry.value) ? entry.value : '';
    if (!value.value && group.some((item) => item.value)) value.placeholder = 'Multiple values';
    value.oninput = () => { value.dataset.changed = 'true'; };
    const label = document.createElement('label');
    label.htmlFor = value.id;
    label.textContent = title;
    row.append(label, value);
    const visibleLabel = document.createElement('label');
    const visible = document.createElement('input');
    visible.type = 'checkbox';
    visible.dataset.field = 'visible';
    visible.checked = entry.visible;
    visible.indeterminate = group.some((item) => item.visible !== entry.visible);
    visible.onchange = () => { visible.dataset.changed = 'true'; };
    visibleLabel.append(visible, 'Show on drawing');
    row.append(visibleLabel);
    if (entry.name && parts.length === 1) {
      const nameLabel = document.createElement('label');
      nameLabel.textContent = 'Property name';
      const name = document.createElement('input');
      name.value = entry.name;
      name.dataset.field = 'name';
      nameLabel.append(name);
      const remove = document.createElement('button');
      remove.textContent = 'Remove property';
      remove.type = 'button';
      remove.onclick = () => editProperties([{ id: entry.id, remove: true }]);
      row.append(nameLabel, remove);
    }
    rows.append(row);
  }
  const justification = parts[0].propertyBlockJustification;
  byId('block-align').value = parts.every((part) => part.propertyBlockJustification === justification) ? justification : '';
  byId('new-property').hidden = parts.length !== 1;
  byId('property-name').value = '';
  const centred = parts.length === 1 && doc.symbols.find(({id}) => id === parts[0].kind)?.centeredValue;
  byId('value-size-row').hidden = !centred;
  byId('value-size').value = parts[0].valueFontSize ?? 0;
}

const toolOverlay = svg('g', { 'pointer-events': 'none' });
viewport.append(toolOverlay);

function hitTolerance() {
  return 7 / (viewport.getScreenCTM()?.a || 1);
}

function drawToolOverlay() {
  toolOverlay.replaceChildren();
  if (gesture?.box) {
    const { x, y, width, height, crossing } = gesture.box;
    toolOverlay.append(svg('rect', { x, y, width, height, fill: crossing ? 'color-mix(in srgb, var(--pa-amber) 22%, transparent)' : 'color-mix(in srgb, var(--pa-amber) 12%, transparent)',
      stroke: 'var(--pa-ink)', 'stroke-dasharray': crossing ? '5 3' : 'none',
      'vector-effect': 'non-scaling-stroke' }));
  }
  if (!doc || tool === 'select') return;
  const scale = hitTolerance() / 7;
  if (tool === 'wire') {
    for (const { point: [cx, cy] } of terminalSites(doc)) {
      toolOverlay.append(svg('circle', { cx, cy, r: 2.5 * scale, fill: 'white', stroke: 'var(--pa-ink)',
        'vector-effect': 'non-scaling-stroke' }));
    }
    for (const { x: cx, y: cy } of doc.nodes) {
      toolOverlay.append(svg('circle', { cx, cy, r: 3 * scale, fill: 'none', stroke: 'var(--pa-ink)',
        'vector-effect': 'non-scaling-stroke' }));
    }
  }
  if (!cursor) return;
  const hit = tool === 'wire' ? connectionAt(doc, cursor, hitTolerance()) : undefined;
  const [cx, cy] = hit?.point ?? snapPoint(doc, cursor);
  const colour = hit?.ambiguous ? 'var(--pa-error)' : 'var(--pa-ink)';
  if (wireDraft) toolOverlay.append(svg('polyline', {
    points: extendRoute(wireDraft.vertices, [cx, cy]).join(' '), fill: 'none', stroke: colour,
    'stroke-width': 1.5, 'vector-effect': 'non-scaling-stroke',
  }));
  toolOverlay.append(svg('circle', { cx, cy, r: 4 * scale, fill: 'none', stroke: colour,
    'vector-effect': 'non-scaling-stroke' }));
}

function worldBounds(item) {
  const {x, y, width, height} = item.getBBox();
  const matrix = viewport.getScreenCTM().inverse().multiply(item.getScreenCTM());
  const bounds = [[x,y],[x+width,y],[x,y+height],[x+width,y+height]]
    .map(([cx,cy]) => new DOMPoint(cx,cy).matrixTransform(matrix));
  const left = Math.min(...bounds.map((p) => p.x)), top = Math.min(...bounds.map((p) => p.y));
  return { x: left, y: top, width: Math.max(...bounds.map((p) => p.x)) - left,
    height: Math.max(...bounds.map((p) => p.y)) - top };
}

function hitBox(bounds, data, active, padding = 2) {
  return svg('rect', { x: bounds.x - padding, y: bounds.y - padding, width: bounds.width + 2 * padding,
    height: bounds.height + 2 * padding, ...data, fill: 'transparent', class: 'hit',
    stroke: active ? 'var(--pa-ink)' : 'none', 'stroke-dasharray': '3 2', 'vector-effect': 'non-scaling-stroke' });
}

function drawSelection(model = doc, active = selection) {
  overlays.replaceChildren();
  for (const wire of model.wires.filter(({id}) => active.wires.includes(id))) {
    overlays.append(svg('polyline', { points: wire.points.join(' '), fill: 'none',
      stroke: 'var(--pa-ink)', 'stroke-width': 2, 'vector-effect': 'non-scaling-stroke', 'pointer-events': 'none' }));
  }
  for (const item of artwork.querySelectorAll('[data-component]')) {
    const id = Number(item.dataset.component);
    const selected = active.components.includes(id);
    overlays.append(hitBox(worldBounds(item.querySelector('[data-glyph]')), { 'data-component': id }, selected));
    for (const label of item.querySelectorAll(':scope > text')) {
      overlays.append(hitBox(worldBounds(label), { 'data-component': id }, selected));
    }
    const block = item.querySelector('[data-property-block]');
    if (block) overlays.append(hitBox(worldBounds(block), { 'data-component': id, 'data-label': '' }, selected));
  }
  for (const item of artwork.querySelectorAll('[data-note]')) {
    const id = Number(item.dataset.note);
    const activeNote = active.notes.includes(id);
    const box = worldBounds(item);
    overlays.append(hitBox(box, { 'data-note': id }, activeNote, 0));
    if (activeNote && selectionSize(active) === 1) {
      const size = hitTolerance();
      for (const edge of ['left', 'right']) overlays.append(svg('rect', {
        x: (edge === 'left' ? box.x : box.x + box.width) - size / 2,
        y: box.y + (box.height - size) / 2, width: size, height: size, fill: 'white', stroke: 'var(--pa-ink)',
        'vector-effect': 'non-scaling-stroke', class: 'hit resize', 'data-note': id, 'data-edge': edge,
      }));
    }
  }
}

function draw(model = doc, active = selection) {
  if (!model) return;
  artwork.replaceChildren(drawing(model, artwork, appearance));
  drawSelection(model, active);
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
  spiceSetupEditor.reset();
  linkedSetup = undefined;
  spiceTransientReference = undefined;
  selection = emptySelection();
  draw(parsed.doc, selection);
  doc = parsed.doc;
  sourceName = name;
  tool = 'select';
  wireDraft = undefined;
  undo.length = 0;
  redo.length = 0;
  if (globalPalette) setPalette(globalPalette);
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

function retainSelection(candidate, project) {
  return Object.fromEntries(Object.keys(candidate).map((type) =>
    [type, candidate[type].filter((id) => project[type].some((item) => item.id === id))]));
}

function commit(next, message, after = selection) {
  if (next === doc) return;
  undo.push({ doc, selection });
  redo.length = 0;
  doc = next;
  selection = retainSelection(after, doc);
  void persistDraft();
  setCamera(camera);
  draw();
  refresh();
  report(message);
}

function travel(from, to, message) {
  if (gesture || !from.length) return;
  to.push({ doc, selection });
  const state = from.pop();
  doc = state.doc;
  selection = state.selection;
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

let selectedCategory = '';

function setPalette(active) {
  globalPalette = active;
  palette = new Map(active);
  for (const symbol of doc?.symbols ?? []) palette.set(symbol.id, symbol);
  if (!palette.has(selectedSymbol)) {
    selectedSymbol = undefined;
    if (tool === 'place') tool = 'select';
  }
  const container = byId('symbol-palette');
  const focused = container.contains(document.activeElement) ? document.activeElement.dataset.symbol : undefined;
  const categories = new Map();
  const tiles = [];
  for (const symbol of palette.values()) {
    if (symbol.paletteVisible === false) continue;
    let level = categories;
    for (const name of symbol.category.split('/')) {
      if (!level.has(name)) level.set(name, new Map());
      level = level.get(name);
    }
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.className = 'symbol-tile';
    tile.draggable = true;
    tile.dataset.symbol = symbol.id;
    tile.dataset.category = symbol.category;
    tile.dataset.search = `${symbol.name} ${symbol.id} ${symbol.category}`.toLowerCase();
    tile.append(symbolThumbnail(symbol), symbol.name);
    tile.onclick = () => {
      if (!doc) byId('new').click();
      if (doc && !opening && !gesture) {
        selectedSymbol = symbol.id;
        selectTool('place');
      }
    };
    tile.ondragstart = (event) => {
      if (opening || gesture) return event.preventDefault();
      event.dataTransfer.setData('application/x-schematic-symbol', symbol.id);
      event.dataTransfer.effectAllowed = 'copy';
    };
    tiles.push(tile);
  }
  container.replaceChildren(...tiles);
  rebuildCategories(categories);
  byId('symbol-search').disabled = false;
  filterPalette();
  refresh();
  if (focused) {
    [...container.querySelectorAll('.symbol-tile')].find((tile) => tile.dataset.symbol === focused)?.focus({ preventScroll: true });
  }
}

function rebuildCategories(categories) {
  const tree = byId('library-categories');
  const focused = tree.contains(document.activeElement) ? document.activeElement.dataset.path : undefined;
  const open = new Set([...tree.querySelectorAll('details[open]')].map((branch) => branch.dataset.path));
  const buttons = new Map();

  function categoryButton(name, path) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.path = path;
    button.title = name;
    button.textContent = name;
    button.onclick = () => {
      selectedCategory = path;
      filterPalette();
    };
    buttons.set(path, button);
    return button;
  }

  function categoryList(nodes, parentPath = '') {
    const list = document.createElement('ul');
    for (const [name, children] of nodes) {
      const path = parentPath ? parentPath + '/' + name : name;
      const item = document.createElement('li');
      if (children.size) {
        const branch = document.createElement('details');
        branch.dataset.path = path;
        branch.open = open.has(path);
        const summary = document.createElement('summary');
        summary.setAttribute('aria-label', name + ' subcategories');
        const select = categoryButton(name, path);
        select.onclick = () => {
          branch.open = true;
          selectedCategory = path;
          filterPalette();
        };
        branch.append(summary, categoryList(children, path));
        item.className = "category-branch";
        item.append(branch, select);
      } else {
        item.append(categoryButton(name, path));
      }
      list.append(item);
    }
    return list;
  }

  tree.replaceChildren(categoryButton('All symbols', ''), categoryList(categories));
  while (!buttons.has(selectedCategory)) selectedCategory = selectedCategory.split('/').slice(0, -1).join('/');
  if (focused !== undefined) (buttons.get(focused) ?? buttons.get(selectedCategory)).focus({ preventScroll: true });
}

function filterPalette() {
  const terms = byId('symbol-search').value.toLowerCase().trim().split(/\s+/).filter(Boolean);
  for (const button of byId('library-categories').querySelectorAll('button')) {
    button.setAttribute('aria-pressed', String(button.dataset.path === selectedCategory));
  }
  let matched = 0;
  for (const tile of byId('symbol-palette').children) {
    const category = tile.dataset.category;
    const inCategory = !selectedCategory || category === selectedCategory || category.startsWith(selectedCategory + '/');
    tile.hidden = !inCategory || !terms.every((term) => tile.dataset.search.includes(term));
    if (!tile.hidden) matched++;
  }
  const message = byId('palette-message');
  message.hidden = matched > 0 && !terms.length;
  message.textContent = matched ? `${matched} matching ${matched === 1 ? 'symbol' : 'symbols'}.` : 'No matching symbols.';
}
byId('symbol-search').addEventListener('input', filterPalette);

function confirmSwitch() {
  return !undo.length && !redo.length && !storedDraft ||
    confirm('Open another drawing? Download the current drawing first if you want to keep it. The recovery draft stays until the next committed edit in this tab.');
}

async function openProject(read, name) {
  if (opening || gesture) return;
  opening = true;
  try {
    const project = JSON.parse((await read()).replace(/^\uFEFF/, ''));
    const bundled = [1, 2].includes(project?.formatVersion) ? await symbolsWorkflow.active() : undefined;
    const parsed = readDocument(project, bundled);
    if (!confirmSwitch()) return;
    const reviewed = await symbolsWorkflow.reviewProject(parsed);
    if (reviewed) {
      activate(reviewed, name);
      return true;
    }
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
  report(`Save requested for ${name}.`);
}

function selectTool(next) {
  if (gesture) return;
  tool = next;
  wireDraft = undefined;
  if (next !== 'select') selection = emptySelection();
  draw();
  refresh();
}

function placeAt(point, kind = selectedSymbol) {
  try {
    const result = placeComponent(doc, palette, kind, point);
    const warning = result.skipped.length ? ` Left ${result.skipped.join(', ')} unconnected at an ambiguous or occupied site.` : '';
    commit(result.doc, `Placed component.${warning}`, { ...emptySelection(), components: [result.id] });
  } catch (error) {
    report(error.message, true);
  }
}

function selectionPivot() {
  const parts = pickedParts();
  if (parts.length === 1 && selectionSize(selection) === 1) return [parts[0].x, parts[0].y];
  const bounds = [];
  for (const id of selection.components) {
    const glyph = artwork.querySelector(`[data-component="${id}"] [data-glyph]`);
    if (glyph) bounds.push(worldBounds(glyph));
  }
  for (const id of selection.notes) {
    const note = artwork.querySelector(`[data-note="${id}"]`);
    if (note) bounds.push(worldBounds(note));
  }
  for (const wire of doc.wires) {
    if (selection.wires.includes(wire.id)) bounds.push(...wire.points.map(([x,y]) => ({ x,y,width:0,height:0 })));
  }
  const extent = (axis, length) => {
    let low = Infinity, high = -Infinity;
    for (const item of bounds) {
      low = Math.min(low, item[axis]);
      high = Math.max(high, item[axis] + item[length]);
    }
    return (low + high) / 2;
  };
  return [extent('x','width'), extent('y','height')];
}

function applyTransform(action) {
  if (!doc || !selectionSize(selection) || gesture || tool !== 'select') return;
  const part = selectionSize(selection) === 1 ? pickedParts()[0] : undefined;
  if (!part) {
    try {
      commit(transformSelection(doc, selection, action, selectionPivot()), 'Transformed selection.');
    } catch (error) { report(error.message, true); }
    return;
  }
  const rotation = {
    clockwise: part.rotation + 90, counterclockwise: part.rotation - 90,
    horizontal: -part.rotation, vertical: 180 - part.rotation,
  }[action];
  const mirrored = ['horizontal', 'vertical'].includes(action) ? !part.mirrored : part.mirrored;
  try {
    const next = editComponent(doc, part.id, { rotation: (rotation + 360) % 360, mirrored });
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
byId('note-tool').onclick = () => selectTool('note');
viewport.ondragover = (event) => {
  if (!opening && !gesture && event.dataTransfer.types.includes('application/x-schematic-symbol')) event.preventDefault();
};
viewport.ondrop = (event) => {
  const kind = event.dataTransfer.getData('application/x-schematic-symbol');
  if (opening || gesture || !palette?.has(kind)) return;
  event.preventDefault();
  if (!doc) byId('new').click();
  if (!doc) return;
  const point = worldPoint(event);
  selectTool('select');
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
    commit(deleteSelection(doc, selection), 'Deleted selection.', emptySelection());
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
byId('save').onclick = saveProject;
byId('export').onclick = () => {
  const suffix = appearance.style === 'hand-drawn' ? '-hand-drawn.svg' : '.svg';
  const name = sourceName.replace(/(?:\.schematic)?$/i, suffix);
  download(exportSvg(doc, viewport, appearance), 'image/svg+xml', name);
  report(`Download requested for ${name}.`);
};
const spiceDialog = byId('spice-dialog');
const spiceAnalysis = byId('spice-analysis');
let linkedSetup;
const setupModes = ['setup-dc', 'setup-ac', 'setup-tran', 'setup-sweep', 'setup-knobs'];
setupModelFolderManager(byId('open-model-folder-manager'), byId('model-folder-manager'), linkedSetupAsset);
const spiceSetupEditor = setupSpiceEditor(byId('spice-setup'), {
  getDocument: () => doc, getSourceName: () => sourceName, download, onChange: updateLinkedSetup,
});
function setSpicePort(select, names) {
  const anchors = spiceAnchors(doc);
  select.replaceChildren(new Option('Choose a port', ''));
  const matches = anchors.filter(({reference, value}) => names.test(reference.trim()) || names.test(value.trim()));
  for (const {id, reference, value} of anchors) {
    select.add(new Option(value ? reference + ' · ' + value : reference, String(id)));
  }
  if (matches.length === 1) select.value = String(matches[0].id);
}
spiceAnalysis.onchange = () => {
  const bias = spiceAnalysis.value === 'dc';
  const setup = spiceAnalysis.value.startsWith('setup-');
  byId('spice-dc').hidden = byId('spice-dc').disabled = !bias;
  byId('spice-ac').hidden = byId('spice-ac').disabled = bias || setup;
  byId('spice-setup').hidden = byId('spice-setup').disabled = !setup;
  byId('spice-source-row').hidden = byId('spice-return-note').hidden = byId('spice-source').disabled = setup;
  byId('spice-source-label').textContent = bias ? 'Supply port' : 'Source port';
  if (setup) spiceSetupEditor.prepare(spiceAnalysis.value);
  else setSpicePort(byId('spice-source'), bias ? /^(vcc|vdd|supply|9v)$/i : /^(in|input)$/i);
  byId('spice-save-deck').hidden = byId('spice-save-deck').disabled =
    ['setup-sweep', 'setup-knobs'].includes(spiceAnalysis.value);
  byId('spice-error').textContent = '';
  updateLinkedSetup();
};
const spiceTransistor = byId('spice-transistor');
spiceTransistor.onchange = () => {
  const part = spiceTransistors(doc).find(({id}) => id === Number(spiceTransistor.value));
  const terminals = doc.symbols.find(({id}) => id === part?.kind)?.terminals ?? [];
  for (const role of npnRoles) {
    const select = byId('spice-' + role);
    select.replaceChildren(new Option('Choose a terminal', ''));
    terminals.forEach(({name}, index) => select.add(new Option(name, index)));
  }
};
function openSpiceDialog(analysis = 'ac') {
  spiceAnalysis.value = analysis;
  spiceAnalysis.onchange();
  setSpicePort(byId('spice-probe'), /^(out|output)$/i);
  spiceTransistor.replaceChildren(new Option('Choose an NPN', ''));
  for (const part of spiceTransistors(doc)) {
    spiceTransistor.add(new Option(property(part, 'reference').value, part.id));
  }
  spiceTransistor.onchange();
  byId('spice-volts').value = '9';
  byId('spice-status').textContent = '';
  byId('spice-results').replaceChildren();
  byId('spice-diagnostics').hidden = true;
  if (!spiceDialog.open) spiceDialog.showModal();
}
byId('spice').onclick = () => openSpiceDialog(linkedSetup?.analysis);
byId('cancel-spice').onclick = () => spiceDialog.close();
byId('spice-form').onsubmit = (event) => {
  event.preventDefault();
  try {
    const source = Number(byId('spice-source').value);
    const analysis = spiceAnalysis.value;
    let netlist;
    if (analysis.startsWith('setup-')) {
      const {setup, modelTexts} = spiceSetupEditor.current();
      if (analysis === 'setup-knobs') {
        const {frequency, duration, step, offset} = setup.transient;
        const metadata = {
          drawing: sourceName, engine: 'ngspice 47', createdAt: new Date().toISOString(),
          knobs: [...setup.knobSweep], sine: {frequency, duration, step, offset},
          models: [...new Set(Object.values(setup.bindings).map(({model}) => model))].filter(Boolean),
        };
        runKnobSweep(knobCases(doc, setup, modelTexts), metadata);
        return;
      }
      if (analysis === 'setup-sweep') {
        const levels = sweepLevels(setup.sweep);
        const decks = levels.map((peak) =>
          exportMappedSpice(doc, {...setup, transient: {...setup.transient, peak}}, modelTexts, 'tran'));
        runSpice(decks, 'setup-tran', levels);
        return;
      }
      netlist = exportMappedSpice(doc, setup, modelTexts, analysis.slice(6));
    } else if (analysis === 'dc') {
      const pins = Object.fromEntries(npnRoles.map((role) => [
        role, parseInt(byId('spice-' + role).value, 10),
      ]));
      netlist = exportSpiceBias(doc, source, byId('spice-volts').valueAsNumber,
        { id: Number(spiceTransistor.value), pins });
    } else {
      netlist = exportSpice(doc, source, Number(byId('spice-probe').value));
    }
    if (event.submitter?.value === 'run') {
      runSpice([netlist], analysis);
      return;
    }
    const name = sourceName.replace(/(?:\.schematic)?$/i, '.cir');
    download(netlist, 'text/plain', name);
    spiceDialog.close();
    report('Download requested for ' + name + '.');
  } catch (error) {
    byId('spice-error').textContent = error.message;
  }
};
let spiceWorker;
let spiceTimeout;
let spiceTransientReference;

function stopSpice(status = '') {
  spiceWorker?.terminate();
  spiceWorker = undefined;
  clearTimeout(spiceTimeout);
  byId('run-spice').disabled = false;
  byId('stop-spice').hidden = true;
  byId('spice-status').textContent = status;
  updateLinkedSetup();
}

function runSpiceJobs(jobs, onPoint, onComplete, completeMessage) {
  if (spiceWorker) return;
  byId('spice-error').textContent = '';
  byId('spice-results').replaceChildren();
  byId('spice-diagnostics').hidden = true;
  const worker = new Worker(new URL('./spice-worker.mjs', import.meta.url));
  spiceWorker = worker;
  byId('run-spice').disabled = true;
  byId('stop-spice').hidden = false;
  let index = 0;
  function next() {
    clearTimeout(spiceTimeout);
    const {netlist, mode, label} = jobs[index];
    byId('spice-status').textContent = label ?
      'Running point ' + (index + 1) + ' of ' + jobs.length + ' · ' + label : 'Running ngspice…';
    spiceTimeout = setTimeout(() => stopSpice('ngspice timed out.'), 60000);
    worker.postMessage({netlist, mode});
  }
  worker.onerror = () => {
    if (worker === spiceWorker) stopSpice('The ngspice worker could not start.');
  };
  worker.onmessage = ({data}) => {
    if (worker !== spiceWorker) return;
    try {
      if (data.error) throw new Error(data.error);
      onPoint(data, jobs[index]);
      index++;
      if (index < jobs.length) {
        next();
        return;
      }
      stopSpice(completeMessage);
      onComplete();
    } catch (error) {
      const label = jobs[index]?.label;
      stopSpice((label ? label + ': ' : '') + error.message);
    }
    const diagnostics = byId('spice-diagnostics');
    diagnostics.querySelector('pre').textContent = data.log.join('\n');
    diagnostics.hidden = !data.log.length;
  };
  next();
}

function runSpice(decks, mode, levels = []) {
  const waveforms = [];
  const stem = sourceName.replace(/\.schematic$/i, '');
  let result;
  const jobs = decks.map((netlist, index) => ({
    netlist, mode, label: levels.length ? levels[index] + ' V peak' : '',
  }));
  runSpiceJobs(jobs, (data) => {
    result = data;
    if (levels.length) waveforms.push(data.waveform);
  }, () => {
    const container = byId('spice-results');
    if (levels.length) {
      showSweepResults(container, waveforms, {
        saveCsv: (csv) => download(csv, 'text/csv', stem + '-amplitude-sweep.csv'),
        saveDeck: (point) => download(decks[point], 'text/plain', stem + '-' + levels[point] + 'V.cir'),
      });
    } else if (result.mode === 'setup-tran') {
      const key = transientReferenceKey(decks[0]);
      const reference = spiceTransientReference?.key === key ? spiceTransientReference.gain : null;
      showTransientResult(container, result.waveform, reference, (gain) => {
        spiceTransientReference = {key, gain};
      });
    } else showSpiceResult(result);
  }, levels.length ? 'Sweep complete · ' + decks.length + ' points.' : 'Simulation complete.');
}

function displayKnobResults(container, metadata, groups, view, hostedUrl) {
  const stem = metadata.drawing.replace(/\.schematic$/i, '').replace(/[<>:"/\\|?*]/g, '-');
  showKnobResults(container, groups, {
    metadata, view,
    shareLink: hostedUrl ? (selection) => shareKnobUrl(location.href, hostedUrl, selection) : undefined,
    saveCsv: (csv, suffix) => download(csv, 'text/csv', stem + '-' + suffix + '.csv'),
    saveResults: (selection) =>
      download(saveKnobResults(metadata, groups, selection), 'application/json', stem + '.knob-results.json'),
  });
}

const knobResultsDialog = byId('knob-results-dialog');
byId('open-knob-results').onclick = () => knobResultsDialog.showModal();
let knobResultsRequest = 0;
let hostedResultsRequest;
byId('knob-results-file').onchange = async (event) => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  const ticket = ++knobResultsRequest;
  hostedResultsRequest?.abort();
  const status = byId('knob-results-status');
  try {
    if (file.size > knobResultsMaxBytes) throw new Error('The results file exceeds 24 MiB.');
    const {metadata, groups, view} = readKnobResults(await file.text());
    if (ticket !== knobResultsRequest) return;
    displayKnobResults(byId('knob-archive-results'), metadata, groups, view);
    const count = groups.reduce((total, group) => total + group.waveforms.length, 0);
    status.textContent = 'Opened ' + file.name + ' · ' + count + ' amplitude points.';
  } catch (error) {
    if (ticket === knobResultsRequest) status.textContent = 'Could not open results. ' + error.message;
  }
};
knobResultsDialog.addEventListener('close', () => {
  ++knobResultsRequest;
  hostedResultsRequest?.abort();
});

async function openLinkedKnobResults() {
  const params = new URL(location.href).searchParams;
  const path = params.get('results');
  if (path === null) return false;
  const ticket = ++knobResultsRequest;
  const request = new AbortController();
  hostedResultsRequest = request;
  const status = byId('knob-results-status');
  knobResultsDialog.showModal();
  status.textContent = 'Loading sweep results…';
  try {
    const url = hostedResultsUrl(path, location.href);
    const text = await fetchHostedResults(url, {
      signal: request.signal, byteLimit: knobResultsMaxBytes,
      progress: (bytes) => {
        if (ticket === knobResultsRequest) {
          status.textContent = 'Loading sweep results… ' + (bytes / 1e6).toFixed(1) + ' MB';
        }
      },
    });
    if (ticket !== knobResultsRequest) return true;
    const archive = readKnobResults(text);
    const view = sharedKnobView(params, archive);
    displayKnobResults(byId('knob-archive-results'), archive.metadata, archive.groups, view, url);
    const count = archive.groups.reduce((total, group) => total + group.waveforms.length, 0);
    status.textContent = 'Opened hosted sweep · ' + count + ' amplitude points.';
  } catch (error) {
    if (ticket === knobResultsRequest) status.textContent = 'Could not open results. ' + error.message;
  }
  return true;
}

async function openLinkedContent() {
  if (!await openLinkedKnobResults()) openLinkedProject();
}

function runKnobSweep(groups, metadata) {
  const transientJob = (group, peak, coarseLast = false) => ({
    group, mode: 'setup-tran', netlist: group.deck(peak), label: group.label + ' · ' + peak + ' V peak',
    coarseLast,
  });
  const jobs = groups.flatMap((group) => [
    {group, mode: 'setup-dc', netlist: group.dcDeck, label: group.label + ' · DC bias'},
    ...group.levels.map((peak, i) => transientJob(group, peak, i === group.levels.length - 1)),
  ]);
  runSpiceJobs(jobs, (data, {group, coarseLast}) => {
    if (data.mode === 'setup-dc') {
      group.dc = data;
      return;
    }
    group.waveforms.push(data.waveform);
    if (coarseLast) jobs.push(...refineBracket(group.waveforms).map((peak) => transientJob(group, peak)));
  }, () => {
    for (const group of groups) group.waveforms.sort((a, b) => a.peak - b.peak);
    displayKnobResults(byId('spice-results'), metadata, groups);
  }, 'Knob sweep complete · ' + groups.length + ' settings.');
}
byId('stop-spice').onclick = () => stopSpice('Simulation cancelled.');
spiceDialog.addEventListener('close', () => stopSpice());

function showSpiceResult(result) {
  const container = byId('spice-results');
  if (result.mode === 'dc' || result.mode === 'setup-dc') {
    const table = document.createElement('table');
    const caption = table.createCaption();
    caption.textContent = 'DC operating point';
    if (result.mode === 'dc') {
      for (const role of npnRoles) addResultRow(table, role + ' voltage', result.values[role].toFixed(6) + ' V');
      addResultRow(table, 'collector current', (result.values.current * 1000).toFixed(5) + ' mA');
    } else {
      for (const {label, voltage} of result.probes) addResultRow(table, label, voltage.toFixed(6) + ' V');
      addResultRow(table, 'Supply rail current', (result.supplyCurrent * 1000).toFixed(5) + ' mA');
    }
    container.append(table);
    return;
  }

  const {frequencies, magnitude, cutoff} = result;
  const summary = document.createElement('p');
  summary.textContent = cutoff === null ? 'No −3 dB crossing in this sweep.' :
    '−3 dB cutoff relative to sweep start: ' + cutoff.toFixed(2) + ' Hz';
  const plot = svg('svg', {viewBox: '0 0 450 205', role: 'img', 'aria-label': 'AC gain in decibels versus logarithmic frequency in hertz'});
  const gains = magnitude.map((v) => 20 * Math.log10(Math.max(v, 1e-12)));
  const top = Math.ceil(Math.max(...gains) / 10) * 10;
  const bottom = Math.min(top - 10, Math.floor(Math.min(...gains) / 10) * 10);
  const start = Math.log10(frequencies[0]), end = Math.log10(frequencies.at(-1));
  const x = (f) => 55 + 380 * (Math.log10(f) - start) / (end - start);
  const y = (g) => 18 + 145 * (top - g) / (top - bottom);
  plot.append(svg('path', {d: 'M55 18V163H435', fill: 'none', stroke: 'currentColor'}));
  for (const gain of [top, (top + bottom) / 2, bottom]) {
    plot.append(svg('text', {x: 49, y: y(gain) + 4, 'text-anchor': 'end', fill: 'currentColor', 'font-size': 11}, gain + ' dB'));
  }
  for (let decade = Math.ceil(start); decade <= end; decade++) {
    const f = 10 ** decade;
    plot.append(svg('text', {x: x(f), y: 182, 'text-anchor': 'middle', fill: 'currentColor', 'font-size': 10},
      f >= 1000 ? f / 1000 + 'k' : String(f)));
  }
  plot.append(svg('text', {x: 245, y: 200, 'text-anchor': 'middle', fill: 'currentColor', 'font-size': 11}, 'Frequency (Hz)'));
  plot.append(svg('polyline', {points: gains.map((gain, i) => x(frequencies[i]) + ',' + y(gain)).join(' '),
    fill: 'none', stroke: 'currentColor', 'stroke-width': 2}));
  if (result.mode === 'ac') container.append(summary);
  container.append(plot);
}

function addResultRow(table, label, value) {
  const row = table.insertRow();
  const heading = document.createElement('th');
  heading.scope = 'row';
  heading.textContent = label;
  row.append(heading);
  row.insertCell().textContent = value;
}

byId('fit').onclick = fit;
byId('undo').onclick = () => travel(undo, redo, 'Undid edit.');
byId('redo').onclick = () => travel(redo, undo, 'Redid edit.');
function editProperties(changes, layout, name) {
  if (!doc || gesture || !selection.components.length) return;
  try { commit(updateProperties(doc, selection.components, changes, layout, name), 'Updated properties.'); }
  catch (error) { report(error.message, true); }
}

byId('inspector').onsubmit = (event) => {
  event.preventDefault();
  const multiple = selection.components.length > 1;
  const changes = [...byId('property-rows').children].map((row) => {
    const patch = { id: row.dataset.propertyId };
    for (const field of row.querySelectorAll('[data-field]')) {
      if (multiple && !field.dataset.changed) continue;
      patch[field.dataset.field] = field.type === 'checkbox' ? field.checked : field.value.trim();
    }
    return patch;
  });
  const layout = { justification: byId('block-align').value };
  if (!byId('value-size-row').hidden) layout.valueFontSize = byId('value-size').valueAsNumber;
  editProperties(changes, layout);
};
byId('reset-block').onclick = () => editProperties([], { reset: true });
byId('add-property').onclick = () => editProperties([], {}, byId('property-name').value);
byId('note-inspector').onsubmit = (event) => {
  event.preventDefault();
  const note = pickedNote();
  if (!note || gesture) return;
  try {
    commit(updateNote(doc, note.id, {
      text: byId('note-text').value,
      width: byId('note-width').valueAsNumber,
      justification: byId('note-align').value,
      fillColor: byId('note-fill').value.trim().toLowerCase(),
      outlineColor: byId('note-outline').value.trim().toLowerCase(),
    }), 'Updated text note.');
  } catch (error) { report(error.message, true); }
};

function copySelection(cut) {
  if (!doc || gesture || !selectionSize(selection)) return '';
  try {
    clipboard = copyFragment(doc, selection);
    if (cut) commit(deleteSelection(doc, selection), 'Cut selection.', emptySelection());
    else report('Copied selection.');
    return clipboard;
  } catch (error) {
    report(error.message, true);
    return '';
  }
}

function pasteSelection(contents) {
  if (!doc || gesture || !contents) return;
  try {
    const result = pasteFragment(doc, contents, cursor ?? [camera.x + camera.width / 2, camera.y + camera.height / 2]);
    tool = 'select';
    wireDraft = undefined;
    commit(result.doc, 'Pasted selection.', result.selection);
  } catch (error) { report(error.message, true); }
}

for (const action of ['copy', 'cut']) {
  byId(action).onclick = () => {
    const contents = copySelection(action === 'cut');
    if (contents) navigator.clipboard?.writeText(contents).catch(() => {});
  };
  window.addEventListener(action, (event) => {
    if (textTarget(event.target) || modalOpen()) return;
    const contents = copySelection(action === 'cut');
    if (!contents) return;
    event.preventDefault();
    event.clipboardData?.setData('text/plain', contents);
  });
}
byId('paste').onclick = async () => {
  if (clipboard) return pasteSelection(clipboard);
  try {
    const contents = await navigator.clipboard?.readText();
    if (contents) pasteSelection(contents);
    else report('Copy a schematic selection first.');
  } catch {
    report('Use Ctrl+V or Command+V on the canvas to paste from the system clipboard.');
  }
};
window.addEventListener('paste', (event) => {
  if (!doc || textTarget(event.target) || modalOpen()) return;
  const contents = event.clipboardData?.getData('text/plain');
  if (!contents?.includes(`"${fragmentFormat}"`)) return;
  event.preventDefault();
  pasteSelection(contents);
});

const appearanceStyles = ['standard', 'hand-drawn'];

function showAppearanceSizes() {
  const font = appearanceDraft[appearanceDraft.style];
  byId('label-size').value = font.labels;
  byId('note-size').value = font.notes;
  byId('sketch-controls').hidden = appearanceDraft.style !== 'hand-drawn';
}

function captureAppearanceSizes() {
  const labels = byId('label-size').valueAsNumber, notes = byId('note-size').valueAsNumber;
  if (![labels, notes].every((value) => Number.isInteger(value) && value >= 1 && value <= 72)) {
    report('Use whole-number label and note sizes from 1 to 72.', true);
    return false;
  }
  Object.assign(appearanceDraft[appearanceDraft.style], { labels, notes });
  return true;
}

for (const style of appearanceStyles) {
  const select = byId(`${style}-font`);
  const input = byId(`${style}-custom-font`);
  select.onchange = () => {
    const custom = select.value === '';
    byId(`${style}-custom-font-row`).hidden = !custom;
    input.disabled = !custom;
  };
  input.oninput = () => input.setCustomValidity('');
}

byId('appearance').onclick = () => {
  appearanceDraft = structuredClone(appearance);
  byId('drawing-style').value = appearance.style;
  byId('variation').value = appearance.variation;
  byId('strokes').value = appearance.strokes;
  byId('looseness').value = appearance.looseness;
  for (const style of appearanceStyles) {
    const select = byId(`${style}-font`);
    const input = byId(`${style}-custom-font`);
    const family = appearance[style].family;
    select.value = family;
    if (select.selectedIndex === -1) select.value = '';
    input.value = family;
    input.setCustomValidity('');
    select.onchange();
  }
  showAppearanceSizes();
  byId('appearance-dialog').showModal();
};
byId('drawing-style').onchange = () => {
  if (!captureAppearanceSizes()) {
    byId('drawing-style').value = appearanceDraft.style;
    return;
  }
  appearanceDraft.style = byId('drawing-style').value;
  showAppearanceSizes();
};
byId('cancel-appearance').onclick = () => byId('appearance-dialog').close();
byId('appearance-form').onsubmit = (event) => {
  event.preventDefault();
  if (!captureAppearanceSizes()) return;
  for (const style of appearanceStyles) {
    const custom = byId(`${style}-custom-font`);
    const family = byId(`${style}-font`).value || custom.value.trim();
    if (!/^[\p{L}\p{N} _-]{1,120}$/u.test(family)) {
      custom.setCustomValidity('Enter an installed font family name.');
      custom.reportValidity();
      return;
    }
    appearanceDraft[style].family = family;
  }
  appearanceDraft.variation = byId('variation').value;
  appearanceDraft.strokes = Number(byId('strokes').value);
  appearanceDraft.looseness = byId('looseness').valueAsNumber;
  appearance = appearanceDraft;
  byId('appearance-dialog').close();
  draw();
  try {
    localStorage.setItem(appearanceKey, JSON.stringify(appearance));
    report('Updated drawing appearance.');
  } catch { report('Updated drawing appearance for this session.', true); }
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
  if (tool === 'note') {
    if (event.detail < 2) {
      const result = addNote(doc, cursor);
      tool = 'select';
      commit(result.doc, 'Added text note.', { ...emptySelection(), notes: [result.id] });
      byId('note-text').focus();
      byId('note-text').select();
    }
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

function selectionForBox(box, base) {
  function matches({x,y,width,height}) {
    const right = x + width, bottom = y + height;
    const boxRight = box.x + box.width, boxBottom = box.y + box.height;
    const pad = 0.5;
    return box.crossing ?
      right + pad >= box.x && x - pad <= boxRight && bottom + pad >= box.y && y - pad <= boxBottom :
      x - pad >= box.x && right + pad <= boxRight && y - pad >= box.y && bottom + pad <= boxBottom;
  }
  const result = {
    components: [...artwork.querySelectorAll('[data-component]')].filter((item) => {
      const glyph = item.querySelector('[data-glyph]');
      const bounds = [...glyph.children, ...item.querySelectorAll('text')].map(worldBounds);
      return box.crossing ? bounds.some(matches) : bounds.every(matches);
    }).map((item) => Number(item.dataset.component)),
    notes: [...artwork.querySelectorAll('[data-note]')].filter((item) => matches(worldBounds(item)))
      .map((item) => Number(item.dataset.note)),
    wires: doc.wires.filter(({points}) => {
      const segments = points.slice(1).map(([x,y], i) => {
        const [a,b] = points[i];
        return { x: Math.min(a,x), y: Math.min(b,y), width: Math.abs(x-a), height: Math.abs(y-b) };
      });
      return box.crossing ? segments.some(matches) : segments.every(matches);
    }).map(({id}) => id),
  };
  return Object.fromEntries(Object.keys(result).map((key) => [key, [...new Set([...base[key], ...result[key]])]]));
}

viewport.addEventListener('pointerdown', (event) => {
  if (event.button === 2) {
    suppressPanMenu = false;
    if (event.shiftKey) return;
  }
  if (!doc || opening || gesture || !event.isPrimary || ![0, 1, 2].includes(event.button)) return;
  if (tool !== 'select' && event.button === 0) return;
  const matrix = viewport.getScreenCTM().inverse();
  const start = worldPoint(event, matrix);
  if (event.button !== 0) {
    if (event.button === 1) event.preventDefault();
    gesture = { mode: 'pan', button: event.button, pointer: event.pointerId, matrix, start, camera,
      screen: [event.clientX, event.clientY] };
    viewport.setPointerCapture(event.pointerId);
    return;
  }
  const before = selection;
  const hit = event.target.closest('.hit');
  const component = hit && doc.components.find(({id}) => id === Number(hit.dataset.component));
  const note = hit && doc.notes.find(({id}) => id === Number(hit.dataset.note));
  const segment = !component && !note && wireHit(doc, [start.x, start.y], hitTolerance());
  const type = component ? 'components' : note ? 'notes' : segment ? 'wires' : undefined;
  const id = component?.id ?? note?.id ?? segment?.wire?.id;
  const additive = event.ctrlKey || event.metaKey;
  if (type) {
    const exists = selection[type].includes(id);
    if (additive) {
      selection = { ...selection, [type]: exists ? selection[type].filter((key) => key !== id) : [...selection[type], id] };
      drawSelection();
      refresh();
      return;
    }
    if (!exists) selection = { ...emptySelection(), [type]: [id] };
  } else if (!additive) selection = emptySelection();
  const group = type && selectionSize(selection) > 1;
  const block = component && !group && hit.hasAttribute('data-label') ?
    artwork.querySelector(`[data-component="${id}"] [data-property-block]`) : undefined;
  const label = block && [Number(block.dataset.x), Number(block.dataset.y)];
  gesture = { component, note, edge: hit?.dataset?.edge, label, group, segment, matrix, start, camera,
    pointer: event.pointerId, screen: [event.clientX, event.clientY], before,
    mode: type ? 'move' : 'box', base: additive ? before : emptySelection() };
  viewport.setPointerCapture(event.pointerId);
  drawSelection();
  refresh();
});

viewport.addEventListener('pointermove', (event) => {
  if (gesture?.pointer !== event.pointerId) {
    if (doc) {
      const point = worldPoint(event);
      cursor = [point.x, point.y];
      if (tool !== 'select') drawToolOverlay();
    }
    return;
  }
  const point = worldPoint(event, gesture.matrix);
  const dx = point.x - gesture.start.x;
  const dy = point.y - gesture.start.y;
  if (gesture.mode === 'pan') {
    if (gesture.button === 2 && !gesture.moved &&
        Math.hypot(event.clientX - gesture.screen[0], event.clientY - gesture.screen[1]) < 3) return;
    gesture.moved = true;
    viewport.dataset.panning = '';
    if (gesture.button === 2) suppressPanMenu = true;
    setCamera({ ...gesture.camera, x: gesture.camera.x - dx, y: gesture.camera.y - dy });
    return;
  }
  if (!gesture.moved && Math.hypot(event.clientX - gesture.screen[0], event.clientY - gesture.screen[1]) < 3) return;
  gesture.moved = true;
  if (gesture.mode === 'box') {
    gesture.box = { x: Math.min(point.x, gesture.start.x), y: Math.min(point.y, gesture.start.y),
      width: Math.abs(dx), height: Math.abs(dy), crossing: dx < 0 };
    selection = selectionForBox(gesture.box, gesture.base);
    drawSelection();
    drawToolOverlay();
    return;
  }
  try {
    if (gesture.group) {
      const anchor = gesture.component ?? gesture.note;
      const origin = anchor ? [anchor.x,anchor.y] : [0,0];
      const target = snapPoint(doc, [origin[0]+dx, origin[1]+dy]);
      gesture.preview = transformSelection(doc, selection, 'translate', [0,0],
        target.map((value,i) => value-origin[i]));
      gesture.message = 'Moved selection.';
    } else if (gesture.label) {
      const [x,y] = snapPoint({ grid: { spacing: 2 } }, [gesture.label[0]+dx, gesture.label[1]+dy]);
      const part = gesture.component;
      gesture.preview = { ...doc, components: doc.components.map((item) => item.id === part.id ?
        { ...item, propertyBlockOffset: { x: x-part.x, y: y-part.y } } : item) };
      gesture.message = 'Moved label block.';
    } else if (gesture.note) {
      const note = gesture.note;
      if (gesture.edge === 'left') {
        const [edge] = snapPoint(doc, [note.x + dx, note.y]);
        const x = Math.min(edge, note.x + note.width - 20);
        gesture.preview = updateNote(doc, note.id, { x, width: note.x + note.width - x });
      } else if (gesture.edge === 'right') {
        const [edge] = snapPoint(doc, [note.x + note.width + dx, note.y]);
        gesture.preview = updateNote(doc, note.id, { width: Math.max(20, edge-note.x) });
      } else {
        const [x,y] = snapPoint(doc, [note.x+dx,note.y+dy]);
        gesture.preview = updateNote(doc, note.id, {x,y});
      }
      gesture.message = gesture.edge ? 'Resized text note.' : 'Moved text note.';
    } else if (gesture.component) {
      const part = gesture.component;
      const result = moveComponent(doc, part.id, part.x + dx, part.y + dy);
      gesture.preview = result.doc;
      const warning = result.skipped.length ? ` Left ${result.skipped.join(', ')} unconnected.` : '';
      gesture.message = `Moved component.${warning}`;
    } else {
      const { wire, segment } = gesture.segment;
      const a = wire.points[segment];
      const horizontal = axis(a, wire.points[segment + 1]) === 0;
      gesture.preview = moveWireSegment(doc, wire.id, segment, horizontal ? a[1] + dy : a[0] + dx);
      gesture.message = 'Reshaped wire.';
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
  const { preview, error, message, before, mode } = gesture;
  gesture = undefined;
  if (mode === 'pan') {
    delete viewport.dataset.panning;
    return;
  }
  if (!cancelled && preview && preview !== doc) commit(preview, message);
  else {
    if (cancelled && mode === 'box') selection = before;
    draw();
    refresh();
  }
  if (!cancelled && error) report(error, true);
}

viewport.onpointerup = (event) => finishGesture(event, false);
viewport.onpointercancel = (event) => finishGesture(event, true);
viewport.onlostpointercapture = (event) => finishGesture(event, true);
viewport.addEventListener('contextmenu', (event) => {
  if (event.button !== 2 || event.shiftKey) return;
  // Some browsers open the menu on button-down, before movement is known.
  const menuBeforeRelease = gesture?.button === 2 && (event.buttons & 2) !== 0;
  if (suppressPanMenu || menuBeforeRelease) event.preventDefault();
});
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
  drawSelection();
}, { passive: false });
window.addEventListener('resize', () => { if (doc && !gesture) fit(); });
window.addEventListener('keydown', (event) => {
  if (!doc || modalOpen()) return;
  const key = event.key.toLowerCase();
  if (key === 'escape' && gesture) {
    finishGesture({ pointerId: gesture.pointer }, true);
    return;
  }
  if (!event.ctrlKey && !event.metaKey) {
    if (key === 'escape' && textTarget(event.target)) {
      event.target.blur();
      refresh();
    } else if (textTarget(event.target)) return;
    else if (key === 'escape') selectTool('select');
    else if (key === 'w') selectTool('wire');
    else if (key === 't') selectTool('note');
    else if (key === 'f2' && selection.components.length === 1) {
      event.preventDefault();
      byId('reference')?.focus();
      byId('reference')?.select();
    }
    else if (key === 'delete') byId('delete').click();
    else if (key === 'r') applyTransform(event.shiftKey ? 'counterclockwise' : 'clockwise');
    else if (key === 'h') applyTransform('horizontal');
    else if (key === 'v') applyTransform('vertical');
    return;
  }
  if (key === 's') {
    event.preventDefault();
    saveProject();
  } else if (key === 'enter' && event.target === byId('note-text')) {
    event.preventDefault();
    byId('note-inspector').requestSubmit();
  } else if (['z', 'y'].includes(key) && !textTarget(event.target)) {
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
        void openLinkedContent();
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
void symbolsWorkflow.reload().catch((error)=>report(error.message,true));


function updateLinkedSetup() {
  const active = Boolean(linkedSetup && setupModes.includes(spiceAnalysis.value));
  const status = byId('hosted-setup-status');
  const share = byId('setup-share');
  status.hidden = share.hidden = !active;
  if (spiceWorker) return;
  const run = byId('run-spice');
  run.disabled = active;
  if (!active) return;
  try {
    const {setup, modelTexts} = spiceSetupEditor.current({preflight: true});
    validateSetupTerminals(doc, setup);
    const {missing, ambiguous, mismatch, overridden} = spiceSetupEditor.modelReadiness();
    if (missing.length || ambiguous.length || mismatch.length) {
      status.textContent = [
        missing.length ? 'Attach local model files for ' + missing.join(', ') + '.' : '',
        ambiguous.length ? 'Choose a saved model file for ' + ambiguous.join(', ') + '.' : '',
        mismatch.length ? 'Fingerprint mismatch for ' + mismatch.join(', ') + '. Attach the verified file or choose an alternative.' : '',
      ].filter(Boolean).join(' ');
      return;
    }
    exportMappedSpice(doc, setup, modelTexts, 'dc');
    status.textContent = overridden.length ?
      'Using an unverified version of ' + overridden.join(', ') + ' for this session.' :
      'Drawing and model bindings ready. Choose Run in browser.';
    run.disabled = false;
  } catch (error) {
    status.textContent = error.message;
  }
}

byId('copy-setup-link').onclick = async () => {
  const url = new URL('.', location.href);
  url.searchParams.set('file', linkedSetup.drawing);
  url.searchParams.set('setup', linkedSetup.setup);
  url.searchParams.set('analysis', spiceAnalysis.value);
  const field = byId('setup-link');
  field.hidden = false;
  field.value = url.href;
  const status = byId('setup-share-status');
  try {
    await navigator.clipboard.writeText(field.value);
    status.textContent = 'Published setup link copied.';
  } catch {
    field.select();
    status.textContent = 'Published setup link selected for copying.';
  }
};

function linkedSetupAsset(path, extension) {
  const app = new URL('.', location.href);
  const url = new URL(path, app);
  if (url.origin !== app.origin || !['http:', 'https:'].includes(url.protocol) ||
      url.username || url.password || !url.pathname.startsWith(app.pathname) ||
      !url.pathname.endsWith(extension) || url.search || url.hash) {
    throw new Error('Use a same-site ' + extension + ' file for a runnable setup link.');
  }
  return url;
}

async function openLinkedProject() {
  const params = new URL(location.href).searchParams;
  const source = params.get('file');
  const setupPath = params.get('setup');
  if (source === null) {
    if (setupPath !== null) report('The setup link requires a drawing file.', true);
    return;
  }
  let url, setupUrl;
  try {
    if (setupPath !== null) {
      url = linkedSetupAsset(source, '.schematic');
      setupUrl = linkedSetupAsset(setupPath, '.spice.json');
    } else {
      url = new URL(source);
      if (url.protocol !== 'https:' || url.username || url.password) {
        throw new Error('The file link must be an absolute HTTPS URL without credentials.');
      }
    }
  } catch (error) {
    report(error.message, true);
    return;
  }

  const basename = url.pathname.split('/').pop();
  let name = basename || 'linked.schematic';
  try { name = decodeURIComponent(name); } catch { /* Keep the encoded filename. */ }
  const opened = await openProject(async () => {
    let response;
    try {
      response = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer',
        redirect: setupUrl ? 'error' : 'follow' });
    } catch {
      throw new Error('The file could not be reached. The host must allow SchematicWeb to read it.');
    }
    if (!response.ok) throw new Error(`The file host returned HTTP ${response.status}.`);
    return response.text();
  }, name);
  if (!opened || !setupUrl) return;

  const drawing = doc;
  try {
    const response = await fetch(setupUrl, {credentials: 'omit', redirect: 'error'});
    if (!response.ok) throw new Error('The setup host returned HTTP ' + response.status + '.');
    const text = (await response.text()).replace(/^\uFEFF/, '');
    if (doc !== drawing) return;
    const analysis = params.get('analysis') ?? 'setup-dc';
    if (!setupModes.includes(analysis)) throw new Error('Invalid linked analysis.');
    const value = JSON.parse(text);
    spiceSetupEditor.loadHosted(value, JSON.stringify([url.href, setupUrl.href]));
    const base = new URL('.', location.href);
    linkedSetup = {
      drawing: url.pathname.slice(base.pathname.length),
      setup: setupUrl.pathname.slice(base.pathname.length),
      analysis,
    };
    byId('setup-link').hidden = true;
    byId('setup-share-status').textContent = '';
    openSpiceDialog(analysis);
  } catch (error) {
    if (doc === drawing) report('Could not open linked setup. ' + error.message, true);
  }
}

if (!recovery.open) void openLinkedContent();
