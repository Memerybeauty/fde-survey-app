import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';

export const adminPassword = randomUUID();

export async function login(origin) {
  const res = await fetch(origin + '/api/admin/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: adminPassword })
  });
  assert.equal(res.status, 200);
  return res.headers.get('set-cookie').split(';')[0];
}
