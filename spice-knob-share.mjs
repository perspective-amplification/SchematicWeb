// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 Oliver Gardiner

export function hostedResultsUrl(path, appUrl) {
  const app = new URL('.', appUrl);
  const url = new URL(path, app);
  if (url.origin !== app.origin || !['https:', 'http:'].includes(url.protocol) ||
      url.username || url.password || !url.pathname.startsWith(app.pathname) ||
      !url.pathname.endsWith('.knob-results.json') || url.search || url.hash) {
    throw new Error('Use a hosted .knob-results.json file from this SchematicWeb site.');
  }
  return url;
}

export function sharedKnobView(params, archive) {
  const encoded = params.get('view');
  if (encoded === null) return archive.view;
  const match = /^(\d+):(\d+):(\d+(?:,\d+)*)?$/.exec(encoded);
  if (!match) throw new Error('The shared plot selection is invalid.');
  const caseIndex = Number(match[1]), pointIndex = Number(match[2]);
  const visible = match[3] ? match[3].split(',').map(Number) : [];
  if (!archive.groups[caseIndex]?.waveforms[pointIndex] ||
      visible.some((index) => !archive.groups[index]) || new Set(visible).size !== visible.length) {
    throw new Error('The shared plot selection is outside this sweep.');
  }
  return {caseIndex, pointIndex, visible};
}

export function shareKnobUrl(appUrl, resultsUrl, view) {
  const url = new URL('.', appUrl);
  url.searchParams.set('results', resultsUrl.pathname.slice(url.pathname.length));
  url.searchParams.set('view', [view.caseIndex, view.pointIndex, view.visible.join(',')].join(':'));
  return url.href;
}

export async function fetchHostedResults(url, {signal, byteLimit, progress}) {
  const response = await fetch(url, {signal, credentials: 'omit', redirect: 'error'});
  if (!response.ok) throw new Error('The results host returned HTTP ' + response.status + '.');
  if (Number(response.headers.get('Content-Length')) > byteLimit) throw new Error('The results file exceeds 24 MiB.');

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const chunks = [];
  let bytes = 0;
  try {
    for (;;) {
      const {value, done} = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > byteLimit) throw new Error('The results file exceeds 24 MiB.');
      chunks.push(decoder.decode(value, {stream: true}));
      progress(bytes);
    }
    chunks.push(decoder.decode());
    return chunks.join('');
  } finally {
    await reader.cancel().catch(() => {});
  }
}
