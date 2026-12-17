// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 Oliver Gardiner

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { extractZipModel } from '../spice-model-download.mjs';

// Deflated ZIP containing a model, a readme and a duplicate basename in two folders.
const fixture = 'UEsDBBQAAAAIAMdzkV3uQOUFCQAAAAcAAAAPAAAAZG9jcy9SRUFETUUudHh0S8usKCktSgUAUEsDBBQAAAAIAMdzkV04Z5IdIAAAAB4AAAAQAAAAbW9kZWxzL1RMMDcyLjMwMdMLDnVy9g5RCPExMDdSMFQwUjBWMFEw5dJz9XMJ5gIAUEsDBBQAAAAIAMdzkV04Z5IdIAAAAB4AAAAPAAAAb3RoZXIvVEwwNzIuMzAx0wsOdXL2DlEI8TEwN1IwVDBSMFYwUTDl0nP1cwnmAgBQSwMEFAAAAAgAx3ORXcf/XS8SAAAAEAAAABAAAABtb2RlbHMvZXhhY3QubGli0/P1d3H1UQhxDQ5R8Avw4wIAUEsBAhQAFAAAAAgAx3ORXe5A5QUJAAAABwAAAA8AAAAAAAAAAAAAAIABAAAAAGRvY3MvUkVBRE1FLnR4dFBLAQIUABQAAAAIAMdzkV04Z5IdIAAAAB4AAAAQAAAAAAAAAAAAAACAATYAAABtb2RlbHMvVEwwNzIuMzAxUEsBAhQAFAAAAAgAx3ORXThnkh0gAAAAHgAAAA8AAAAAAAAAAAAAAIABhAAAAG90aGVyL1RMMDcyLjMwMVBLAQIUABQAAAAIAMdzkV3H/10vEgAAABAAAAAQAAAAAAAAAAAAAACAAdEAAABtb2RlbHMvZXhhY3QubGliUEsFBgAAAAAEAAQA9gAAABEBAAAAAA==';
const zipBytes = () => Uint8Array.from(Buffer.from(fixture, 'base64')).buffer;

test('ZIP model extraction finds the expected filename inside a folder', async () => {
  assert.equal(await (await extractZipModel(zipBytes(), 'exact.lib')).text(), '.MODEL TEST NPN\n');
});

test('ZIP model extraction rejects absent and ambiguous files and malformed archives', async () => {
  await assert.rejects(extractZipModel(zipBytes(), 'unknown.lib'), /does not contain/);
  await assert.rejects(extractZipModel(zipBytes(), 'TL072.301'), /multiple files/);
  await assert.rejects(extractZipModel(zipBytes().slice(0, -1), 'exact.lib'), /damaged ZIP/);
});
