import { randomBytes, randomInt } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { PRESETS } from '../src/layers.js';
import { MAX_AUDIO_SECONDS } from '../src/audio-analysis.js';
import { CAPACITY, CODE, RATE, TOKEN, nextBlock } from '../src/area-model.js';

const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const token = () => randomBytes(16).toString('hex');
const code = () => Array.from({ length: 6 }, () => alphabet[randomInt(alphabet.length)]).join('');
const maxBytes = RATE * 2 * MAX_AUDIO_SECONDS;

function check(valid, message, status = 400) {
  if (!valid) throw Object.assign(new Error(message), { status });
}

function lanAddress() {
  const choices = Object.entries(networkInterfaces()).flatMap(([name, entries]) =>
    entries.filter(e => e.family === 'IPv4' && !e.internal && !e.address.startsWith('169.254.'))
      .map(e => ({ name, address: e.address })));
  const native = choices.filter(e => !/vethernet|vmware|virtual|vpn|tun|docker|nexgen/i.test(e.name));
  return (native.find(e => /wlan|wi-fi|wireless/i.test(e.name)) ?? native[0] ?? choices[0])?.address;
}

async function body(req) {
  check(req.headers['content-type']?.split(';')[0] === 'application/json', 'JSON required', 415);
  const limit = maxBytes * 4 / 3 + 2048;
  check(!(Number(req.headers['content-length']) > limit), 'Clip too long', 413);
  const parts = [];
  let length = 0;
  for await (const part of req) {
    length += part.length;
    check(length <= limit, 'Clip too long', 413);
    parts.push(part);
  }
  let data;
  try { data = JSON.parse(Buffer.concat(parts).toString()); } catch { /* checked below */ }
  check(data && typeof data === 'object' && !Array.isArray(data), 'Invalid request');
  return data;
}

// Only accept bounded mono PCM. The server supplies every filename and WAV header.
function wave(encoded) {
  check(typeof encoded === 'string' && /^[a-zA-Z0-9+/]+={0,2}$/.test(encoded), 'Invalid audio');
  const pcm = Buffer.from(encoded, 'base64');
  check(pcm.length >= RATE * 2 * .12 && pcm.length <= maxBytes && pcm.length % 2 === 0,
    'Use a recording between 0.12 and 15 seconds');
  const header = Buffer.alloc(44);
  header.write('RIFF');
  header.writeUInt32LE(pcm.length + 36, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(RATE, 24);
  header.writeUInt32LE(2 * RATE, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

function clean(value, length) {
  check(typeof value === 'string' && value.length <= length, 'Invalid name');
  return value.replace(/[\u0000-\u001f\u007f]/g, '').trim();
}

function contribute(dir, room, input) {
  check(typeof input.id === 'string' && TOKEN.test(input.id), 'Invalid submission ID');
  const duplicate = room.receipts.indexOf(input.id);
  if (duplicate !== -1) return room.sounds[duplicate];
  const wanted = input.block;
  check(wanted == null || (Number.isInteger(wanted) && wanted >= 0 && wanted < CAPACITY), 'Invalid block');
  const block = nextBlock(room.sounds, wanted);
  check(block !== null, 'Tower full. Start a new room.', 409);
  check(wanted == null || block === wanted, 'This block was taken. Choose another.', 409);
  const sound = { author: clean(input.author ?? '', 24), block };
  if (input.file) {
    const preset = PRESETS.find(p => p.file === input.file);
    check(preset, 'Unknown library sound');
    sound.file = preset.file;
    sound.label = preset.label;
  } else {
    sound.label = clean(input.label ?? '', 44) || 'Field recording';
    sound.takeId = token();
    writeFileSync(join(dir, sound.takeId + '.wav'), wave(input.pcm), { flag: 'wx' });
  }
  room.receipts.push(input.id);
  room.sounds.push(sound);
  return sound;
}

function publicRoom({ code, sounds, latest }) {
  return { code, sounds, latest };
}

export function roomApi(dir) {
  const streams = new Map();
  const file = id => join(dir, id + '.json');
  const read = id => {
    check(existsSync(file(id)), 'Room or carrier not found', 404);
    return JSON.parse(readFileSync(file(id), 'utf8'));
  };
  const store = (id, value) => {
    writeFileSync(file(id) + '.tmp', JSON.stringify(value));
    renameSync(file(id) + '.tmp', file(id));
  };
  const event = room => 'data: ' + JSON.stringify(publicRoom(room)) + '\n\n';
  const subscribe = (res, room) => {
    const group = streams.get(room.code) ?? new Set();
    streams.set(room.code, group);
    group.add(res);
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'X-Accel-Buffering': 'no' });
    res.write('retry: 2000\n' + event(room));
    const timer = setInterval(() => res.write(': heartbeat\n\n'), 15000);
    res.on('close', () => {
      clearInterval(timer);
      group.delete(res);
      if (!group.size) streams.delete(room.code);
    });
  };

  return async (req, res, next) => {
    if (!req.url.startsWith('/api/')) return next();
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const json = (value, status = 200) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(value));
    };
    try {
      const [, , type, id, action, ...extra] = req.url.split('?')[0].split('/');
      check(!extra.length, 'Not found', 404);
      const post = req.method === 'POST';
      check(post || req.method === 'GET', 'Method not allowed', 405);
      if (post && req.headers.origin) {
        check(new URL(req.headers.origin).host === req.headers.host, 'Different origin', 403);
      }
      const input = post ? await body(req) : null;
      if (type === 'takes' && !post && !action && /^[a-f0-9]{32}\.wav$/.test(id)) {
        const path = join(dir, id);
        check(existsSync(path), 'Missing recording', 404);
        res.setHeader('Content-Type', 'audio/wav');
        return res.end(readFileSync(path));
      }
      if (type === 'shared' && !post && !action && TOKEN.test(id)) {
        return json({ ...read(id), lan: lanAddress() });
      }
      check(type === 'rooms', 'Not found', 404);
      if (post && !id && !action) {
        mkdirSync(dir, { recursive: true });
        let name;
        do { name = code(); } while (existsSync(file(name)));
        const room = { code: name, sounds: [], receipts: [] };
        store(name, room);
        return json({ ...publicRoom(room), lan: lanAddress() }, 201);
      }
      check(CODE.test(id), 'Invalid room code', 404);
      // Finish reading the upload before loading the room. Allocation and
      // atomic metadata replacement happen in one turn of the Node event loop.
      const room = read(id);
      if (!post && !action) return json({ ...publicRoom(room), lan: lanAddress() });
      if (!post && action === 'events') return subscribe(res, room);
      check(post && ['sounds', 'share'].includes(action), 'Not found', 404);
      let result;
      if (action === 'sounds') {
        const added = contribute(dir, room, input);
        result = { ...publicRoom(room), added };
      } else {
        const { order, count } = input;
        check(Array.isArray(order) && order.length === CAPACITY && new Set(order).size === CAPACITY &&
          order.every(n => Number.isInteger(n) && n >= 0 && n < CAPACITY), 'Invalid layout');
        check(count === room.sounds.length, 'A sound just arrived. Save again to include it.', 409);
        const saved = { order, sounds: room.sounds };
        const key = token();
        store(key, saved);
        room.latest = key;
        result = { key };
      }
      store(id, room);
      for (const client of streams.get(id) ?? []) client.write(event(room));
      return json(result, 201);
    } catch (error) {
      if (!error.status) console.error(error);
      json({ error: error.status ? error.message : 'Unable to store the room' }, error.status ?? 500);
    }
  };
}
