// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 Oliver Gardiner

const downloadLimit = 8 * 1024 * 1024;
const modelLimit = 2 * 1024 * 1024;

async function readLimited(stream, limit) {
  const reader = stream.getReader();
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const {done, value} = await reader.read();
      if (done) return new Blob(chunks);
      size += value.byteLength;
      if (size > limit) throw new Error('The download or extracted model exceeds the size limit.');
      chunks.push(value);
    }
  } finally {
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export class MissingZipModelError extends Error {}
export class AmbiguousZipModelError extends Error {}

export function isModelZip(file) {
  return /\.zip$/i.test(file.name) || ['application/zip', 'application/x-zip-compressed'].includes(file.type);
}

export async function extractZipModel(bytes, filename) {
  const view = new DataView(bytes);
  const invalid = () => new Error('Unsupported or damaged ZIP archive.');
  // The directory footer may have a comment of up to 65,535 bytes.
  let footer = view.byteLength - 22;
  const earliest = Math.max(0, footer - 65535);
  while (footer >= earliest && (view.getUint32(footer, true) !== 0x06054b50 ||
      footer + 22 + view.getUint16(footer + 20, true) !== view.byteLength)) footer--;
  if (footer < earliest || view.getUint32(footer + 4, true) !== 0) throw invalid();

  const count = view.getUint16(footer + 10, true);
  const size = view.getUint32(footer + 12, true);
  const start = view.getUint32(footer + 16, true);
  if (count === 65535 || count !== view.getUint16(footer + 8, true) || start + size !== footer) throw invalid();

  let match;
  let offset = start;
  const decoder = new TextDecoder();
  for (let i = 0; i < count; i++) {
    if (offset + 46 > footer || view.getUint32(offset, true) !== 0x02014b50) throw invalid();
    const nameLength = view.getUint16(offset + 28, true);
    const next = offset + 46 + nameLength + view.getUint16(offset + 30, true) + view.getUint16(offset + 32, true);
    if (next > footer) throw invalid();
    const name = decoder.decode(new Uint8Array(bytes, offset + 46, nameLength));
    if (name.split('/').at(-1) === filename) {
      if (match !== undefined) throw new AmbiguousZipModelError('The ZIP contains multiple files named ' + filename + '.');
      match = offset;
    }
    offset = next;
  }
  if (offset !== footer) throw invalid();
  if (match === undefined) throw new MissingZipModelError('The ZIP does not contain ' + filename + '.');

  const method = view.getUint16(match + 10, true);
  const compressed = view.getUint32(match + 20, true);
  const original = view.getUint32(match + 24, true);
  const local = view.getUint32(match + 42, true);
  if ((view.getUint16(match + 8, true) & 1) || view.getUint16(match + 34, true) ||
      local + 30 > start || view.getUint32(local, true) !== 0x04034b50 ||
      view.getUint16(local + 8, true) !== method) throw invalid();
  const data = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
  if (data + compressed > start) throw invalid();
  if (original > modelLimit) throw new Error('The extracted model exceeds the size limit.');
  const payload = new Blob([new Uint8Array(bytes, data, compressed)]);
  if (method === 0 && payload.size === original) return payload;
  if (method !== 8) throw invalid();
  const extracted = await readLimited(payload.stream().pipeThrough(new DecompressionStream('deflate-raw')), original);
  if (extracted.size !== original) throw invalid();
  return extracted;
}

export async function modelFileFromZip(blob, filename) {
  if (blob.size > downloadLimit) throw new Error('The ZIP archive exceeds the size limit.');
  const model = await extractZipModel(await blob.arrayBuffer(), filename);
  return new File([model], filename);
}

export async function downloadModelFile(url, filename, archive) {
  let response;
  try {
    response = await fetch(url, {
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw new Error('The browser could not read the download. The host may block cross-origin requests.');
  }
  if (!response.ok || !response.body || new URL(response.url || url).protocol !== 'https:') {
    throw new Error('The download is unavailable.');
  }
  const blob = await readLimited(response.body, archive ? downloadLimit : modelLimit);
  return archive ? modelFileFromZip(blob, filename) : new File([blob], filename);
}
