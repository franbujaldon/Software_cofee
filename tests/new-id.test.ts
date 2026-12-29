import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newId } from '../src/new-id.ts';
import { z } from 'zod';

test('UUID de pedidos funciona en HTTP local sin crypto.randomUUID', () => {
  const source = { getRandomValues: (bytes: Uint8Array) => crypto.getRandomValues(bytes) };
  const ids = Array.from({length: 100}, () => newId(source));
  for (const id of ids) assert.equal(z.uuidv4().safeParse(id).success, true);
  assert.equal(new Set(ids).size, ids.length);
});
