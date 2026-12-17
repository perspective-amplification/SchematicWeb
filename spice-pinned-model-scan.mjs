// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 Oliver Gardiner

import { AmbiguousZipModelError, isModelZip, MissingZipModelError, modelFileFromZip } from './spice-model-download.mjs';
import { modelFileRecord } from './spice-model-library.mjs';

export function validateModelPins(value) {
  if (value?.version !== 1) throw new Error('Expected a version 1 simulation setup.');
  if (value.modelPins !== undefined && (!value.modelPins || Array.isArray(value.modelPins) ||
      typeof value.modelPins !== 'object' || Object.entries(value.modelPins).some(([key, id]) =>
        !/^[a-z0-9_]+$/.test(key) || typeof id !== 'string' || !/^[0-9a-f]{64}$/.test(id)))) {
    throw new Error('Invalid model fingerprints in the simulation setup.');
  }
  return Object.entries(value.modelPins ?? {});
}

export function pinnedSource(setup, key, pin) {
  const source = setup.modelSources?.[key];
  if (source?.fingerprint !== pin || typeof source.filename !== 'string' || !source.filename.trim() ||
      typeof source.url !== 'string' || !/^https:\/\//i.test(source.url) || !URL.canParse(source.url)) return null;
  const url = new URL(source.url);
  return url.protocol === 'https:' && !url.username && !url.password ? source : null;
}

export async function readModelDirectory(handle, isCurrent = () => true) {
  const files = [];
  const skipped = [];

  async function visit(item, path) {
    if (!isCurrent()) return;
    try {
      if (item.kind === 'file') {
        files.push({file: await item.getFile(), path});
      } else {
        for await (const child of item.values()) {
          if (!isCurrent()) break;
          await visit(child, path + '/' + child.name);
        }
      }
    } catch {
      skipped.push(path + ': could not read this item.');
    }
  }

  await visit(handle, handle.name);
  return {files, skipped};
}

export async function inspectPinnedModels(files, pins, {isCurrent = () => true, onMatch, skipped, reportUnused = false}) {
  const archives = new Set(pins.map(([, , source]) => source)
    .filter((source) => source?.archive === true).map(({filename}) => filename));
  const matched = new Set();
  const issues = new Map();

  async function inspect(file, label, expectedName) {
    const entry = await modelFileRecord(file.name, await file.text());
    if (!isCurrent()) return false;
    let found = false;
    for (const [key, fingerprint, archive] of pins) {
      if (!entry.declarations.some((model) => model.key === key)) continue;
      if (expectedName && (archive?.archive !== true || archive.filename !== expectedName)) continue;
      found = true;
      if (entry.id !== fingerprint) {
        issues.set(key, 'Fingerprint mismatch for ' + label + '.');
        continue;
      }
      if (matched.has(key)) continue;
      if (await onMatch(key, fingerprint, entry, label)) matched.add(key);
    }
    return found;
  }

  for (const {file, path} of files) {
    if (!isCurrent()) return {matched, issues};
    try {
      if (isModelZip(file)) {
        let found = false;
        let reported = false;
        for (const filename of archives) {
          if (!isCurrent()) return {matched, issues};
          try {
            const model = await modelFileFromZip(file, filename);
            found = await inspect(model, path + ' (' + filename + ')', filename) || found;
          } catch (error) {
            if (error instanceof MissingZipModelError) continue;
            skipped.push(path + ' (' + filename + '): ' + error.message);
            reported = true;
            if (error instanceof AmbiguousZipModelError) {
              for (const [key, , source] of pins) {
                if (source?.archive === true && source.filename === filename) {
                  issues.set(key, path + ': ' + error.message);
                }
              }
            }
          }
        }
        if (reportUnused && !found && !reported) skipped.push(path + ': no matching pinned model was found in the ZIP.');
      } else if (!await inspect(file, path) && reportUnused) {
        skipped.push(path + ': no matching pinned model.');
      }
    } catch (error) {
      skipped.push(path + ': ' + error.message);
    }
  }
  if (!isCurrent()) return {matched, issues};
  return {matched, issues};
}
