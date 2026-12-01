import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { createTrackerBeta } from './tracker-beta.mjs';

const a = randomUUID();
const b = randomUUID();
const tracker = createTrackerBeta(new Map([[a, 'Tester A'], [b, 'Tester B']]));
const server = createServer((req, res) => tracker(req, res, req.url));
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = 'http://127.0.0.1:' + server.address().port + '/api/tracker-beta';
const send = (token, method = 'GET', data, path = '') => fetch(origin + path, {
  method, headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(data ? { 'Content-Type': 'application/json' } : {}) },
  body: data ? JSON.stringify(data) : undefined,
});
try {
  const bet = { gameId: '123', date: '2026-11-30', market: 'Spread', selection: 'Alpha -3', units: 2, odds: -110, requestId: randomUUID() };
  assert.equal((await send(undefined)).status, 401);
  assert.equal((await send(undefined, 'GET', undefined, '/export')).status, 401);
  assert.equal((await send('unknown', 'POST', bet)).status, 401);
  assert.equal((await send(a, 'POST', { ...bet, odds: -99 })).status, 400);
  const created = await send(a, 'POST', bet);
  assert.equal(created.status, 201);
  const { id } = await created.json();
  const retry = await send(a, 'POST', bet);
  assert.equal(retry.status, 200);
  assert.equal((await retry.json()).id, id);
  assert.equal((await send(a, 'POST', { ...bet, odds: -115 })).status, 409);
  assert.equal((await send(b, 'PATCH', { id, status: 'win' })).status, 404);
  assert.deepEqual((await (await send(b)).json()).bets, []);
  assert.equal((await send(b, 'POST', { ...bet, selection: '=Beta' })).status, 201);
  assert.equal((await send(a, 'PATCH', { id, status: 'push' })).status, 200);
  const pushed = (await (await send(a)).json()).performance;
  assert.deepEqual([pushed.pushes, pushed.net, pushed.roi], [1, 0, 0]);
  assert.equal((await send(a, 'PATCH', { id, status: 'win' })).status, 200);
  const aData = await (await send(a)).json();
  assert.equal(aData.bets.length, 1);
  assert.equal(aData.performance.net.toFixed(2), '1.82');
  assert.equal(aData.performance.roi.toFixed(2), '90.91');
  const aCsv = await send(a, 'GET', undefined, '/export');
  assert.equal(aCsv.headers.get('cache-control'), 'no-store');
  assert.match(await aCsv.text(), /Alpha -3/);
  const bCsv = await (await send(b, 'GET', undefined, '/export')).text();
  assert.match(bCsv, /'=Beta/);
  assert.doesNotMatch(bCsv, /Alpha/);
  assert.doesNotMatch(await (await send(a, 'GET', undefined, '/export')).text(), /Beta/);
  console.log('Passed two-user HTTP checks: authentication, isolation, duplicate submission, grading, ROI and CSV.');
} finally {
  server.close();
}
