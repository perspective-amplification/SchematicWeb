// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 Oliver Gardiner

import { readModels } from './mapped-spice.mjs';

function openLibrary() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('schematicweb-spice-models', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('files', {keyPath: 'id'});
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function transaction(mode, operation) {
  const db = await openLibrary();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('files', mode);
      const request = operation(tx.objectStore('files'));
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

export async function modelFileRecord(filename, text) {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const id = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
  return {id, filename, text, declarations: [...readModels([text]).values()].map(({key, type}) => ({key, type}))};
}

export function resolveModelFiles(saved, session, preferences, types) {
  const candidates = new Map();
  const attached = new Map();
  for (const file of saved) {
    for (const [key, model] of readModels([file.text])) {
      if (types.has(key) && types.get(key) !== model.type) continue;
      if (!candidates.has(key)) candidates.set(key, []);
      candidates.get(key).push({...model, file});
    }
  }
  for (const text of session) {
    for (const [key, model] of readModels([text])) {
      if (!types.has(key) || types.get(key) === model.type) attached.set(key, model);
    }
  }
  const resolved = new Map(attached);
  const conflicts = new Map();
  for (const [key, items] of candidates) {
    if (resolved.has(key)) continue;
    const selected = items.find(({file}) => file.id === preferences.get(key));
    const unique = [...new Map(items.map((item) => [item.lines.join('\n'), item])).values()];
    if (selected || unique.length === 1) resolved.set(key, selected || unique[0]);
    else conflicts.set(key, unique);
  }
  return {resolved, conflicts};
}
