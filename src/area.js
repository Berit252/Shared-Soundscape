import qrcode from 'qrcode-generator';
import { FieldAudio } from './field-audio.js';
import { Contributor } from './contribute.js';
import { CAPACITY, CODE, TOKEN, pad, soundName, soundTile } from './area-model.js';
import { get, link, node, endpoint, request, standalone } from './area-client.js';
import { packCarrier, unpackCarrier } from './standalone.js';
import './style.css';
import './carrier.css';
import './area.css';

const params = new URLSearchParams(location.search);
const shared = params.has('share');
const guest = !standalone && !shared && params.has('join');
const siteUrl = new URL(location.pathname, location.href).href;
const audio = new FieldAudio();
const sheet = get('sheet');
const content = get('sheet-content');
const room = { sounds: [] };
let stage, picker, stream, savedKey, order, saving = false;
let savedSounds = [];

function qr(url, target) {
  const code = qrcode(0, 'M');
  code.addData(url);
  code.make();
  const canvas = node('canvas', '');
  const count = code.getModuleCount();
  canvas.width = canvas.height = (count + 8) * 8;
  const pen = canvas.getContext('2d');
  pen.fillStyle = '#f8f7ea';
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.fillStyle = '#060606';
  for (let y = 0; y < count; y++) {
    for (let x = 0; x < count; x++) if (code.isDark(y, x)) pen.fillRect(32 + x * 8, 32 + y * 8, 8, 8);
  }
  target.replaceChildren(canvas);
}

function show(title, dismiss = true) {
  stage?.desk.cancel();
  get('sheet-title').textContent = title;
  get('sheet-error').textContent = '';
  sheet.querySelector('[data-close]').hidden = !dismiss;
  sheet.oncancel = dismiss ? null : e => e.preventDefault();
  content.replaceChildren();
  if (!sheet.open) sheet.showModal();
  sheet.scrollTop = 0;
}

function action(text, click, kind = 'pill primary') {
  const button = node('button', text, kind);
  button.onclick = click;
  content.append(button);
  return button;
}

function paragraph(text) { content.append(node('p', text)); }

function lastCarrier() {
  if (!room.latest) return;
  if (standalone) action('Share last arrangement', showShare, 'quiet');
  else action('View last saved carrier ↗', () => { location.href = link('share', room.latest); }, 'quiet');
}

function showLink(url, label) {
  const box = node('div', '', 'code-image big');
  qr(url, box);
  const field = node('input', '');
  field.type = 'text';
  field.setAttribute('aria-label', label);
  field.value = url;
  field.readOnly = true;
  field.onclick = () => field.select();
  content.append(box, field);
  const copy = action('Copy link', async () => {
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(url);
      else {
        field.select();
        if (!document.execCommand('copy')) throw Error();
      }
      copy.textContent = 'Copied ✓';
    } catch {
      field.select();
      copy.textContent = 'Select and copy the link';
    }
  });
  if (navigator.share) action('Share…', async () => {
    try { await navigator.share({ title: 'Area Sound Collector', url }); }
    catch (e) { if (e.name !== 'AbortError') get('sheet-error').textContent = 'Copy the link to share it.'; }
  }, 'quiet');
}

function showInvite() {
  if (standalone) {
    show('Play on another device');
    paragraph('Scan to start a separate tower. Use Save & share to send your arrangement.');
    showLink(siteUrl, 'Site link');
    action('Start a new tower', newRoom, 'quiet');
    return;
  }
  show('Room ' + room.code);
  paragraph('Join on the same Wi-Fi. Scan the code or open the link on your phone.');
  showLink(link('join', room.code, room.lan), 'Room link');
  action('Join another room', joinByCode, 'quiet');
  action('Start a new room', newRoom, 'quiet');
}

function newRoom() {
  show(standalone ? 'Start a new tower?' : 'Start a new room?');
  paragraph(standalone ? 'This will clear the current tower and its recordings from this tab.'
    : 'Keep this room link to return to the tower. Your contributions will stay here.');
  action(standalone ? 'Start new tower' : 'Start new room', () => { location.href = location.pathname; });
  action('Back', showInvite, 'quiet');
}

function joinByCode() {
  show('Join a room');
  paragraph('Enter the six characters shown on the main screen.');
  const input = node('input', '');
  input.type = 'text';
  input.maxLength = 6;
  input.autocomplete = 'off';
  input.placeholder = 'Room code';
  input.setAttribute('aria-label', 'Room code');
  input.style.textTransform = 'uppercase';
  content.append(input);
  const go = async kind => {
    const code = input.value.trim().toUpperCase();
    if (!CODE.test(code)) {
      get('sheet-error').textContent = 'Check the six-character code.';
      return;
    }
    try {
      await request('rooms/' + code);
      location.href = link(kind, code);
    } catch (e) { get('sheet-error').textContent = e.message; }
  };
  action('Join as contributor', () => go('join'));
  action('Open on main screen', () => go('room'), 'quiet');
  input.onkeydown = e => { if (e.key === 'Enter') go('join'); };
  input.focus();
}

