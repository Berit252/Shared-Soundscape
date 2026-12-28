import { LaserCitadel } from './scene.js';
import { SoundStack } from './sound-stack.js';
import { ListeningTiles } from './listening-tiles.js';
import { Carrier } from './carrier.js';
import { applyContributionTile } from './block-tower.js';
import { nextLayers } from './layers.js';
import { soundName, soundTile, pad } from './area-model.js';
import { get } from './area-client.js';

function widePlaces(width, height) {
  const diameter = Math.min(width * .091, height * .124);
  // Keep the side controls clear even on a panoramic projection.
  return [
    [.247, .191, .93, 38], [.86, .288, 1.08, 34],
    [.701, .149, .78, 33], [.77, .786, .87, 38],
    [.258, .8, 1.09, 36], [.898, .592, .97, 39]
  ].map(([x,y,scale,depth]) => ({
    x: x * width, y: y * height, size: diameter * scale, depth
  }));
}

function describe(block) {
  const name = block.contribution ? soundName(block.contribution) : block.recording.replaceAll('-', ' ').replace(/^./, c => c.toUpperCase());
  return pad(block.id + 1) + '  /  ' + name;
}

class RoomDesk {
  constructor(play, choose, onReturn, shared) {
    this.play = play;
    this.audio = play.audio;
    this.choose = choose;
    this.onReturn = onReturn;
    this.question = get('question');
    this.refreshButton = get('refresh');
    this.widePlaces = widePlaces;
    this.tiles = shared ? { items: [], cancel() {}, update() {}, measure() {} } : new ListeningTiles(this);
    this.refreshButton.onclick = () => {
      this.clearPreview();
      this.tiles.deal();
    };
    this.refresh();
  }

  notice(text) {
    clearTimeout(this.timer);
    get('feedback').textContent = text;
    this.timer = setTimeout(() => { get('feedback').textContent = ''; }, 3800);
  }

  refresh() {
    this.tiles.items.forEach(tile => tile.button.setAttribute('aria-pressed', String(this.current === tile)));
    const block = this.play.focus;
    get('cue').textContent = this.current ? this.current.preset.label + ' · Pick a block'
      : block?.active ? describe(block) : 'Tap a block to listen';
    this.lastVoice = this.play.voices.at(-1);
  }

  clearPreview() {
    this.audio.stopPreview();
    this.current = null;
    this.refresh();
  }

  preview(tile) {
    const same = this.current === tile;
    this.clearPreview();
    if (same) return;
    this.current = tile;
    tile.start = this.audio.ctx.currentTime;
    this.audio.audition(tile.take.local, () => this.refresh());
    this.refresh();
  }

  beforePick(block) {
    if (!this.current) return false;
    if (block) this.attach(block, this.current.take);
    else this.clearPreview();
    return true;
  }

  attach(block, take) {
    const preset = this.tiles.items.find(t => t.take === take)?.preset;
    this.clearPreview();
    if (block.contribution) return this.notice('This block already holds a contribution');
    this.choose(preset, block.id);
  }

  cancel() {
    const cancel = !!(this.tiles.drag || this.current);
    this.tiles.cancel();
    this.clearPreview();
    return cancel;
  }

  frameCarrier(frame, stage) {
    // Reserve the strip below the back button for the active sound title.
    if (!stage.portrait) return;
    const available = Math.max(stage.height * .54, stage.height - 176);
    frame.height *= Math.max(1, .81 * stage.height / available);
    frame.y += 16 * frame.height / stage.height;
  }

  onListen(block, playing) {
    this.play.stage.carrier.hint(playing ? describe(block) : 'Sound stopped');
  }

  update(dt, time) {
    if (this.play.voices.at(-1) !== this.lastVoice) this.refresh();
    this.tiles.update(dt, time);
  }
}

export function startStage(audio, choose, onReturn, shared) {
  const data = { segments: __TOWER_SEGMENTS__ };
  const stage = new LaserCitadel({ canvas: get('stage'), data });
  window.addEventListener('resize', () => stage.resize(), { passive: true });
  const play = stage.play = new SoundStack(stage, audio);
  const desk = play.controls = new RoomDesk(play, choose, onReturn, shared);
  document.body.classList.add('is-playing');
  window.__CITADEL__ = { stage, data };
  const frame = now => {
    stage.update(now / 1000, now);
    stage.render();
    requestAnimationFrame(frame);
  };
  frame(performance.now());
  const resize = () => { stage.resize(); desk.tiles.measure(); };
  document.fonts.ready.then(resize);
  new ResizeObserver(resize).observe(get('cue'));

  return {
    desk,
    reset() { play.reset(); desk.refresh(); },
    sync(sounds, animate) {
      if (play.suspended) return;
      let delay = 0;
      for (const sound of sounds) {
        const b = play.blocks[sound.block];
        if (b.contribution) continue;
        if (play.drag?.b === b) play.cancel();
        if (b.active) play.mute(b);
        const preset = soundTile(sound);
        b.contribution = sound;
        // Keep the 20 / 80 mix and give this contribution its own tile.
        play.setLayers(b, nextLayers(b, { ...sound, color: preset.color }));
        if (!animate || stage.reduced) b.state.uLayered.value = 1;
        applyContributionTile(b, preset, animate && !stage.reduced);
        if (animate && !stage.reduced) {
          b.arrival = play.time + delay;
          delay = Math.min(.7, delay + .12);
        }
      }
      desk.refresh();
    },
    listen(id) {
      const b = play.blocks[id];
      if (stage.carrier) return stage.carrier.toggleSound(b);
      desk.cancel();
      audio.unlock();
      play.focus = b;
      if (b.active) play.mute(b);
      else play.activate(b);
      desk.refresh();
    },
    restoreOrder(order) {
      // Restore the saved bottom-to-top sequence in the compact tower view.
      const slots = stage.tower.slots;
      order.forEach((id, index) => {
        const b = play.blocks[id];
        b.slot = slots[index];
        b.mesh.position.copy(b.slot.position);
        b.mesh.quaternion.copy(b.slot.rotation);
      });
      play.layout.refresh();
    },
    order() {
      return play.blocks.slice().sort((a, b) =>
        (a.slot?.id ?? Infinity) - (b.slot?.id ?? Infinity) || a.id - b.id).map(b => b.id);
    },
    assemble(order) {
      play.cancel();
      desk.cancel();
      play.silence();
      play.suspended = true;
      const blocks = order.map((id, slot) => ({ id, slot }));
      new Carrier(play, { blocks }).enter();
    }
  };
}
