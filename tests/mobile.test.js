import test from 'node:test';
import assert from 'node:assert/strict';
import { phoneLayout, phoneSamples, limitY, soundY } from '../src/mobile-layout.js';
import { playbackAt } from '../src/field-audio.js';
import { VISIBLE_TILES } from '../src/layers.js';

test('portrait samples leave space for the controls and have separate finger targets', () => {
  for (const [width, height, top, bottom] of [
    [320, 568, 88, 65], [375, 667, 99, 68], [390, 844, 146, 102],
    [430, 932, 158, 102], [768, 1024, 136, 88]
  ]) {
    const layout = phoneLayout(width, top, height - bottom);
    const samples = phoneSamples(width, layout);
    assert.equal(samples.length, VISIBLE_TILES);
    const radius = Math.max(22, layout.pitch * 0.455) + samples[0].size * 0.037;
    assert.ok(samples[0].x >= radius);
    assert.ok(samples.at(-1).x + radius <= width);
    assert.ok(layout.pitch > 2 * radius);
    assert.ok(layout.y - radius > layout.bottom);
    assert.ok(layout.y + radius < height - bottom);
    assert.ok(layout.top >= top && layout.height > height / 2);
  }
});

test('a parked block stays within reach with normal playback up high and reverse down low', () => {
  const h = 844;
  const layout = phoneLayout(390, 146, 742);
  const high = limitY(1, h, layout), low = limitY(-1, h, layout);
  assert.ok((1 - high) * h / 2 > layout.top);
  assert.ok((1 - low) * h / 2 < layout.bottom);
  const sound = (p) => playbackAt(0, soundY(p, h, layout));
  assert.deepEqual(sound(high), {mode:'straight', pan:0});
  assert.equal(sound((high + low) / 2).mode, 'straight');
  assert.equal(sound(low).mode, 'reverse');
  assert.equal(limitY(0.8, h, null), 0.8);
  assert.equal(soundY(-0.5, h, null), -0.5);
});
