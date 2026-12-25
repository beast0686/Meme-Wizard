import { cut, reducedMotion, setCaption } from './caption.js';
import { MAX, plural, setUpField } from './field.js';

const SENTIMENTS = ['Joyful', 'Sad', 'Angry', 'Fearful', 'Surprised', 'Disgusted', 'Confident', 'Nostalgic', 'Sarcastic',
  'Excited', 'Bored', 'Anxious', 'Content', 'Motivated', 'Romantic', 'Frustrated', 'Jealous', 'Grateful', 'Curious', 'Embarrassed'];
const SILENCE = 10_000;
const IMAGE_LIMIT = 15_000;
const STOPPED = {
  server: ['Something broke, so no more memes are coming.', 'Try again now, or later if it keeps happening.'],
  connection: ['The connection dropped.', 'Check your internet, then try again.'],
  refresh: ['Refreshing the page stopped this partway.', ''],
  left: ['Leaving the page stopped this partway.', ''],
};

const $ = selector => document.querySelector(selector);
const main = $('main');
const form = $('.composer');
const caption = form.querySelector('.caption');
const textBox = form.querySelector('.composer-text');
const editButton = $('#edit');
const cancelButton = $('#cancel');
const stillWorking = $('#still-working');
const stopped = $('#stopped');
const stoppedBar = $('#stopped-bar');
const again = $('#again');
const twoTracks = matchMedia('(min-width: 50em)');
const twoColumns = matchMedia('(min-width: 37.5em)');

let run = null;       // what is on the page, and what sessionStorage keeps
let source = null;    // its open connection
let silence = 0;
let pending = new Set();
let libraryQueue = Promise.resolve();

/* ---------- Tracks ---------- */

class Track {
  constructor(name, label, loaders) {
    this.name = name;
    this.label = label;
    this.loaders = loaders;
    this.section = $(`#${name}`);
    this.heading = this.section.querySelector('.track-head');
    this.grid = this.section.querySelector('.track-memes');
    this.empty = this.section.querySelector('.track-empty');
    this.cards = [];
    this.waiting = false;
  }

  get isRow() { return this.name === 'library' && !twoTracks.matches; }

  layOut() {
    const count = this.isRow || (this.name === 'ai' && !twoColumns.matches) ? 1 : 2;
    this.grid.classList.toggle('is-row', this.isRow);
    this.columns = Array.from({ length: count }, () => {
      const column = document.createElement('div');
      column.className = 'column';
      return { column, height: 0 };
    });
    this.grid.replaceChildren(...this.columns.map(c => c.column));
    this.cards.forEach(card => this.put(card));
    if (this.waiting) this.wait();
  }

  put(card) {
    const target = this.columns.reduce((a, b) => (b.height < a.height ? b : a));
    const loader = target.column.querySelector('.loader');
    if (loader && this.name === 'library') loader.replaceWith(card);
    else if (loader) loader.before(card);
    else target.column.append(card);
    target.height += card.meme.h / card.meme.w + 0.2;   // 0.2: the copy button and the gap
  }

  wait() {
    this.waiting = true;
    const missing = this.name === 'ai' ? this.columns.length : Math.max(0, this.loaders - this.cards.length);
    for (let i = 0; i < missing; i++) {
      const loader = document.createElement('div');
      loader.className = 'panel loader';
      this.columns[i % this.columns.length].column.append(loader);
    }
  }

  stopWaiting() {
    this.waiting = false;
    this.grid.querySelectorAll('.loader').forEach(l => l.remove());
  }

  add(meme, { uncover = false } = {}) {
    const card = makeCard(this, meme, this.cards.length + 1);
    this.cards.push(card);
    this.put(card);
    if (uncover && !reducedMotion.matches && !document.hidden && onScreen(card)) {
      const cover = document.createElement('span');
      cover.className = 'cover';
      cover.addEventListener('animationend', () => cover.remove());
      card.firstChild.append(cover);
    }
    lightbox.changed(this);
  }

  /** Show the memes, or a sentence, or nothing at all. */
  settle(sentence) {
    this.empty.hidden = !sentence;
    this.empty.firstChild.textContent = sentence || '';
    this.grid.hidden = !!sentence;
    this.section.hidden = !sentence && !this.cards.length && !this.waiting;
  }

  clear() {
    this.cards = [];
    this.waiting = false;
    this.settle('');
    this.layOut();
  }
}

