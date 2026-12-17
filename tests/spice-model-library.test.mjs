// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 Oliver Gardiner

import assert from 'node:assert/strict';
import test from 'node:test';
import { modelFileRecord, resolveModelFiles } from '../spice-model-library.mjs';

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
  const override = resolveModelFiles(both, [a.text], new Map(), types);
  assert.match(override.resolved.get('qtest').lines[0], /BF=100/);
  assert.equal(override.conflicts.size, 0);
  assert.equal((await make('copy.lib', a.text)).id, a.id);
});
