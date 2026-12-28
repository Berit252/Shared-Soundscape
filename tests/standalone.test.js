import test from 'node:test';
import assert from 'node:assert/strict';
import { CAPACITY } from '../src/area-model.js';
import { PRESETS } from '../src/layers.js';
import { addLocalSound, packCarrier, unpackCarrier } from '../src/standalone.js';

const order = Array.from({ length: CAPACITY }, (_, i) => CAPACITY - i - 1);

test('Pages links reproduce a full tower in the chosen order without names', () => {
  let sounds = [];
  for (let block = 0; block < CAPACITY; block++) {
    const preset = PRESETS[block % PRESETS.length];
    sounds = addLocalSound(sounds, { block, author: 'Private', preset }).sounds;
  }
  assert.throws(() => addLocalSound(sounds, { preset: PRESETS[0] }), /full/);
  const key = packCarrier(order, sounds);
  assert.match(key, /^[a-zA-Z0-9_-]+$/);
  assert.deepEqual(unpackCarrier(key), { order, sounds: sounds.map(({ author, ...sound }) => sound) });
});

test('recordings stay playable locally without being serialized into Pages links', () => {
  const clip = {};
  const { sounds, added } = addLocalSound([], { clip, author: 'Guest', label: 'My clip' });
  assert.equal(added.local, clip);
  assert.throws(() => addLocalSound(sounds, { block: added.block }), /taken/);
  assert.equal(packCarrier(order, sounds), packCarrier(order, []));
  const mixed = addLocalSound(sounds, { preset: PRESETS[0] });
  assert.notEqual(mixed.added.block, added.block);
  assert.equal(unpackCarrier(packCarrier(order, mixed.sounds)).sounds.length, 1);
});

test('invalid Pages links cannot select unknown sounds or duplicate blocks', () => {
  const key = packCarrier(order, []);
  for (const bad of ['', key.slice(1), key + 'A', 'v1-' + 'A'.repeat(CAPACITY * 2),
    'v1-_' + key.slice(4), key.slice(0, -1) + '_', key.slice(0, -1) + '.']) {
    assert.throws(() => unpackCarrier(bad), /Invalid carrier link/);
  }
});