function onScreen(node) {
  const { top, bottom, left, right } = node.getBoundingClientRect();
  return bottom > 0 && top < innerHeight && right > 0 && left < innerWidth;
}

function makeCard(track, meme, number) {
  const card = document.createElement('article');
  card.className = 'panel card';
  card.meme = meme;
  card.name = `${track.label} ${number}`;
  card.style.setProperty('--ratio', meme.w / meme.h);

  const open = document.createElement('button');
  open.type = 'button';
  open.className = 'card-picture';
  open.setAttribute('aria-haspopup', 'dialog');
  const img = new Image(meme.w, meme.h);
  img.alt = card.name;
  img.src = meme.url;
  open.append(img);
  open.onclick = () => lightbox.open(track, track.cards.indexOf(card));

  const copy = copyButton();
  copy.name_.textContent = `, ${card.name}`;
  copy.onclick = async () => {
    if (await copyLink(meme.url, copy)) return;
    lightbox.open(track, track.cards.indexOf(card));
    lightbox.showLink();
  };
  card.append(open, copy);
  return card;
}

const ai = new Track('ai', 'AI meme');
const library = new Track('library', 'Library meme', 4);

function layOut() {
  // Library memes first on narrow screens, in reading order as well as on screen
  $('#results').prepend(twoTracks.matches ? ai.section : library.section);
  ai.layOut();
  library.layOut();
}

/* ---------- Copying ---------- */

let copied = null;

function copyButton() {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'button copy';
  button.label = document.createElement('span');
  button.label.textContent = 'Copy link';
  button.name_ = document.createElement('span');
  button.name_.className = 'vh';
  button.append(button.label, button.name_);
  return button;
}

function resetCopied() {
  if (!copied) return;
  clearTimeout(copied.timer);
  copied.button.classList.remove('is-copied');
  copied.button.label.textContent = 'Copy link';
  copied = null;
}

async function copyLink(url, button) {
  const link = new URL(url, location.href).href;
  let worked = false;
  try {
    await navigator.clipboard.writeText(link);
    worked = true;
  } catch {
    const host = document.querySelector('dialog[open]') || document.body;
    const field = document.createElement('textarea');
    field.value = link;
    field.className = 'vh';
    field.readOnly = true;
    host.append(field);
    field.select();
    try { worked = document.execCommand('copy'); } catch { /* still false */ }
    field.remove();
    button.focus({ preventScroll: true });
  }
  resetCopied();
  if (!worked) return false;
  button.classList.add('is-copied');
  button.label.textContent = 'Copied';
  announce('Copied');
  copied = { button, timer: setTimeout(resetCopied, 2000) };
  return true;
}

/* ---------- Lightbox ---------- */

const lightbox = {
  dialog: $('#lightbox'),
  stage: $('#lightbox .stage'),
  previous: $('#previous'),
  next: $('#next'),
  copySlot: $('#lightbox .copy-slot'),

  open(track, index) {
    this.track = track;
    this.show(index);
    document.documentElement.classList.add('is-locked');
    this.dialog.showModal();
    this.stage.focus();
  },

  show(index) {
    this.index = index;
    const { meme, name } = this.track.cards[index];
    const img = new Image(meme.w, meme.h);
    img.src = meme.url;
    img.alt = name;
    img.style.setProperty('--w', meme.w);
    img.style.setProperty('--h', meme.h);
    this.stage.replaceChildren(img);
    resetCopied();
    this.copy = copyButton();
    this.copy.name_.textContent = `, ${name}`;
    this.copy.onclick = async () => { if (!await copyLink(meme.url, this.copy)) this.showLink(); };
    this.copySlot.replaceChildren(this.copy);
    this.changed(this.track);
  },

  changed(track) {
    if (track !== this.track) return;
    this.previous.setAttribute('aria-disabled', String(this.index === 0));
    this.next.setAttribute('aria-disabled', String(this.index >= track.cards.length - 1));
  },

  step(by) {
    const index = this.index + by;
    if (!this.track.cards[index]) return;
    this.show(index);
    announce(this.track.cards[index].name);
  },

  showLink() {
    const label = document.createElement('label');
    label.className = 'link-by-hand';
    label.textContent = 'Couldn\'t copy. The link is selected, so you can copy it yourself.';
    const field = document.createElement('input');
    field.readOnly = true;
    field.value = new URL(this.track.cards[this.index].meme.url, location.href).href;
    label.append(field);
    this.copySlot.replaceChildren(label);
    field.focus();
    field.select();
  },

  setUp() {
    const { dialog, stage } = this;
    this.previous.onclick = () => this.step(-1);
    this.next.onclick = () => this.step(1);
    $('#close').onclick = () => dialog.close();
    dialog.addEventListener('click', event => {
      if (!event.target.closest('button, input, label, img')) dialog.close();
    });
    dialog.addEventListener('keydown', event => {
      if (event.target.matches('input')) return;
      if (event.key === 'ArrowLeft') this.step(-1);
      if (event.key === 'ArrowRight') this.step(1);
    });
    dialog.addEventListener('close', () => {
      document.documentElement.classList.remove('is-locked');
      resetCopied();
      const card = this.track.cards[this.index];
      this.track = null;
      if (!card?.isConnected) return;
      card.querySelector('.card-picture').focus({ preventScroll: true });
      const { top, bottom } = card.getBoundingClientRect();
      if (top < 0 || bottom > innerHeight || !onScreen(card)) card.scrollIntoView({ block: 'center', inline: 'center' });
    });

    let from = null;
    stage.addEventListener('touchstart', event => {
      from = event.touches.length === 1 && (visualViewport?.scale ?? 1) < 1.05 ? event.touches[0] : null;
    }, { passive: true });
    stage.addEventListener('touchend', event => {
      if (!from) return;
      const dx = event.changedTouches[0].clientX - from.clientX;
      const dy = event.changedTouches[0].clientY - from.clientY;
      from = null;
      if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.5) this.step(dx < 0 ? 1 : -1);
    });
  },
};

