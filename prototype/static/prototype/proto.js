// PROTOTYPE ONLY. The yellow bar, and three browser patches the pages know nothing about:
// Imgflip pictures load from local copies, copying can be made to fail, and events are counted.
(() => {
  const cookie = name => document.cookie.match(`(?:^|; )${name}=([^;]*)`)?.[1];
  const scenarios = {
    'normal': 'Normal run, 12 library memes',
    'library-30': '30 library memes at once',
    'slow': 'Very slow: 60 s, then a 53 s gap',
    'library-0': 'Empty library (true today)',
    'ai-0': 'No AI memes',
    'nothing': 'Nothing comes back',
    'error': 'Server error partway',
    'error-first': 'Server error straight away',
    'drop': 'Connection drops partway',
    'junk': 'Some memes are broken',
  };

  const src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
  Object.defineProperty(HTMLImageElement.prototype, 'src', {
    ...src,
    set(url) {
      src.set.call(this, String(url).replace(/^https:\/\/i\.imgflip\.com\/(\w+)\.jpg$/, '/static/prototype/runs/$1.webp'));
    },
  });

  let failCopies = sessionStorage.protoFailCopies === '1';
  const exec = document.execCommand.bind(document);
  document.execCommand = (name, ...rest) => (name === 'copy' && failCopies ? false : exec(name, ...rest));
  if (navigator.clipboard) {
    const write = navigator.clipboard.writeText.bind(navigator.clipboard);
    navigator.clipboard.writeText = text => (failCopies ? Promise.reject(new Error('Prototype: copy blocked')) : write(text));
  }

  let report = () => {};
  const RealEventSource = window.EventSource;
  window.EventSource = class extends RealEventSource {
    constructor(url) {
      super(url);
      const started = performance.now();
      const seen = {};
      for (const type of ['sentiments', 'sentiment_meme', 'ai_meme', 'complete', 'error']) {
        this.addEventListener(type, () => {
          seen[type] = (seen[type] || 0) + 1;
          report(`${((performance.now() - started) / 1000).toFixed(1)} s: ` + Object.entries(seen).map(([k, n]) => `${k} ${n}`).join(', '));
        });
      }
      report('request sent');
    }
  };

  addEventListener('DOMContentLoaded', () => {
    const bar = document.createElement('details');
    bar.id = 'proto';
    bar.open = sessionStorage.protoOpen !== '0' && innerWidth >= 800;
    bar.innerHTML = `<summary>Prototype</summary>
      <label>Next run <select name="scenario">${Object.entries(scenarios).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
      <label>Speed <select name="speed"><option value="1">As recorded</option><option value="4">4 times</option><option value="20">20 times</option></select></label>
      <label><input type="checkbox"> Make copying fail</label>
      <output>no request on this page yet</output>`;
    for (const select of bar.querySelectorAll('select')) {
      select.value = cookie(select.name) || select.value;
      select.onchange = () => { document.cookie = `${select.name}=${select.value}; path=/; SameSite=Lax`; };
    }
    const box = bar.querySelector('input');
    box.checked = failCopies;
    box.onchange = () => { failCopies = box.checked; sessionStorage.protoFailCopies = failCopies ? '1' : '0'; };
    bar.ontoggle = () => { sessionStorage.protoOpen = bar.open ? '1' : '0'; };
    const last = bar.querySelector('output');
    report = text => { last.textContent = text; };
    document.body.append(bar);
  });
})();
