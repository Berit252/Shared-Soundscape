import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { roomApi } from '../server/rooms.js';
import { CAPACITY, CODE, RATE, TOKEN, nextBlock } from '../src/area-model.js';
import { PRESETS } from '../src/layers.js';

const library = () => ({ id: randomBytes(16).toString('hex'), file: PRESETS[0].file });
const order = Array.from({ length: CAPACITY }, (_, n) => CAPACITY - 1 - n);

async function start(t) {
  const dir = mkdtempSync(join(tmpdir(), 'area-rooms-'));
  let api = roomApi(dir);
  const server = createServer((req, res) => api(req, res));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    server.close();
    server.closeAllConnections();
    rmSync(dir, { recursive: true, force: true });
  });
  const base = 'http://127.0.0.1:' + server.address().port + '/api/';
  const send = (path, payload) => fetch(base + path, payload && {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload)
  });
  const json = async (path, payload, code = payload ? 201 : 200) => {
    const response = await send(path, payload);
    const data = await response.json();
    assert.equal(response.status, code, data.error);
    return data;
  };
  const room = await json('rooms', {});
  assert.match(room.code, CODE);
  return { path: 'rooms/' + room.code, send, json, reopen: () => { api = roomApi(dir); } };
}

test('each front face gets a turn before a second pass through the levels', () => {
  const sounds = [];
  for (let i = 0; i < CAPACITY; i++) {
    const block = nextBlock(sounds);
    assert.ok(block >= 0 && block < CAPACITY);
    if (i < 18) assert.equal(block % 3, 2);
    sounds.push({ block });
  }
  assert.equal(new Set(sounds.map(s => s.block)).size, CAPACITY);
  assert.equal(nextBlock(sounds), null);
});

test('simultaneous contributions, retries and full rooms never overwrite a block', async t => {
  const { json, path } = await start(t);
  const post = item => json(path + '/sounds', item);
  const first = { ...library(), block: 0 };
  await Promise.all([post(first), post(first), ...Array.from({ length: 8 }, () => post(library()))]);
  assert.equal((await json(path)).sounds.length, 9);
  await json(path + '/sounds', { ...library(), block: 0 }, 409);
  await Promise.all(Array.from({ length: CAPACITY - 9 }, () => post(library())));
  await json(path + '/sounds', library(), 409);
  assert.equal((await post(first)).added.block, 0);
  const data = await json(path);
  assert.equal(new Set(data.sounds.map(s => s.block)).size, CAPACITY);
  assert.equal(data.receipts, undefined);
  const other = await json('rooms', {});
  assert.deepEqual((await json('rooms/' + other.code)).sounds, []);
});

test('event streams send the initial tower, new sounds and the saved carrier key', async t => {
  const { send, json, path } = await start(t);
  const response = await send(path + '/events');
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  const read = async () => {
    const { value } = await reader.read();
    return JSON.parse(value.split('data: ')[1]);
  };
  try {
    assert.equal((await read()).sounds.length, 0);
    await json(path + '/sounds', library());
    assert.equal((await read()).sounds.length, 1);
    const { key } = await json(path + '/share', { order, count: 1 });
    assert.equal((await read()).latest, key);
  } finally { await reader.cancel(); }
});

test('a shared carrier retains the chosen order and its audio across server restarts', async t => {
  const { send, json, path, reopen } = await start(t);
  const pcm = Buffer.alloc(RATE * 2, 23);
  const { added } = await json(path + '/sounds', {
    id: library().id, label: 'Bridge', author: ' River ', pcm: pcm.toString('base64')
  });
  assert.equal(added.author, 'River');
  assert.match(added.takeId, TOKEN);
  await json(path + '/share', { order, count: 0 }, 409);
  await json(path + '/share', { order: Array(54).fill(0), count: 1 }, 400);
  const { key } = await json(path + '/share', { order, count: 1 });
  await json(path + '/sounds', library());
  reopen();
  assert.equal((await json(path)).sounds.length, 2);
  const snapshot = await json('shared/' + key);
  assert.deepEqual(snapshot.sounds, [added]);
  assert.deepEqual(snapshot.order, order);
  assert.equal(snapshot.code, undefined);
  const recording = await send('takes/' + added.takeId + '.wav');
  assert.equal(recording.headers.get('content-type'), 'audio/wav');
  const wav = Buffer.from(await recording.arrayBuffer());
  assert.equal(wav.readUInt32LE(24), RATE);
  assert.deepEqual(wav.subarray(44), pcm);
});

test('bad uploads, unknown presets and invalid targets leave the room untouched', async t => {
  const { json, path } = await start(t);
  for (const bad of [
    { file: 'unknown' }, { file: null, pcm: 'AAAA' }, { author: 'a'.repeat(25) },
    { block: 54 }, { block: 1.5 }, { id: 'abc' }
  ]) await json(path + '/sounds', { ...library(), ...bad }, 400);
  assert.deepEqual((await json(path)).sounds, []);
});
