// The prompt caption: the user's words in Anybody, every line stretched to the same width.

const LIMIT = 90;
const WIDTHS = [50, 75, 100, 125, 150];
const TIGHTEST = 78;            // below this the letters clog, and there is no visible stretch from 50
const MIN_SIZE = 24;
const LINE = 0.84;              // capitals only, so lines can sit close
const LINE_ACCENTED = 1.04;
const LINE_OTHER = 1.3;         // scripts Anybody lacks
const OTHER_SCRIPT = /[^\u0000-\u024F\u1E00-\u1EFF\u2000-\u206F\u20A0-\u20BF\u2122\u2212]/u;
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;

export const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

/** Cut text to a length on a whole word, adding an ellipsis if anything was lost. */
export function cut(text, limit) {
  const chars = [...text];
  if (chars.length <= limit) return text;
  const head = chars.slice(0, limit).join('');
  const space = head.lastIndexOf(' ');
  return (space > limit * 0.6 ? head.slice(0, space) : head).replace(/[\s,;:.\-]+$/, '') + '…';
}

// Pieces a line may break between: words, or characters where a script or a long word has no spaces
function pieces(text) {
  return text.split(/\s+/).filter(Boolean).flatMap(word => {
    const chars = [...new Intl.Segmenter().segment(word)].map(s => s.segment);
    const chunk = CJK.test(word) ? 1 : 18;
    if (chars.length <= chunk) return [{ text: word, glue: ' ' }];
    const parts = [];
    for (let i = 0; i < chars.length; i += chunk) parts.push({ text: chars.slice(i, i + chunk).join(''), glue: i ? '' : ' ' });
    return parts;
  });
}

const join = words => words.map((w, i) => (i ? w.glue : '') + w.text).join('');

// Split into `count` lines as even in length as possible
function balance(words, count) {
  const at = [0];
  words.forEach((w, i) => at.push(at[i] + w.width));
  const average = at[words.length] / count;
  const best = Array.from({ length: count + 1 }, () => Array(words.length + 1).fill(null));
  best[0][0] = { cost: 0 };
  for (let line = 1; line <= count; line++) {
    for (let end = line; end <= words.length; end++) {
      for (let start = line - 1; start < end; start++) {
        const before = best[line - 1][start];
        if (!before) continue;
        const cost = before.cost + (at[end] - at[start] - average) ** 2;
        if (!best[line][end] || cost < best[line][end].cost) best[line][end] = { cost, start };
      }
    }
  }
  const lines = [];
  for (let line = count, end = words.length; line; line--) {
    const { start } = best[line][end];
    lines.unshift(join(words.slice(start, end)));
    end = start;
  }
  return lines;
}

// Real widths at 100px, laid out in one go
function measure(host, items) {
  const box = document.createElement('div');
  box.className = 'caption-measure';
  const spans = items.map(({ text, stretch }) => {
    const span = document.createElement('span');
    span.textContent = text;
    span.style.fontStretch = stretch + '%';
    box.append(span);
    return span;
  });
  host.append(box);
  const widths = spans.map(s => s.getBoundingClientRect().width);
  box.remove();
  return widths;
}

const widthAt = (curve, stretch) => {
  const i = Math.min(WIDTHS.length - 2, Math.max(0, WIDTHS.findIndex(w => w >= stretch) - 1));
  return curve[i] + (curve[i + 1] - curve[i]) * (stretch - WIDTHS[i]) / 25;
};
const stretchFor = (curve, width) => {
  if (width <= curve[0]) return 50;
  if (width >= curve[4]) return 150;
  const i = curve.findIndex(w => w >= width) - 1;
  return WIDTHS[i] + 25 * (width - curve[i]) / (curve[i + 1] - curve[i] || 1);
};

function fit(host, text, width, maxHeight) {
  const words = pieces(text);
  measure(host, words.map(w => ({ text: w.text + (w.glue && '\u00a0'), stretch: 100 }))).forEach((w, i) => { words[i].width = w; });

  const options = [];
  for (let count = 1; count <= Math.min(words.length, 9); count++) options.push(balance(words, count));
  const flat = options.flat();
  const all = measure(host, flat.flatMap(line => WIDTHS.map(stretch => ({ text: line, stretch }))));
  const curves = new Map(flat.map((line, i) => [line, all.slice(i * 5, i * 5 + 5)]));

  const lineHeight = OTHER_SCRIPT.test(text) ? LINE_OTHER : /[^\u0000-\u007F\u2010-\u2026]/.test(text) ? LINE_ACCENTED : LINE;
  const rate = limit => options.map(lines => {
    const widest = Math.max(...lines.map(l => widthAt(curves.get(l), TIGHTEST)));
    const shortest = Math.min(...lines.map(l => curves.get(l)[4]));
    const size = Math.min(100 * width / widest, limit / (lines.length * lineHeight));
    const filled = Math.min(1, shortest * size / 100 / width);
    return { lines, size, score: size * filled ** 3 };
  }).reduce((a, b) => (b.score > a.score ? b : a));

  let choice = rate(maxHeight);
  if (choice.size < MIN_SIZE) choice = rate(Infinity);  // a long prompt gets a taller caption, not tiny type
  return choice.lines.map(line => {
    const curve = curves.get(line);
    const stretch = stretchFor(curve, 100 * width / choice.size);
    const reached = widthAt(curve, stretch) * choice.size / 100;
    // Scripts that cannot stretch are scaled instead
    const scale = OTHER_SCRIPT.test(line) ? Math.min(1.8, width / reached) : Math.min(1, width / reached);
    return { line, stretch, size: choice.size * scale, lineHeight };
  });
}

/** Set `text` in `host`. Call again on resize. */
export async function setCaption(host, text, { maxHeight, animate = false }) {
  const ticket = host.ticket = Symbol();
  await document.fonts.load('900 100px Anybody', text).catch(() => {});
  if (host.ticket !== ticket || !host.clientWidth) return;

  const lines = fit(host, cut(text, LIMIT), host.clientWidth, maxHeight);
  const full = document.createElement('span');
  full.className = 'vh';
  full.textContent = text;
  const spans = lines.map(({ line, stretch, size, lineHeight }) => {
    const span = document.createElement('span');
    span.className = 'caption-line';
    span.ariaHidden = 'true';
    span.textContent = line;
    span.style.cssText = `font-size:${size.toFixed(2)}px;line-height:${lineHeight};font-stretch:${stretch.toFixed(2)}%`;
    return span;
  });
  host.replaceChildren(full, ...spans);

  if (animate && !reducedMotion.matches) {
    spans.forEach((span, i) => span.animate(
      { fontStretch: ['50%', span.style.fontStretch] },
      { duration: 350, delay: 50 * i, easing: 'cubic-bezier(.35,.2,.2,1)', fill: 'backwards' }));
  }
}