/* ---------- Telling people what is going on ---------- */

// Everything outside an open dialog is inert, so each has its own live regions
function announce(message, urgent = false) {
  const scope = lightbox.dialog.open ? lightbox.dialog : document.body;
  const region = scope.querySelector(`:scope > .live-${urgent ? 'alert' : 'status'}`);
  region.textContent = '';
  setTimeout(() => { region.textContent = message; }, 50);
}

function title(state) {
  document.title = state ? `${state}: ${cut(run.prompt, 30)}` : 'Make memes - Meme Wizard';
}

function heard() {
  clearTimeout(silence);
  stillWorking.hidden = true;
  if (run?.state === 'running') silence = setTimeout(() => { stillWorking.hidden = false; }, SILENCE);
}

/** Change things above the reader without moving what they are looking at. */
function keepPlace(change) {
  const anchor = scrollY > 0 && [...document.querySelectorAll('.card')].find(c => c.getBoundingClientRect().bottom > 0);
  const root = document.documentElement;
  const before = anchor && anchor.getBoundingClientRect().top;
  root.style.overflowAnchor = 'none';
  change();
  if (anchor) scrollBy({ top: anchor.getBoundingClientRect().top - before, behavior: 'instant' });
  requestAnimationFrame(() => { root.style.overflowAnchor = ''; });
}

/* ---------- Runs ---------- */

const save = () => {
  try { sessionStorage.setItem('run:' + run.id, JSON.stringify(run)); } catch { /* full or blocked: only refresh suffers */ }
};
const saved = id => { try { return JSON.parse(sessionStorage.getItem('run:' + id)); } catch { return null; } };
const address = prompt => '/index.html?prompt=' + encodeURIComponent(prompt);

function hangUp() {
  source?.close();
  source = null;
  clearTimeout(silence);
}

