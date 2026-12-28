import { PRESETS, VOICE_COLOR } from './layers.js';
import { RECORDINGS } from './recordings.js';

export const CAPACITY = RECORDINGS.length;
export const RATE = 24000;
export const CODE = /^[A-HJ-NP-Z2-9]{6}$/;
export const TOKEN = /^[a-f0-9]{32}$/;
export const pad = n => String(n).padStart(2, '0');

// The long front faces are in lane 2 on both alternating orientations.
// Visit every level once before moving to the next lane.
export function nextBlock(sounds, preferred) {
  const used = new Set(sounds.map(sound => sound.block));
  if (preferred != null && !used.has(preferred)) return preferred;
  const levels = CAPACITY / 3;
  for (let i = 0; i < CAPACITY; i++) {
    const id = ((i * 7 + 13) % levels) * 3 + 2 - Math.floor(i / levels);
    if (!used.has(id)) return id;
  }
  return null;
}

export function soundTile(sound) {
  if (sound.file) return PRESETS.find(p => p.file === sound.file);
  const tile = sound.block;
  return {
    file: 'recording-' + (sound.takeId ?? tile), tile, label: sound.label,
    color: [VOICE_COLOR, '#e9bb77', '#ab99ef', '#76d7c8'][tile % 4]
  };
}

export function soundName(sound) {
  return sound.label + (sound.author ? ' · ' + sound.author : '');
}