function showGuide() {
  show('How to play');
  for (const [title, text] of [
    standalone ? ['01  /  Solo', 'Build your own tower in this tab. The QR code opens a new tower on another device.']
      : ['01  /  Join', 'Scan the code on the main screen using a phone on the same Wi-Fi.'],
    ['02  /  Choose', 'Preview a library sound or choose your own recording. Clips last up to 15 seconds.'],
    ['03  /  Contribute', 'Send your clip to an open block. On the main screen, drag a cube onto a block to choose its position.'],
    ['04  /  Save & share', 'Assemble a copy of the tower. Drag to turn, scroll or pinch to zoom and tap blocks to listen.']
  ]) content.append(node('h3', title), node('p', text));
  paragraph('Tap blocks to start or stop them. Drag to swap, stack or reverse a sound in the bottom third. Esc resets the arrangement.');
  action('Reset arrangement', () => { sheet.close(); stage.reset(); }, 'pill');
}

function showActivity(inCarrier = false) {
  show('Contributions');
  const sounds = inCarrier ? savedSounds : room.sounds;
  if (!sounds.length) paragraph('The tower holds 54 Shanghai recordings. Be the first to add a sound.');
  else paragraph('Choose a sound to start or stop its loop.');
  for (const sound of sounds.slice().reverse()) {
    const row = action('', () => {
      sheet.close();
      stage.listen(sound.block);
    }, 'sound-row');
    const num = node('strong', pad(sound.block + 1));
    num.style.color = soundTile(sound).color;
    row.append(num, node('span', soundName(sound)), node('small', '▷'));
  }
  if (inCarrier) return;
  lastCarrier();
  if (standalone) action('Start a new tower', newRoom, 'quiet');
  else action('Room ' + room.code + ' · Invite', showInvite, 'quiet');
}

function assemble() {
  const count = savedSounds.length;
  get('carrier-index').hidden = !count;
  get('carrier-index').textContent = pad(count) + (count === 1 ? ' contribution' : ' contributions');
  stage.assemble(order);
}

const shareNote = 'The link keeps the block order and library sounds. Personal recordings and names stay in this tab and disappear on reload.';

function showShare() {
  show('Share this carrier');
  paragraph(standalone ? shareNote : 'Open this saved 3D sound carrier on a device that can reach the server. The live room can keep changing.');
  showLink(link('share', savedKey, room.lan), 'Saved carrier link');
}

function confirmSave() {
  show('Save & share');
  const count = room.sounds.length;
  const included = standalone ? room.sounds.filter(sound => sound.file).length : count;
  paragraph('Assemble all 54 blocks into an interactive 3D sound carrier. The link includes ' +
    included + (included === 1 ? ' contribution.' : ' contributions.'));
  paragraph(standalone ? shareNote : 'Anyone with the saved link can turn the carrier and listen while the server is available.');
  const button = action('Save & assemble', async () => {
    saving = sheet.inert = button.disabled = true;
    button.textContent = 'Saving…';
    sheet.oncancel = e => e.preventDefault();
    try {
      savedSounds = room.sounds;
      order = stage.order();
      savedKey = standalone ? packCarrier(order, savedSounds)
        : (await request('rooms/' + room.code + '/share', { order, count })).key;
      if (standalone) room.latest = savedKey;
      sheet.close();
      assemble();
    } catch (e) {
      get('sheet-error').textContent = e.message;
      button.textContent = 'Save & assemble';
      if (room.sounds.length !== count) {
        confirmSave();
        get('sheet-error').textContent = 'A sound just arrived. Save again to include it.';
      }
    } finally {
      saving = sheet.inert = button.disabled = false;
      sheet.oncancel = null;
      stage.sync(room.sounds, true);
    }
  });
  lastCarrier();
}

function choose(preset, block) {
  if (shared) return;
  stage?.desk.clearPreview();
  if (room.sounds.length === CAPACITY) {
    show('Tower full', !guest);
    if (standalone) {
      paragraph('Every block has a contribution. Share this arrangement or start a new tower.');
      action('Save & share', confirmSave);
      action('Start a new tower', newRoom, 'quiet');
      return;
    }
    paragraph('Every block has a contribution. Save this tower or start a new room on the main screen.');
    action('View tower', () => { location.href = link('room', room.code); });
    return;
  }
  picker.show(preset, block);
}

function receive(data, animate = true) {
  if (data.sounds.length < room.sounds.length) return;
  const arrived = data.sounds.length > room.sounds.length;
  room.sounds = data.sounds;
  room.latest = data.latest ?? room.latest;
  if (guest && room.latest) {
    const url = link('share', room.latest);
    get('open-saved').hidden = false;
    get('open-saved').href = url;
    const receipt = get('receipt-saved');
    if (receipt) {
      receipt.hidden = false;
      receipt.href = url;
    }
  }
  get('count').textContent = pad(room.sounds.length) + ' / ' + CAPACITY;
  picker?.refresh();
  if (stage && !saving) {
    stage.sync(room.sounds, animate);
    if (animate && arrived && !document.body.classList.contains('exploring')) {
      const last = room.sounds.at(-1);
      stage.desk.notice('Block ' + pad(last.block + 1) + '  /  ' + soundName(last));
    }
  }
}

