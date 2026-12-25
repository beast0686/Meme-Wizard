import { setCaption } from './caption.js';
import { setUpField } from './field.js';

const examples = JSON.parse(document.getElementById('examples').textContent);
const form = document.querySelector('.composer');
const caption = form.querySelector('.caption');
const picture = document.querySelector('.hero-picture');
const strips = [...document.querySelectorAll('.situation')];
const { field, update, set } = setUpField(form);

const maxHeight = () => Math.min(190, document.documentElement.clientHeight * 0.3);
const picked = () => examples.find(e => e.prompt === field.value.trim());

function show() {
  const example = picked();
  strips.forEach((strip, i) => strip.setAttribute('aria-pressed', String(examples[i] === example)));
  picture.replaceChildren();
  if (!example) return;               // their own words: no picture, so nothing looks like a result
  picture.append(image(example.hero));
  document.querySelector('.example-prompt').textContent = example.prompt;
  document.querySelector('.example-ai').replaceChildren(...example.aiMemes.map(meme => {
    const card = document.createElement('div');
    card.className = 'panel example-meme';
    card.style.setProperty('--w', meme.width);
    card.append(image(meme));
    return card;
  }));
  document.querySelector('.example-feelings').textContent = feeling(example.sentiments);
}

function image({ src, width, height, alt }) {
  const img = new Image(width, height);
  img.src = '/static/examples/' + src;
  img.alt = alt;
  return img;
}

const feeling = words => 'For feeling ' + new Intl.ListFormat('en-GB').format(words.map(w => w.toLowerCase()));

// Out of the field, the words are set as a caption. In it, they are ordinary text.
function dress() {
  const editing = document.activeElement === field || !field.value.trim();
  const box = form.querySelector('.composer-text');
  if (editing && form.dataset.state === 'set') box.style.minHeight = box.offsetHeight + 'px';  // no jump on the way in
  form.dataset.state = editing ? 'editing' : 'set';
  if (editing) return;
  box.style.minHeight = '';
  setCaption(caption, field.value.trim(), { maxHeight: maxHeight() });
}

field.addEventListener('focus', () => {
  dress();
  if (picked()) field.select();
});
// The click that focuses the field would undo that selection, so repeat it once
let wasFocused = false;
field.addEventListener('pointerdown', () => { wasFocused = document.activeElement === field; });
field.addEventListener('click', () => { if (!wasFocused && picked()) field.select(); });
// Setting the caption can change the panel's height. If a press caused the blur, wait until it
// is over, or the button being pressed moves out from under the pointer.
let pressing = false;
addEventListener('pointerdown', () => { pressing = true; }, true);
for (const type of ['pointerup', 'pointercancel']) {
  addEventListener(type, () => { pressing = false; setTimeout(dress); }, true);
}
field.addEventListener('blur', () => { if (!pressing) dress(); });
field.addEventListener('input', show);

strips.forEach((strip, i) => {
  strip.setAttribute('role', 'button');
  const pick = event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    set(examples[i].prompt);
    show();
    dress();
    if (form.getBoundingClientRect().top < 0) form.scrollIntoView();
  };
  strip.addEventListener('click', pick);
  strip.addEventListener('keydown', event => { if (event.key === ' ') pick(event); });
});

let width = innerWidth;
addEventListener('resize', () => { if (innerWidth !== width) { width = innerWidth; dress(); } });
// Back may bring the field back with whatever was typed
addEventListener('pageshow', () => { update(); show(); dress(); });
