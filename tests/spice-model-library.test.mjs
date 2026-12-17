// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 Oliver Gardiner

import assert from 'node:assert/strict';
import test from 'node:test';
import { modelFileRecord, modelLibraryBackup, readModelLibraryBackup, resolveModelFiles } from '../spice-model-library.mjs';

test('saved models resolve by type and require an explicit choice for differing versions', async () => {
  const make = (name, text) => modelFileRecord(name, text);
  const a = await make('first.lib', '.model QTest NPN(BF=100)');
  const b = await make('second.lib', '.model QTest NPN(BF=200)');
  const wrongType = await make('other.lib', '.model QTest PNP(BF=300)');
  const types = new Map([['qtest', 'npn']]);
  const both = [a, b, wrongType];
  const ambiguous = resolveModelFiles(both, [], new Map(), types);
  assert.equal(ambiguous.resolved.size, 0);
  assert.deepEqual(ambiguous.conflicts.get('qtest').map(({file}) => file.filename), ['first.lib', 'second.lib']);
  assert.equal(resolveModelFiles(both, [], new Map([['qtest', b.id]]), types).resolved.get('qtest').file.id, b.id);
  const override = resolveModelFiles(both, [a], new Map(), types);
  assert.match(override.resolved.get('qtest').lines[0], /BF=100/);
  assert.equal(override.conflicts.size, 0);
  assert.equal((await make('copy.lib', a.text)).id, a.id);
});

test('model backup preserves text, deduplicates fingerprints and rejects any damaged entry', async () => {
  const first = await modelFileRecord('first.lib', '* original text\n.model QTest NPN(BF=100)\n');
  const second = await modelFileRecord('second.lib', '.model QTest NPN(BF=200)');
  const backup = modelLibraryBackup([first, second, {...first, filename: 'duplicate.lib'}]);
  assert.deepEqual(await readModelLibraryBackup(backup), [first, second]);
  const altered = JSON.parse(backup);
  altered.files[1].text += '\n* modified';
  await assert.rejects(readModelLibraryBackup(JSON.stringify(altered)), /Fingerprint mismatch for second.lib/);
  altered.version = 2;
  await assert.rejects(readModelLibraryBackup(JSON.stringify(altered)), /version 1/);
});

test('a pinned fingerprint wins over preferences and mismatches require a session override', async () => {
  const exact = await modelFileRecord('verified.lib', '.model QTest NPN(BF=100)');
  const other = await modelFileRecord('new.lib', '.model QTest NPN(BF=200)');
  const types = new Map([['qtest', 'npn']]);
  const pins = {qtest: exact.id};
  const preference = new Map([['qtest', other.id]]);
  assert.equal(resolveModelFiles([exact], [other], preference, types, pins).resolved.get('qtest').file.id, exact.id);
  const different = resolveModelFiles([other], [], preference, types, pins);
  assert.equal(different.resolved.size, 0);
  assert.equal(different.mismatches.get('qtest')[0].file.id, other.id);
  const overridden = resolveModelFiles([other], [], preference, types, pins, preference);
  assert.equal(overridden.resolved.get('qtest').file.id, other.id);
});
