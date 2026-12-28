import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { RECORDINGS } from '../src/recordings.js';
import { drawRepeat, tileDesign } from '../src/tile-patterns.js';
import { chooseWindow, playbackAt } from '../src/field-audio.js';
import { analyzeSamples } from '../src/audio-analysis.js';
import { prepareAudioWeave } from '../src/weave.js';
import { exchange, replyLevel } from '../src/stack-rules.js';

test('54 real MP3s, one source entry and a distinct audio payload per tile', () => {
  assert.equal(RECORDINGS.length, 54);
  const base = new URL('../public/field/', import.meta.url);
  const credits = readFileSync(new URL('CREDITS.md', base), 'utf8');
  const hashes = new Set();
  for (const name of RECORDINGS) {
    const clip = readFileSync(new URL(name + '.mp3', base));
    assert.equal(clip.toString('ascii', 0, 3), 'ID3');
    assert.ok(clip.length > 80000, name);
    const lines = credits.split('\n').filter((l) => l.includes('| ' + name + '.mp3 |'));
    assert.equal(lines.length, 1);
    assert.match(lines[0], /\.wav \| Project creator \|/);
    hashes.add(createHash('sha256').update(clip.subarray(4096)).digest('hex'));
  }
  assert.equal(hashes.size, 54);
});

test('the three banks each use all 18 stencils and no drawing is a recolor', () => {
  const geometry = new Set();
  for (let slot = 0; slot < 3; slot++) {
    const families = new Set();
    for (let i = 0; i < 18; i++) {
      const design = tileDesign(i * 3 + slot);
      families.add(design.family);
      const ops = [];
      const ctx = new Proxy(
        {},
        {
          get:
            (_, method) =>
            (...args) =>
              ops.push([method, ...args])
        }
      );
      drawRepeat(ctx, design);
      geometry.add(JSON.stringify(ops));
    }
    assert.equal(families.size, 18);
  }
  assert.equal(geometry.size, 54);
});

test('panning and time edits never transpose the recording', () => {
  assert.deepEqual(playbackAt(0, 0), { mode: 'straight', pan: 0 });
  assert.ok(playbackAt(-0.7, 0).pan < 0);
  assert.ok(playbackAt(0.7, 0).pan > 0);
  assert.equal(playbackAt(0.3, -0.8).mode, 'reverse');
  for (const y of [0.34, 0.35, 0.6, 0.82, 1]) {
    assert.deepEqual(playbackAt(0.4, y), { mode: 'straight', pan: 0.4 });
  }
  const source = readFileSync(new URL('../src/field-audio.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /createOscillator|playbackRate|detune/);
});

test('an uploaded take selects a contiguous active window and drives all 240 columns', () => {
  const rate = 8000;
  const samples = new Float32Array(23 * rate);
  for (let i = rate * 6; i < samples.length; i++)
    samples[i] = 0.16 * Math.sin(i * 0.123) * Math.sin(i * 0.0003);
  const { start, size } = chooseWindow(samples, rate);
  assert.ok(start >= 5.75 * rate && start <= 8 * rate);
  assert.equal(size, 15 * rate);
  const short = samples.slice(rate * 6, rate * 7);
  assert.deepEqual(chooseWindow(short, rate), { start: 0, size: rate });
  const a = analyzeSamples(short, rate, { weave: true });
  assert.equal(a.weave.length, 240);
  const data = prepareAudioWeave(a.weave);
  assert.ok(data.normalized.every((f) => Number.isFinite(f.rms) && f.mfcc.length === 13));
  assert.ok(data.normalized.some((f) => f.rms > 0.8));
});

function sampleTower() {
  return Array.from({ length: 9 }, (_, i) => {
    const layer = Math.floor(i / 3),
      k = (i % 3) - 1;
    return { slot: { id: i, layer, position: { x: layer % 2 ? k : 0, z: layer % 2 ? 0 : k } }, loose: null };
  });
}
test('a swap preserves every reservation and alternates the two sound levels', () => {
  const b = sampleTower();
  const p = (b[1].loose = { x: 0.5, y: -0.3 });
  exchange(b[1], b[5]);
  assert.equal(b[1].slot.id, 5);
  assert.equal(b[1].loose, null);
  assert.equal(b[5].loose, p);
  assert.equal(new Set(b.map((x) => x.slot.id)).size, b.length);
  assert.ok(replyLevel(0, true) < replyLevel(0, false));
  assert.ok(replyLevel(0.8, true) > replyLevel(0.8, false));
});
test('the shared tower, picker and carrier use the bundled English interface', () => {
  const base = new URL('../src/', import.meta.url);
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  for (const text of [html, ...readdirSync(base).map(f => readFileSync(new URL(f, base), 'utf8'))]) {
    assert.doesNotMatch(text, /[\p{Script=Han}]|zh-Hans/u);
  }
  const font = readFileSync(new URL('../public/fonts/bitcount-grid-double-latin.woff2', import.meta.url));
  assert.equal(font.toString('ascii', 0, 4), 'wOF2');
  for (const id of ['invite', 'tiles', 'add', 'save', 'carrier-back', 'carrier-share', 'submit-sound']) {
    assert.ok(html.includes('id="' + id + '"'), id);
  }
  assert.match(html, /Area Sound Collector/);
  assert.match(html, /Scan to join/);
  assert.match(html, /Send to tower/);
  assert.doesNotMatch(html, /<input[^>]*type="password"/);
});
