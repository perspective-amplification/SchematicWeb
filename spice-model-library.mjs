// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 Oliver Gardiner

import { readModels } from './mapped-spice.mjs';

function openLibrary() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('schematicweb-spice-models', 2);
    request.onupgradeneeded = ({oldVersion}) => {
      if (oldVersion < 1) request.result.createObjectStore('files', {keyPath: 'id'});
      request.result.createObjectStore('preferences');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function transaction(mode, operation, store = 'files') {
  const db = await openLibrary();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(store, mode);
      const request = operation(tx.objectStore(store));
      tx.oncomplete = () => resolve(request?.result);
      tx.onabort = () => reject(tx.error || new Error('Model library transaction aborted.'));
    });
  } finally {
    db.close();
  }
}

export const listModelFiles = () => transaction('readonly', (store) => store.getAll());

export function writeModelFiles(files, removeId) {
  return transaction('readwrite', (store) => {
    if (removeId) store.delete(removeId);
    for (const file of files) store.put(file);
  });
}

const folderPreference = (name, setupKey) => setupKey ? [name, setupKey] : name;

export const readModelFolder = (setupKey) =>
  transaction('readonly', (store) => store.get(folderPreference('model-folder', setupKey)), 'preferences');

export const writeModelFolder = (handle, setupKey) => transaction('readwrite', (store) => {
  const key = folderPreference('model-folder', setupKey);
  return handle ? store.put(handle, key) : store.delete(key);
}, 'preferences');

export const readAutoRescan = (setupKey) =>
  transaction('readonly', (store) => store.get(folderPreference('auto-rescan', setupKey)), 'preferences');

export const writeAutoRescan = (enabled, setupKey) =>
  transaction('readwrite', (store) => store.put(enabled, folderPreference('auto-rescan', setupKey)), 'preferences');

export function listModelFolders() {
  return transaction('readonly', (store) => {
    const preferences = new Map();
    const result = [];
    const cursor = store.openCursor();
    cursor.onsuccess = () => {
      const item = cursor.result;
      if (!item) {
        for (const [setupKey, entry] of preferences) {
          if (entry.folder) result.push({setupKey, folder: entry.folder, autoRescan: entry.autoRescan === true});
        }
        return;
      }
      if (Array.isArray(item.key)) {
        const [name, setupKey] = item.key;
        const entry = preferences.get(setupKey) ?? {};
        if (name === 'model-folder') entry.folder = item.value;
        if (name === 'auto-rescan') entry.autoRescan = item.value;
        preferences.set(setupKey, entry);
      }
      item.continue();
    };
    return {result};
  }, 'preferences');
}

const backupFormat = 'schematicweb-spice-model-library';

export function modelLibraryBackup(files) {
  return JSON.stringify({
    format: backupFormat, version: 1,
    files: files.map(({id, filename, text}) => ({id, filename, text})),
  }) + '\n';
}

export async function readModelLibraryBackup(text) {
  const backup = JSON.parse(text.replace(/^\uFEFF/, ''));
  if (backup?.format !== backupFormat || backup.version !== 1 || !Array.isArray(backup.files)) {
    throw new Error('Expected a version 1 SchematicWeb model library backup.');
  }
  const files = new Map();
  for (const entry of backup.files) {
    const {id, filename, text: modelText} = entry ?? {};
    if (typeof filename !== 'string' || !filename.trim() || typeof modelText !== 'string' ||
        typeof id !== 'string' || !/^[0-9a-f]{64}$/.test(id)) {
      throw new Error('Invalid model file entry in the backup.');
    }
    const record = await modelFileRecord(filename, modelText);
    if (record.id !== id) throw new Error('Fingerprint mismatch for ' + filename + '.');
    if (!files.has(id)) files.set(id, record);
  }
  return [...files.values()];
}

export async function restoreModelLibraryBackup(text) {
  const files = await readModelLibraryBackup(text);
  let added = 0;
  await transaction('readwrite', (store) => {
    for (const file of files) {
      const lookup = store.getKey(file.id);
      lookup.onsuccess = () => {
        if (lookup.result === undefined) {
          store.add(file);
          added++;
        }
      };
    }
  });
  return {added, existing: files.length - added};
}

export async function modelFileRecord(filename, text) {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const id = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
  return {id, filename, text, declarations: [...readModels([text]).values()].map(({key, type}) => ({key, type}))};
}

export function resolveModelFiles(saved, session, preferences, types, pins = {}, overrides = new Map()) {
  const candidates = new Map();
  for (const file of [...saved, ...session]) {
    for (const [key, model] of readModels([file.text])) {
      if (file.modelKey && key !== file.modelKey) continue;
      if (types.has(key) && types.get(key) !== model.type) continue;
      if (!candidates.has(key)) candidates.set(key, new Map());
      candidates.get(key).set(file.id, {...model, file});
    }
  }
  const resolved = new Map();
  const conflicts = new Map();
  const mismatches = new Map();
  for (const [key, versions] of candidates) {
    const items = [...versions.values()];
    const pin = Object.hasOwn(pins, key) ? pins[key] : undefined;
    if (pin) {
      const selected = versions.get(pin) ?? versions.get(overrides.get(key));
      if (selected) resolved.set(key, selected);
      else mismatches.set(key, items);
      continue;
    }
    const selected = versions.get(preferences.get(key)) ?? items.find(({file}) => session.includes(file));
    const unique = [...new Map(items.map((item) => [item.lines.join('\n'), item])).values()];
    if (selected || unique.length === 1) resolved.set(key, selected || unique[0]);
    else conflicts.set(key, unique);
  }
  return {resolved, conflicts, mismatches};
}
