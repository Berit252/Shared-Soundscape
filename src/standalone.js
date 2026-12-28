import { CAPACITY, nextBlock } from './area-model.js';
import { PRESETS } from './layers.js';

export function addLocalSound(sounds, { block, author, preset, clip, label }) {
  const target = nextBlock(sounds, block);
  if (target == null) throw Error('Tower full. Start a new tower.');
  if (block != null && target !== block) throw Error('This block was taken. Choose another.');
  const added = preset
    ? { block: target, author, file: preset.file, label: preset.label }
    : { block: target, author, local: clip, label };
  return { sounds: [...sounds, added], added };
}

// One character per block ID and one per library selection keeps the QR small.
// v1 uses the original PRESETS ordering. Never serialize author names or recordings.
const digits = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

export function packCarrier(order, sounds) {
  const choices = Array(CAPACITY).fill(digits[0]);
  for (const { block, file } of sounds) {
    if (file) choices[block] = digits[1 + PRESETS.findIndex(p => p.file === file)];
  }
  return 'v1-' + order.map(id => digits[id]).join('') + choices.join('');
}

export function unpackCarrier(key) {
  const invalid = () => { throw Error('Invalid carrier link'); };
  if (!key.startsWith('v1-') || key.length !== 3 + 2 * CAPACITY) invalid();
  const order = Array.from(key.slice(3, 3 + CAPACITY), c => digits.indexOf(c));
  if (order.some(id => id < 0 || id >= CAPACITY) || new Set(order).size !== CAPACITY) invalid();
  const sounds = [];
  for (let block = 0; block < CAPACITY; block++) {
    const choice = digits.indexOf(key[3 + CAPACITY + block]);
    if (choice === 0) continue;
    const preset = PRESETS[choice - 1];
    if (!preset) invalid();
    sounds.push({ block, file: preset.file, label: preset.label });
  }
  return { order, sounds };
}
