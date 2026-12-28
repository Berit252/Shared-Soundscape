import { PRESETS } from './layers.js';
import { Microphone } from './microphone.js';
import { MAX_AUDIO_SECONDS } from './audio-analysis.js';
import { drawRepeat, tileDesign } from './tile-patterns.js';
import { RATE, CAPACITY, pad } from './area-model.js';
import { get, link, node, request, standalone } from './area-client.js';
import { addLocalSound } from './standalone.js';

function stamp(preset) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 100;
  const c = canvas.getContext('2d');
  const design = tileDesign(preset.tile);
  design.palette = [preset.color, '#171622', '#fff2cf', '#50373b', '#eddaa4'];
  c.translate(50, 50);
  drawRepeat(c, design);
  return canvas;
}

async function encode(buffer) {
  const frames = Math.min(RATE * MAX_AUDIO_SECONDS, Math.round(buffer.duration * RATE));
  const context = new OfflineAudioContext(1, frames, RATE);
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.connect(context.destination);
  source.start();
  const pcm = (await context.startRendering()).getChannelData(0);
  const data = new DataView(new ArrayBuffer(frames * 2));
  for (let i = 0; i < frames; i++) {
    data.setInt16(i * 2, Math.round(Math.max(-1, Math.min(1, pcm[i])) * 32767), true);
  }
  const bytes = new Uint8Array(data.buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return btoa(binary);
}

function waveform(buffer) {
  const c = get('waveform').getContext('2d');
  c.clearRect(0, 0, 520, 44);
  c.fillStyle = '#868880';
  if (!buffer) return c.fillRect(0, 21, 520, 1);
  const samples = buffer.getChannelData(0);
  const step = Math.floor(samples.length / 104);
  const bars = Array.from({ length: 104 }, (_, i) => {
    let peak = 0;
    for (let j = i * step; j < (i + 1) * step; j += 3) peak = Math.max(peak, Math.abs(samples[j]));
    return peak;
  });
  const high = Math.max(.001, ...bars);
  bars.forEach((bar, i) => {
    const h = Math.round(2 + 41 * bar / high);
    c.fillRect(i * 5, (44 - h) / 2, 3, h);
  });
}

export class Contributor {
  constructor(audio, room, guest, sent) {
    this.audio = audio;
    this.room = room;
    this.guest = guest;
    this.sent = sent;
    this.dialog = get('choose');
    this.job = 0;
    get('pick-room').textContent = standalone ? 'Shanghai  /  Solo' : 'Shanghai  /  Room ' + room.code;
    if (standalone) get('consent').textContent = 'Recordings and names stay in this tab and disappear on reload.';
    if (guest) get('open-stage').href = link('room', room.code);
    get('open-stage').hidden = !guest;
    this.dialog.querySelector('[data-close]').hidden = guest;
    this.buttons = PRESETS.map((preset, i) => {
      const button = node('button', '', 'sound-row');
      button.append(stamp(preset), node('span', preset.label), node('small', pad(i + 1)));
      button.setAttribute('aria-pressed', 'false');
      button.onclick = () => this.pick(preset);
      get('catalog').append(button);
      return button;
    });
    get('library-tab').onclick = () => this.tab(false);
    get('own-tab').onclick = () => this.tab(true);
    get('audition').onclick = () => this.preview();
    get('submit-sound').onclick = () => this.submit();
    get('upload').onclick = () => get('file').click();
    get('file').onchange = () => {
      const file = get('file').files[0];
      get('file').value = '';
      if (!file) return;
      this.audio.unlock();
      this.readClip(file, file.name.replace(/\.[^.]+$/, '').slice(0, 44));
    };
    get('title').oninput = () => { get('selection').textContent = this.title(); };
    const micAvailable = window.MediaRecorder && navigator.mediaDevices?.getUserMedia;
    if (!micAvailable) {
      get('mic').hidden = true;
      get('source-note').textContent = 'Choose a file up to 20 MB. Clips last up to 15 seconds. Live recording needs HTTPS or localhost.';
    }
    get('mic').onclick = () => this.capture();
    this.dialog.addEventListener('cancel', e => {
      if (guest || this.sending) e.preventDefault();
    });
    this.dialog.addEventListener('close', () => this.clear());
    for (const type of ['pagehide', 'visibilitychange']) {
      window.addEventListener(type, () => {
        if (type === 'pagehide' || document.hidden) {
          if (this.mic) this.clear();
          this.audio.stopPreview();
          this.playing(false);
        }
      });
    }
  }

  show(preset, block) {
    this.block = block;
    this.tab(false);
    this.dialog.showModal();
    get('catalog').scrollTop = 0;
    if (preset) {
      this.pick(preset);
      this.buttons[PRESETS.indexOf(preset)].scrollIntoView({ block: 'nearest' });
    }
  }

  tab(own) {
    this.clear();
    get('library-tab').setAttribute('aria-pressed', String(!own));
    get('own-tab').setAttribute('aria-pressed', String(own));
    get('own').hidden = !own;
    get('catalog').hidden = own;
  }

  clear() {
    this.job++;
    this.mic?.stop(true);
    this.stopMic();
    this.audio.stopPreview();
    this.clip = this.preset = null;
    this.playing(false);
    this.id = Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, '0')).join('');
    this.buttons.forEach(b => b.setAttribute('aria-pressed', 'false'));
    get('selection').textContent = 'Select a sound to preview';
    get('seconds').textContent = get('warning').textContent = '';
    get('audition').disabled = true;
    get('record-preview').hidden = true;
    waveform();
    this.refresh();
  }

  stopMic() {
    clearInterval(this.timer);
    this.mic = null;
    get('mic').classList.remove('recording');
    get('mic').querySelector('span').textContent = 'Record';
    this.audio.quietTower(false);
  }

  async capture() {
    if (this.mic) return this.mic.stop();
    this.clear();
    this.audio.unlock();
    this.audio.quietTower(true);
    const job = this.job;
    this.mic = new Microphone();
    get('selection').textContent = 'Allow microphone access';
    try {
      const blob = await this.mic.capture(() => {
        let left = MAX_AUDIO_SECONDS;
        get('mic').classList.add('recording');
        get('selection').textContent = 'Recording…';
        const tick = () => { get('mic').querySelector('span').textContent = 'Stop · ' + left-- + 's'; };
        tick();
        this.timer = setInterval(tick, 1000);
      });
      if (this.job === job && blob) this.readClip(blob, 'Field recording');
    } catch {
      if (this.job === job) {
        this.clear();
        get('warning').textContent = 'Microphone unavailable. Check permissions or choose a file.';
      }
    }
  }

  readClip(file, title) {
    if (file.size > 20 * 1024 * 1024) {
      this.clear();
      get('warning').textContent = 'Choose a file smaller than 20 MB.';
      return;
    }
    this.load(async () => (await this.audio.decodeTake(file)).local, null, title);
  }

  pick(preset) {
    if (this.clip && this.preset === preset) return this.preview();
    this.audio.unlock();
    this.load(() => this.audio.load(preset), preset, preset.label);
  }

  async load(fetchClip, preset, title) {
    this.clear();
    const job = this.job;
    get('selection').textContent = 'Loading…';
    if (preset) this.buttons[PRESETS.indexOf(preset)].setAttribute('aria-pressed', 'true');
    try {
      const clip = await fetchClip();
      if (job !== this.job) return;
      this.clip = clip;
      this.preset = preset;
      get('title').value = title;
      get('record-preview').hidden = !!preset;
      get('selection').textContent = title;
      get('audition').disabled = false;
      get('seconds').textContent = clip.duration.toFixed(1) + ' s';
      waveform(clip);
      this.preview();
      this.refresh();
    } catch {
      if (job !== this.job) return;
      this.clear();
      get('warning').textContent = 'Cannot play that sound. Try a different clip.';
    }
  }

  playing(value) {
    get('audition').classList.toggle('playing', value);
    get('audition').setAttribute('aria-label', value ? 'Stop preview' : 'Play preview');
  }

  preview() {
    this.audio.unlock();
    if (this.audio.preview) {
      this.audio.stopPreview();
      this.playing(false);
    } else {
      this.audio.audition(this.clip, () => this.playing(false));
      this.playing(true);
    }
  }

  title() { return get('title').value.trim() || 'Field recording'; }

  refresh() {
    const full = this.room.sounds.length >= CAPACITY;
    const taken = this.room.sounds.some(sound => sound.block === this.block);
    if (taken) {
      this.block = null;
      if (!this.sending && this.dialog.open) {
        get('warning').textContent = 'That block was just filled. Send to the next open block instead.';
      }
    }
    get('submit-sound').disabled = !this.clip || this.sending || full;
    get('submit-sound').querySelector('span').textContent = this.sending ? 'Sending…' : full ? 'Tower full'
      : this.block != null ? 'Send to block ' + pad(this.block + 1) : 'Send to tower';
  }

  async submit() {
    if (this.sending || !this.clip) return;
    this.audio.stopPreview();
    this.playing(false);
    this.sending = this.dialog.inert = true;
    this.refresh();
    get('warning').textContent = '';
    try {
      const data = { id: this.id, block: this.block, author: get('author').value.trim() };
      let result;
      if (standalone) {
        result = addLocalSound(this.room.sounds, {
          ...data, preset: this.preset, clip: this.clip, label: this.title()
        });
      } else {
        if (this.preset) data.file = this.preset.file;
        else {
          data.label = this.title();
          data.pcm = await encode(this.clip);
        }
        result = await request('rooms/' + this.room.code + '/sounds', data);
      }
      this.dialog.close();
      this.sent(result);
    } catch (e) {
      get('warning').textContent = e.message;
    } finally {
      this.sending = this.dialog.inert = false;
      this.refresh();
    }
  }
}
