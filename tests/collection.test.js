import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { PRESETS, presetDeck } from '../src/layers.js';
import { RECORDINGS } from '../src/recordings.js';
import { tileDesign } from '../src/tile-patterns.js';
import { fieldDesign, cubeDesign } from '../src/block-tower.js';
import { mulberry32 } from '../src/block-textures.js';

test('all 60 original cuts are distinct, long enough and non-overlapping',()=>{
  const files=new Map();
  let n=0;
  for(const [kind,expected] of [['field',RECORDINGS.map(name=>name+'.mp3')],['presets',PRESETS.map(p=>p.file)]]) {
    const dir=new URL('../public/'+kind+'/',import.meta.url);
    const credits=readFileSync(new URL('CREDITS.md',dir),'utf8');
    assert.deepEqual(readdirSync(dir).sort(),['CREDITS.md',...expected].sort());
    for(const file of expected) {
      const row=credits.split('\n').find(s=>s.includes('| '+file+' |'));
      const [, , ,source,owner,time]=row.split('|').map(s=>s.trim());
      const [from,len]=time.split(' + ').map(Number);
      assert.ok(len>=9);
      const own=kind==='field' || PRESETS.find(p=>p.file===file).original;
      if(!own) {
        assert.match(owner,/CC BY 4\.0|CC0 1\.0/);
        assert.match(source,/freesound\.org/);
        continue;
      }
      assert.equal(owner,'Project creator');
      const cuts=files.get(source)??[];
      for(const [a,b] of cuts) assert.ok(from>=b || from+len<=a,source);
      files.set(source,[...cuts,[from,from+len]]);
      n++;
    }
  }
  assert.equal(n,60);
  assert.equal(files.size,19);
  const designs=RECORDINGS.map((_,i)=>fieldDesign(i));
  assert.equal(new Set(designs.map(d=>d.palette[2])).size,54);
});

test('each session can start with six different library sounds',()=>{
  const initial=Array.from({length:8},(_,seed)=>presetDeck(mulberry32(seed))().map(p=>p.file).join(','));
  assert.equal(new Set(initial).size,initial.length);
});

test('each cube gives its own colored stencil to a contributed block', () => {
  const patterns = new Set(), palettes = new Set();
  for (const preset of PRESETS) {
    const design = cubeDesign(preset);
    assert.equal(design.palette[0], preset.color);
    assert.equal(design.family, tileDesign(preset.tile).family);
    assert.equal(design.version, tileDesign(preset.tile).version);
    patterns.add([design.family,design.version].join('/'));
    palettes.add(design.palette.join('/'));
  }
  assert.equal(patterns.size, PRESETS.length);
  assert.equal(palettes.size, PRESETS.length);
});