function sent(result) {
  receive(result);
  if (!guest) return;
  show('Sound added', false);
  const added = result.added;
  const number = node('div', pad(added.block + 1), 'receipt');
  number.style.color = soundTile(added).color;
  content.append(number);
  paragraph('“' + added.label + '” is on block ' + number.textContent + ' in room ' + room.code + '.');
  action('View shared tower ↗', () => { location.href = link('room', room.code); });
  const carrier = node('a', 'View saved carrier ↗', 'quiet');
  carrier.id = 'receipt-saved';
  carrier.hidden = !room.latest;
  if (room.latest) carrier.href = link('share', room.latest);
  content.append(carrier);
  if (room.sounds.length < CAPACITY) action('Add another sound', () => {
    sheet.close();
    choose();
  }, 'quiet');
}

function connect() {
  stream = new EventSource(endpoint('rooms/' + room.code + '/events'));
  const status = online => {
    get('connection').textContent = online ? 'Live' : 'Reconnecting';
    get('activity').classList.toggle('offline', !online);
    get('pick-room').textContent = (online ? 'Shanghai' : 'Reconnecting') + '  /  Room ' + room.code;
  };
  stream.onopen = () => status(true);
  stream.onerror = () => status(false);
  stream.onmessage = e => receive(JSON.parse(e.data));
}

function onReturn() {
  if (shared) get('snapshot-return').hidden = false;
  else stage.sync(room.sounds, true);
}

function ready() { document.body.classList.add('is-ready'); }

async function launch() {
  let result;
  if (shared) {
    savedKey = params.get('share');
    if (standalone) result = unpackCarrier(savedKey);
    else {
      if (!TOKEN.test(savedKey)) throw Error('Invalid carrier link');
      result = await request('shared/' + savedKey);
    }
    order = result.order;
    savedSounds = result.sounds;
    document.body.classList.add('snapshot');
    get('carrier-back').querySelector('span').textContent = 'Tower';
  } else {
    if (standalone) {
      result = { sounds: [] };
      get('connection').textContent = 'Solo';
      get('activity').setAttribute('aria-label', 'Tower contributions');
      get('invite-title').textContent = 'Scan to play';
      get('invite-detail').textContent = 'Share site';
    } else {
      const code = params.get(guest ? 'join' : 'room')?.toUpperCase();
      if (code != null && !CODE.test(code)) throw Error('Invalid room code');
      result = code ? await request('rooms/' + code) : await request('rooms', {});
      if (!code) history.replaceState(null, '', link('room', result.code));
      room.code = result.code;
      get('room').textContent = room.code;
    }
    picker = new Contributor(audio, room, guest, sent);
  }
  room.lan = result.lan;
  if (guest) {
    document.body.classList.add('guest');
    receive(result, false);
    ready();
    choose();
  } else {
    const { startStage } = await import('./area-stage.js');
    get('live-ui').hidden = false;
    if (!shared) qr(standalone ? siteUrl : link('join', room.code, room.lan), get('mini-qr'));
    stage = startStage(audio, choose, onReturn, shared);
    receive(result, false);
    if (shared) {
      stage.restoreOrder(order);
      assemble();
    }
    ready();
  }
  if (!shared && !standalone) {
    connect();
    window.addEventListener('pagehide', () => stream.close());
    window.addEventListener('pageshow', e => { if (e.persisted) connect(); });
  }
}

get('help').onclick = showGuide;
get('invite').onclick = showInvite;
get('save').onclick = confirmSave;
get('add').onclick = () => choose(stage.desk.current?.preset);
get('activity').onclick = () => showActivity();
get('carrier-index').onclick = () => showActivity(true);
get('carrier-share').onclick = showShare;
get('snapshot-return').onclick = () => {
  get('snapshot-return').hidden = true;
  assemble();
};
get('fullscreen').hidden = !document.fullscreenEnabled;
get('fullscreen').onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch { stage.desk.notice('Full screen unavailable'); }
};
document.addEventListener('fullscreenchange', () => {
  get('fullscreen').setAttribute('aria-label', document.fullscreenElement ? 'Exit full screen' : 'Full screen');
  get('fullscreen').setAttribute('aria-pressed', String(!!document.fullscreenElement));
});
document.querySelectorAll('[data-close]').forEach(button => {
  button.onclick = () => button.closest('dialog').close();
});
launch().catch(error => {
  console.error(error);
  ready();
  show('Unable to open', false);
  paragraph(error.message);
  action('Try again', () => location.reload());
  if (!standalone) action('Join a room', joinByCode, 'quiet');
  action('Open main screen', () => { location.href = location.pathname; }, 'quiet');
});