/** Start a run. `how` is the history call: 'pushState' for a new entry, 'replaceState' to reuse this one. */
function start(prompt, how, { animate = true, arriving = false } = {}) {
  hangUp();
  run = { id: crypto.randomUUID?.() ?? String(Math.random()), prompt, sentiments: [], library: [], ai: [], state: 'running' };
  const mine = run;
  history[how]({ run: run.id }, '', address(prompt));
  save();

  pending = new Set();
  libraryQueue = Promise.resolve();
  source = new EventSource('/process?prompt=' + encodeURIComponent(prompt));
  const on = (type, handle) => source.addEventListener(type, event => { if (run === mine && run.state === 'running') handle(event); });

  on('sentiments', event => {
    heard();
    const words = JSON.parse(event.data).map(w => w.trim().toLowerCase());
    run.sentiments = SENTIMENTS.filter(s => words.includes(s.toLowerCase())).sort((a, b) => words.indexOf(a.toLowerCase()) - words.indexOf(b.toLowerCase()));
    save();
    showFeelings();
  });
  on('sentiment_meme', event => {
    heard();
    const image = load(event.data);
    // Best match first, whichever picture loads first
    libraryQueue = track(libraryQueue.then(() => image).then(meme => { if (meme && run === mine) arrive(library, meme); }));
  });
  on('ai_meme', event => {
    heard();
    // Every library meme is sent before any AI meme, so none are coming now
    track(libraryQueue.then(() => { if (run === mine && run.state === 'running') endLibrary(); }));
    track(load(event.data).then(meme => { if (meme && run === mine) arrive(ai, meme); }));
  });
  on('complete', async () => {
    source.close();
    while (pending.size) await Promise.all(pending);
    if (run === mine && run.state === 'running') finish();
  });
  on('error', event => {
    if (event.data !== undefined) console.error('Meme Wizard server error:', event.data);
    source.close();   // or it reconnects and sends the prompt again
    if (event.data !== undefined) return stop('server');
    // Leaving or refreshing also reports a lost connection. The pause lets the page go first.
    setTimeout(() => { if (run === mine && run.state === 'running') stop('connection'); }, 300);
  });

  showRun({ animate });
  if (arriving) return;
  scrollTo({ top: 0, behavior: 'instant' });
  caption.focus({ preventScroll: true });
}

function track(promise) {
  const mine = pending;
  mine.add(promise);
  promise.finally(() => mine.delete(promise));
  return promise;
}

/** A finished picture and its size, or null if it is not a picture. */
function load(url) {
  if (!/^(https?:\/)?\//.test(url)) return Promise.resolve(null);
  return new Promise(resolve => {
    const img = new Image();
    const timer = setTimeout(() => resolve(null), IMAGE_LIMIT);
    img.onload = () => { clearTimeout(timer); resolve({ url, w: img.naturalWidth, h: img.naturalHeight }); };
    img.onerror = () => { clearTimeout(timer); resolve(null); };
    img.src = url;
  });
}

function arrive(to, meme) {
  run[to.name].push(meme);
  save();
  to.add(meme, { uncover: to === ai || to.cards.length < 4 });
}

function endLibrary() {
  if (!library.waiting) return;
  library.stopWaiting();
  library.settle(library.cards.length ? '' : 'Nothing in the library matched.');
}

function finish() {
  run.state = 'done';
  save();
  hangUp();
  showEnd();
  const parts = [ai.cards.length && `${plural(ai.cards.length, 'meme')} captioned by AI`, library.cards.length && `${library.cards.length} from the library`].filter(Boolean);
  announce(parts.length ? `Done. ${parts.join(', ')}.` : 'Done, but no memes came back.');
}

function stop(reason) {
  run.state = 'stopped';
  run.reason = reason;
  save();
  hangUp();
  keepPlace(showEnd);
  announce(stopped.querySelector('p').textContent, true);
}

/** Everything that changes once a run is over, however it ended. */
function showEnd() {
  const any = ai.cards.length + library.cards.length;
  stillWorking.hidden = true;
  library.stopWaiting();
  ai.stopWaiting();
  if (run.state === 'done') {
    library.settle(library.cards.length ? '' : 'Nothing in the library matched.');
    ai.settle(ai.cards.length ? '' : 'The AI didn\'t come back with any captions.');
    title(any ? 'Ready' : 'No memes');
  } else {
    library.settle('');
    ai.settle('');
    const [first, rest] = STOPPED[run.reason];
    stopped.querySelector('p').textContent = [first, rest, any && 'The memes below still work. Trying again replaces them.'].filter(Boolean).join(' ');
    stoppedBar.querySelector('p').textContent = first;
    title('Stopped');
  }
  stopped.hidden = run.state !== 'stopped';
  again.hidden = false;
  watchStopped();
}

function showFeelings() {
  const line = $('#feelings');
  line.textContent = run.sentiments.length
    ? 'For feeling ' + new Intl.ListFormat('en-GB').format(run.sentiments.map(s => s.toLowerCase())) : '';
}

/** Draw `run` from scratch: a new one, or one brought back by refresh or Back. */
function showRun({ animate = false } = {}) {
  main.dataset.view = 'run';
  if (lightbox.dialog.open) lightbox.dialog.close();
  stopped.hidden = stoppedBar.hidden = stillWorking.hidden = again.hidden = true;
  main.style.setProperty('--bar-delay', animate && !reducedMotion.matches ? '500ms' : '0ms');
  library.clear();
  ai.clear();
  showFeelings();
  run.library.forEach(meme => library.add(meme));
  run.ai.forEach(meme => ai.add(meme));
  if (run.state === 'running') {
    for (const t of [library, ai]) { t.wait(); t.settle(''); }
    title('Making');
    heard();
  } else {
    showEnd();
  }
  showCaption(animate);
}

/* ---------- Caption panel ---------- */

const captionHeight = () => Math.min(260, document.documentElement.clientHeight * 0.4);
const { field, set, update } = setUpField(form, {
  onSubmit(event, prompt) {
    event.preventDefault();
    field.blur();
    start(prompt, 'pushState');
  },
});

function showCaption(animate = false) {
  form.dataset.state = 'set';
  textBox.style.minHeight = '';
  setCaption(caption, run.prompt, { maxHeight: captionHeight(), animate });
}

function edit(text) {
  if (form.dataset.state === 'set') textBox.style.minHeight = textBox.offsetHeight + 'px';
  form.dataset.state = 'editing';
  cancelButton.hidden = !run;
  set(text);
  field.focus({ preventScroll: true });
  field.setSelectionRange(text.length, text.length);
}

function cancel() {
  showCaption();
  editButton.focus({ preventScroll: true });
}

editButton.onclick = () => edit(run.prompt);
caption.onclick = () => { if (getSelection().isCollapsed) edit(run.prompt); };
cancelButton.onclick = cancel;
field.addEventListener('keydown', event => { if (event.key === 'Escape' && run) { event.preventDefault(); cancel(); } });
again.onclick = () => { scrollTo({ top: 0, behavior: 'instant' }); edit(''); };
document.querySelectorAll('.try-again').forEach(b => { b.onclick = () => start(run.prompt, 'replaceState', { animate: false }); });

document.querySelectorAll('.situation').forEach(strip => {
  strip.setAttribute('role', 'button');
  const pick = event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    set(strip.textContent.trim());
    markPicked();
  };
  strip.addEventListener('click', pick);
  strip.addEventListener('keydown', event => { if (event.key === ' ') pick(event); });
});
function markPicked() {
  document.querySelectorAll('.situation').forEach(s => s.setAttribute('aria-pressed', String(s.textContent.trim() === field.value.trim())));
}
field.addEventListener('input', markPicked);

