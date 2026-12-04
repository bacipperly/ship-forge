// Explorer hook: lets the gallery (explorer.html) control any effect page it embeds.
// Load it first in <head>, before any other script, so it can wrap the animation clock.
//
// What it adds, without touching the effect code:
//   - pause / resume / single-frame step (wraps requestAnimationFrame)
//   - playback speed (a virtual clock behind performance.now() and the rAF timestamp)
//   - an fps readout posted to the parent
//   - "stage" mode: the effect's canvas (or Phaser #game) fills the window, controls hidden
//
// Initial state can come from the page URL hash: effect.html#fx=stage,paused,speed=0.5
// After that the parent sends: postMessage({ fxHost: 1, paused, speed, stage, step }, '*')
// Opened on its own (no parent, no hash) the page behaves exactly as before.
(function () {
  if (window.__fxHook) return;
  const H = (window.__fxHook = { paused: false, speed: 1, stage: false });

  // ---------- initial state from #fx=... ----------
  const m = /fx=([^&]*)/.exec(location.hash);
  if (m) {
    m[1].split(',').forEach(tok => {
      if (tok === 'stage') H.stage = true;
      else if (tok === 'paused') H.paused = true;
      else if (tok.startsWith('speed=')) H.speed = Math.max(0, parseFloat(tok.slice(6)) || 1);
    });
  }

  // ---------- virtual clock ----------
  const perf = window.performance;
  const realNow = perf.now.bind(perf);
  let vBase = realNow(), rAnchor = vBase;
  const vnow = () => (H.paused ? vBase : vBase + (realNow() - rAnchor) * H.speed);
  const rebase = () => { vBase = vnow(); rAnchor = realNow(); };
  try { perf.now = vnow; } catch (e) { /* read-only in some engines: speed then only affects rAF timestamps */ }

  // ---------- requestAnimationFrame wrapper ----------
  const rRAF = window.requestAnimationFrame.bind(window);
  const rCAF = window.cancelAnimationFrame.bind(window);
  const pending = new Map();   // our id -> { cb, real }
  let held = [];               // ids waiting while paused
  let nid = 0, frames = 0;

  function fire(id, e) { pending.delete(id); frames++; e.cb(vnow()); }
  function arm(id, e) {
    e.real = rRAF(() => {
      if (!pending.has(id)) return;
      if (H.paused) held.push(id); else fire(id, e);
    });
  }
  window.requestAnimationFrame = function (cb) {
    const id = ++nid, e = { cb, real: 0 };
    pending.set(id, e);
    if (H.paused) held.push(id); else arm(id, e);
    return id;
  };
  window.cancelAnimationFrame = function (id) {
    const e = pending.get(id);
    if (!e) return;
    if (e.real) rCAF(e.real);
    pending.delete(id);
  };

  function setPaused(p) {
    if (p === H.paused) return;
    rebase();
    H.paused = p;
    rAnchor = realNow();
    if (!p) { const ids = held; held = []; ids.forEach(id => { const e = pending.get(id); if (e) arm(id, e); }); }
  }
  function step() {
    if (!H.paused) return;
    vBase += 1000 / 60;
    const ids = held; held = [];
    ids.forEach(id => { const e = pending.get(id); if (e) fire(id, e); });
  }
  function setSpeed(s) { rebase(); H.speed = s; }

  // ---------- stage mode ----------
  const css = document.createElement('style');
  css.textContent =
    'html.fx-stage,html.fx-stage body{overflow:hidden!important;height:100%!important;margin:0!important}' +
    // ids are doubled (#pc#pc) so these outrank the side-panel layout's narrow-screen rules, which are more specific
    'html.fx-stage .fx-panel{display:none!important}' +
    'html.fx-stage #pc#pc,html.fx-stage #c#c,html.fx-stage #game#game{position:fixed!important;inset:0!important;width:100vw!important;' +
    'height:100vh!important;max-width:none!important;margin:0!important;border-radius:0!important;aspect-ratio:auto!important;z-index:2147483000}' +
    'html.fx-stage #game#game{display:flex!important;align-items:center!important;background:#05060c}' +
    'html.fx-stage .fx-toast{display:none!important}';
  (document.head || document.documentElement).appendChild(css);
  function setStage(on) {
    H.stage = on;
    document.documentElement.classList.toggle('fx-stage', on);
    // canvases resize on their next frame; Phaser's scale manager listens for window resize
    setTimeout(() => window.dispatchEvent(new Event('resize')), 30);
  }
  if (H.stage) document.documentElement.classList.add('fx-stage');

  // ---------- talk to the parent ----------
  const inFrame = window.parent !== window;
  const post = msg => { if (inFrame) window.parent.postMessage(Object.assign({ fxHook: 1 }, msg), '*'); };

  // ---------- the demo's own controls: read them, and set them from outside ----------
  // Kinds: range (slider), cycle (a button whose label cycles "Name: value"), toggle (Phaser
  // buttons that gain class "on"), choice (a group of [data-m]/[data-t]/[data-mode] buttons),
  // action (one-shot buttons like Burst). Buttons ending in ↗ (copy-a-prompt) are skipped.
  const TOGGLE_IDS = ['night', 'calm', 'misreg', 'colour', 'clusterColour', 'turn'];
  const TEXT_CYCLES = { thr: 'Thrusters', blurDir: 'Blur direction' };
  const CHOICE_ATTRS = ['m', 't', 'mode'];
  const CHOICE_LABELS = { m: 'Shading', t: 'Planet', mode: 'Marks' };
  let controls = null;           // [{ k, kind, label, el?, ... }]
  const choiceVal = {};          // effects pages don't show which choice is active, so track it

  const labelFor = el => {
    const l = el.id && document.querySelector('label[for="' + el.id + '"]');
    return l ? l.textContent.trim() : el.id;
  };
  function cycleRead(el) {
    const t = el.textContent.trim();
    if (TEXT_CYCLES[el.id]) {
      const m2 = /^(.*?)\s+(on|off)$/i.exec(t);
      return m2 ? m2[2].toLowerCase() : t;
    }
    const i = t.indexOf(':');
    return t.slice(i + 1).trim();
  }
  function read(c) {
    if (c.kind === 'range') return +c.el.value;
    if (c.kind === 'cycle') return cycleRead(c.el);
    if (c.kind === 'toggle') return c.el.classList.contains('on');
    if (c.kind === 'choice') return choiceVal[c.attr];
    if (c.kind === 'color') return c.el.value;
    return null;
  }
  function scan() {
    const list = [];
    document.querySelectorAll('input[type=range]').forEach(el => {
      if (!el.id) return;
      list.push({ k: 'range:' + el.id, kind: 'range', label: labelFor(el), el, min: +el.min || 0, max: +el.max || 100, step: +el.step || 1 });
    });
    document.querySelectorAll('input[type=color]').forEach(el => {
      if (el.id) list.push({ k: 'color:' + el.id, kind: 'color', label: labelFor(el), el });
    });
    CHOICE_ATTRS.forEach(a => {
      const bs = [...document.querySelectorAll('button[data-' + a + ']')];
      if (!bs.length) return;
      const on = bs.find(b => b.classList.contains('on')) || bs[0];
      if (choiceVal[a] == null) choiceVal[a] = on.dataset[a];
      bs.forEach(b => b.addEventListener('click', () => { choiceVal[a] = b.dataset[a]; }));
      list.push({ k: 'choice:' + a, kind: 'choice', attr: a, label: CHOICE_LABELS[a] || 'Mode',
        options: bs.map(b => ({ v: b.dataset[a], label: b.textContent.trim() })) });
    });
    document.querySelectorAll('button').forEach(el => {
      const t = el.textContent.trim();
      if (!el.id || /↗/.test(t) || CHOICE_ATTRS.some(a => el.hasAttribute('data-' + a))) return;
      if (TOGGLE_IDS.includes(el.id)) list.push({ k: 'toggle:' + el.id, kind: 'toggle', label: t, el });
      else if (TEXT_CYCLES[el.id] || /^[^:]{2,30}:\s*\S/.test(t)) {
        // discover the options by clicking round the cycle once (it ends where it started)
        const label = TEXT_CYCLES[el.id] || t.slice(0, t.indexOf(':')).trim();
        list.push({ k: 'cycle:' + el.id, kind: 'cycle', label, el, options: probe(el) });
      } else list.push({ k: 'action:' + el.id, kind: 'action', label: t, el });
    });
    controls = list;
  }
  function values() {
    const v = {};
    (controls || []).forEach(c => { if (c.kind !== 'action') v[c.k] = read(c); });
    return v;
  }
  function apply(set) {
    if (!controls) return;
    // choices first: they can reset other controls (e.g. picking a gas giant turns rings on)
    const order = { choice: 0, cycle: 1, toggle: 2, range: 3, color: 3 };
    controls.filter(c => c.k in set && c.kind !== 'action').sort((a, b) => order[a.kind] - order[b.kind]).forEach(c => {
      const want = set[c.k];
      if (c.kind === 'color') { c.el.value = want; c.el.dispatchEvent(new Event('input', { bubbles: true })); return; }
      if (c.kind === 'range') { c.el.value = want; c.el.dispatchEvent(new Event('input', { bubbles: true })); c.el.dispatchEvent(new Event('change', { bubbles: true })); }
      else if (c.kind === 'cycle') { for (let i = 0; i < 40 && cycleRead(c.el) !== String(want); i++) c.el.click(); }
      else if (c.kind === 'toggle') { if (c.el.classList.contains('on') !== !!want) c.el.click(); }
      else if (c.kind === 'choice') { const b = document.querySelector('button[data-' + c.attr + '="' + want + '"]'); if (b) b.click(); }
    });
  }
  // ---------- split controls: show every option instead of a button you click to guess ----------
  // Each "Name: value" cycling button becomes a labelled row of all its values with the current one
  // highlighted. The original button stays in the page, hidden, and still does the work: picking an
  // option clicks it round until its label matches, so the effect code needs no changes.
  function isCycle(el) {
    const t = el.textContent.trim();
    return !!el.id && !/↗/.test(t) && !CHOICE_ATTRS.some(a => el.hasAttribute('data-' + a)) && !TOGGLE_IDS.includes(el.id) &&
      (!!TEXT_CYCLES[el.id] || /^[^:]{2,30}:\s*\S/.test(t));
  }
  function probe(el) {
    if (el._fxOptions) return el._fxOptions;
    const start = cycleRead(el), options = [start];
    for (let i = 0; i < 40; i++) {
      el.click();
      const v = cycleRead(el);
      if (v === start) break;
      if (!options.includes(v)) options.push(v);
    }
    for (let i = 0; i < 40 && cycleRead(el) !== start; i++) el.click();
    // some Phaser buttons only update once the scene exists: an on/off label still has two options
    if (options.length < 2 && /^(on|off)$/i.test(start)) options.splice(0, 1, 'on', 'off');
    // put known scales in their natural order rather than "wherever the cycle started"
    const SCALES = [['off', 'on'], ['low', 'medium', 'high'], ['day', 'night']];
    const scale = SCALES.find(sc => options.every(o => sc.includes(o.toLowerCase())));
    if (scale) options.sort((a, b) => scale.indexOf(a.toLowerCase()) - scale.indexOf(b.toLowerCase()));
    el._fxOptions = options;
    return options;
  }
  function splitControls() {
    const s = document.createElement('style');
    s.textContent =
      '.fx-seg{display:flex;align-items:center;gap:6px 10px;flex-wrap:wrap}' +
      'main.fx .fx-seg{grid-column:1/-1}' +
      '.fx-seg .fx-seg-l{font-size:13px;opacity:.72;min-width:64px}' +
      '.fx-seg .fx-seg-o{display:inline-flex;flex-wrap:wrap}' +
      '.fx-seg .fx-seg-o>button{border-radius:0;margin:0 0 0 -1px;min-width:0}' +
      '.fx-seg .fx-seg-o>button:first-child{border-radius:8px 0 0 8px;margin-left:0}' +
      '.fx-seg .fx-seg-o>button:last-child{border-radius:0 8px 8px 0}' +
      '.fx-seg-orig{display:none!important}' +
      'main.fx .fx-seg .fx-seg-o>button[aria-pressed="true"],main.fx button[data-m][aria-pressed="true"],main.fx button[data-t][aria-pressed="true"]' +
      '{background:rgba(244,212,138,.16);color:#f4d48a;border-color:rgba(244,212,138,.6);position:relative;z-index:1}';
    document.head.appendChild(s);

    document.querySelectorAll('button[id]').forEach(el => {
      if (!isCycle(el)) return;
      const options = probe(el);
      if (options.length < 2) return;
      const t = el.textContent.trim();
      const label = TEXT_CYCLES[el.id] || t.slice(0, t.indexOf(':')).trim();
      const seg = document.createElement('div');
      seg.className = 'fx-seg'; seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', label);
      seg.innerHTML = '<span class="fx-seg-l"></span><span class="fx-seg-o"></span>';
      seg.firstChild.textContent = label;
      const row = seg.lastChild;
      const btns = options.map(o => {
        const b = document.createElement('button');
        b.type = 'button'; b.textContent = o; b.dataset.fxOpt = o;
        b.onclick = () => { for (let i = 0; i < 40 && cycleRead(el) !== o; i++) el.click(); paint(); };
        row.appendChild(b);
        return b;
      });
      function paint() {
        const v = cycleRead(el);
        btns.forEach(b => { const on = b.dataset.fxOpt === v; b.setAttribute('aria-pressed', on); b.classList.toggle('on', on); });
      }
      el.parentNode.insertBefore(seg, el);
      el.classList.add('fx-seg-orig');
      // keep in step when the page changes the label itself (e.g. picking a gas giant turns rings on)
      new MutationObserver(paint).observe(el, { childList: true, characterData: true, subtree: true });
      paint();
    });

    // mode groups ([data-m] / [data-t]) on the shader pages never showed which one was active
    CHOICE_ATTRS.forEach(a => {
      const bs = [...document.querySelectorAll('button[data-' + a + ']')];
      if (!bs.length) return;
      const paint = v => bs.forEach(b => b.setAttribute('aria-pressed', b.dataset[a] === String(v)));
      const on = bs.find(b => b.classList.contains('on')) || bs[0];
      if (choiceVal[a] == null) choiceVal[a] = on.dataset[a];
      paint(choiceVal[a]);
      bs.forEach(b => b.addEventListener('click', () => { choiceVal[a] = b.dataset[a]; paint(b.dataset[a]); }));
    });
  }
  // ---------- side-panel layout: the effect is the biggest thing on screen ----------
  // On wide screens the effect fills the window and its controls sit in a scrolling panel on the right;
  // on narrow screens they stack, with the effect taller than before. The class goes on <html> now, so
  // the canvas already has its big size when the page's own script first measures it.
  document.documentElement.classList.add('fx-side');
  const lay = document.createElement('style');
  lay.textContent =
    '@media (min-width:860px){' +
    'html.fx-side,html.fx-side body{height:100%;margin:0}' +
    'html.fx-side .fx-host{display:grid!important;grid-template-columns:minmax(0,1fr) 330px;gap:16px;max-width:none!important;' +
    'margin:0!important;padding:12px!important;height:100vh;box-sizing:border-box;align-items:start}' +
    'html.fx-side main.fx>#pc,html.fx-side main.fx>#c,html.fx-side main.fx>#wrap,html.fx-side body>#game' +
    '{width:100%!important;height:calc(100vh - 24px)!important;max-width:none!important;aspect-ratio:auto!important;margin:0!important}' +
    'html.fx-side main.fx>#wrap>canvas{height:100%!important}' +
    'html.fx-side .fx-panel{overflow-y:auto;max-height:calc(100vh - 24px);padding:2px 6px 12px 2px;box-sizing:border-box}' +
    'html.fx-side .fx-panel>*:first-child{margin-top:0!important}}' +
    '@media (max-width:859px){' +
    'html.fx-side main.fx>#pc,html.fx-side main.fx>#c,html.fx-side main.fx>#wrap{height:62vh!important}' +
    'html.fx-side main.fx>#wrap>canvas{height:100%!important}}';
  (document.head || document.documentElement).appendChild(lay);
  function sideLayout() {
    const stage = document.querySelector('main.fx>#wrap, main.fx>#pc, main.fx>#c, body>#game');
    if (!stage) return;
    const host = stage.parentElement;
    const panel = document.createElement('div');
    panel.className = 'fx-panel';
    [...host.children].forEach(ch => {
      if (ch === stage || ch.tagName === 'SCRIPT' || ch.tagName === 'STYLE' || ch.classList.contains('sr-only') || ch.classList.contains('fx-toast')) return;
      panel.appendChild(ch);
    });
    host.appendChild(panel);
    host.classList.add('fx-host');
    setTimeout(() => window.dispatchEvent(new Event('resize')), 60);
  }

  // ---------- scrubbing: drag a slider's name or its value sideways to change it ----------
  // Like design tools: hover the label or the readout (the cursor turns into a sideways arrow), then drag.
  // The whole range spans about 240px; hold Shift for fine steps. A plain click still focuses the slider.
  function scrubbable(root) {
    if (!document.getElementById('fx-scrub-css')) {
      const st = document.createElement('style'); st.id = 'fx-scrub-css';
      st.textContent = '.fx-scrub{cursor:ew-resize!important;user-select:none;-webkit-user-select:none;touch-action:none}' +
        '.fx-scrub:hover,.fx-scrubbing{color:#f4d48a!important}' +
        'html.fx-scrub-on,html.fx-scrub-on *{cursor:ew-resize!important;user-select:none!important}';
      document.head.appendChild(st);
    }
    (root || document).querySelectorAll('input[type=range]').forEach(el => {
      if (el._fxScrub) return; el._fxScrub = 1;
      const handles = [];
      if (el.id) { const l = document.querySelector('label[for="' + el.id + '"]'); if (l) handles.push(l); const o = document.getElementById(el.id + 'o'); if (o) handles.push(o); }
      const nx = el.nextElementSibling; if (nx && /^(SPAN|OUTPUT)$/.test(nx.tagName) && !handles.includes(nx)) handles.push(nx);
      handles.forEach(hd => attachScrub(hd, el));
    });
  }
  function attachScrub(hd, el) {
    hd.classList.add('fx-scrub'); hd.title = hd.title || 'Drag sideways to change (Shift for fine steps)';
    let start = null;
    hd.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      start = { x: e.clientX, v: +el.value, moved: false, id: e.pointerId };
      try { hd.setPointerCapture(e.pointerId); } catch (_) {}
    });
    hd.addEventListener('pointermove', e => {
      if (!start || e.pointerId !== start.id) return;
      const dx = e.clientX - start.x;
      if (!start.moved && Math.abs(dx) < 3) return;
      if (!start.moved) { start.moved = true; hd.classList.add('fx-scrubbing'); document.documentElement.classList.add('fx-scrub-on'); }
      const min = +el.min || 0, max = el.max === '' ? 100 : +el.max, stp = +el.step || 1;
      let v = start.v + dx * (max - min) / 240 * (e.shiftKey ? .1 : 1);
      v = Math.round((v - min) / stp) * stp + min;
      v = Math.max(min, Math.min(max, v));
      const str = String(+v.toFixed(6));
      if (el.value !== str) { el.value = str; el.dispatchEvent(new Event('input', { bubbles: true })); }
      e.preventDefault();
    });
    const end = e => {
      if (!start) return;
      if (start.moved) { el.dispatchEvent(new Event('change', { bubbles: true })); e.preventDefault(); hd.addEventListener('click', ev => ev.preventDefault(), { once: true, capture: true }); }
      start = null; hd.classList.remove('fx-scrubbing'); document.documentElement.classList.remove('fx-scrub-on');
    };
    hd.addEventListener('pointerup', end); hd.addEventListener('pointercancel', end);
  }
  H.scrubbable = scrubbable;

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => { splitControls(); sideLayout(); scrubbable(); });
  else { splitControls(); sideLayout(); scrubbable(); }

  const describe = () => (controls || []).map(c => {
    const o = { k: c.k, kind: c.kind, label: c.label };
    if (c.kind === 'range') Object.assign(o, { min: c.min, max: c.max, step: c.step });
    if (c.options) o.options = c.options;
    return o;
  });
  let reportT;
  function report() { clearTimeout(reportT); reportT = setTimeout(() => post({ type: 'controls', controls: describe(), values: values() }), 60); }
  let pendingSet = null;
  window.addEventListener('load', () => setTimeout(() => {
    const defaults = (scan(), values());
    post({ type: 'controls', controls: describe(), values: defaults, defaults });
    if (pendingSet) { apply(pendingSet); pendingSet = null; report(); }
    // the viewer may also use the page's own controls (full-page mode)
    document.addEventListener('input', report, true);
    document.addEventListener('click', report, true);
  }, 700));

  window.addEventListener('message', e => {
    const d = e.data;
    if (!d || d.fxHost !== 1) return;
    if (typeof d.speed === 'number') setSpeed(d.speed);
    if (typeof d.paused === 'boolean') setPaused(d.paused);
    if (typeof d.stage === 'boolean' && d.stage !== H.stage) setStage(d.stage);
    if (d.step) step();
    if (d.set) { if (controls) { apply(d.set); report(); } else pendingSet = Object.assign(pendingSet || {}, d.set); }
    if (d.action && controls) { const c = controls.find(x => x.k === d.action); if (c) c.el.click(); }
  });

  let lastT = realNow();
  setInterval(() => {
    const t = realNow();
    post({ type: 'fps', fps: H.paused ? 0 : Math.round((frames * 1000) / (t - lastT)), paused: H.paused });
    frames = 0; lastT = t;
  }, 500);

  window.addEventListener('DOMContentLoaded', () => post({ type: 'ready', title: document.title }));
})();