/* ---------- The short strip that stays in view after a run stops ---------- */

function watchStopped() {
  stoppedBar.hidden = stopped.hidden || stopped.getBoundingClientRect().bottom > 0;
}
addEventListener('scroll', watchStopped, { passive: true });

/* ---------- Arriving, leaving, resizing ---------- */

function showEmpty() {
  run = null;
  main.dataset.view = 'empty';
  form.dataset.state = 'editing';
  textBox.style.minHeight = '';
  cancelButton.hidden = true;
  stoppedBar.hidden = true;
  title();
  set('');
  markPicked();
  // On touch screens the keyboard would cover the situations
  if (matchMedia('(hover: hover) and (pointer: fine)').matches) field.focus();
}

function open(arriving) {
  hangUp();
  const old = history.state?.run && saved(history.state.run);
  if (old) {
    run = old;
    if (run.state === 'running') {
      run.state = 'stopped';
      run.reason = arriving && performance.getEntriesByType('navigation')[0]?.type === 'reload' ? 'refresh' : 'left';
      save();
    }
    return showRun();
  }
  const prompt = (new URLSearchParams(location.search).get('prompt') || '').replace(/\s+/g, ' ').trim().slice(0, MAX);
  if (prompt) start(prompt, 'replaceState', { arriving: true });
  else showEmpty();
}

addEventListener('popstate', () => open(false));
addEventListener('pagehide', () => { if (run?.state === 'running') hangUp(); });
addEventListener('pageshow', event => { if (event.persisted && run?.state === 'running') stop('left'); });

let width = innerWidth;
addEventListener('resize', () => {
  if (innerWidth === width) return;
  width = innerWidth;
  if (run && form.dataset.state === 'set') showCaption();
});
twoTracks.addEventListener('change', layOut);
twoColumns.addEventListener('change', layOut);

lightbox.setUp();
layOut();
update();
open(true);
