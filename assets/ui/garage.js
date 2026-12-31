/* ==========================================================================
   Desert Haul — garage and trailer screens
   HUD/screens lane. Self-contained: no imports, no framework, no build step.
   Loaded with <script defer>; exposes window.DesertGarage.

     DesertGarage.open('trucks',  { trucks, index })
     DesertGarage.close()
     DesertGarage.isOpen()
     DesertGarage.setStage(node)   // kept for compatibility; the stage is gone

   Every interaction fires one event so the game can wire real data later:

     document.addEventListener('garage:action', e => e.detail)
       { action: 'drive'|'exit'|'back'|'prev'|'next'|'tab'|'page'|'select',
         mode:   'trucks',
         index:  number,          // which truck / trailer is showing
         item:   object|null,     // the record behind it
         engineId: 'heavy'|'stock'|null,   // on 'drive': the sim's own engine id
         value:  any }            // tab id, page number, ...

   There is no economy in the sim, so there is no money on this screen: no
   balance, no price, no purchase. There are also no drivers and no garages,
   and one trailer model rather than a list, so the trailers screen is gone
   rather than filled with invented rows. The only action that changes the
   game is 'drive', which carries the engine id the game passes to setEngine.

   Preview without touching the game: index.html?garage=trucks
   ========================================================================== */
(() => {
  'use strict';

  function h(tag, cls, html) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (html != null) el.innerHTML = html;
    return el;
  }

  /* ------------------------------- icons -------------------------------- */
  const I = {
    left: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>',
    right: '<svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>',
    person: '<svg viewBox="0 0 24 24"><circle cx="12" cy="9" r="3.5"/><path d="M4.8 21c0-4.1 3.2-6.4 7.2-6.4s7.2 2.3 7.2 6.4"/></svg>'
  };

  const root = h('div');
  root.id = 'dhGarageRoot';

  /* --- truck selector ----------------------------------------------------- */
  const sTrucks = h('div', 'dh-screen');
  sTrucks.id = 'dhTrucks';
  sTrucks.innerHTML = `
    <button class="dh-tab dh-tab--exit" data-act="exit">${I.left} Exit</button>
    <div class="dh-card">
      <div class="dh-card__head">
        <div class="dh-badge dh-badge--sm" id="dhBadge">MOON</div>
        <div class="dh-card__name"><b id="dhModel">-</b><i id="dhCount">1/1</i></div>
      </div>
      <div class="dh-card__rows" id="dhRows"></div>
      <div class="dh-card__pick">
        <button class="dh-arrow" data-act="prev" aria-label="previous truck">${I.left}</button>
        <button class="dh-btn dh-btn--green dh-btn--wide" data-act="drive">Drive this truck</button>
        <button class="dh-arrow" data-act="next" aria-label="next truck">${I.right}</button>
      </div>
    </div>`;

  root.append(sTrucks);
  document.body.appendChild(root);

  /* ------------------------------- state -------------------------------- */
  const state = { mode: null, data: null, index: 0 };

  const q = (sel, r = root) => r.querySelector(sel);
  const all = (sel, r = root) => Array.from(r.querySelectorAll(sel));

  function currentList() {
    const d = state.data || {};
    return d.trucks || [];
  }
  function currentItem() { return currentList()[state.index] || null; }

  function emit(action, extra) {
    const detail = Object.assign({
      action, mode: state.mode, index: state.index, item: currentItem()
    }, extra || {});
    document.dispatchEvent(new CustomEvent('garage:action', { detail }));
  }

  /* ------------------------------ render -------------------------------- */
  function renderTruck() {
    const t = currentItem() || {};
    const list = currentList();
    q('#dhBadge').textContent = t.badge || '';
    q('#dhModel').textContent = t.model || '';
    q('#dhCount').textContent = (state.index + 1) + '/' + Math.max(1, list.length);
    /* only what the sim actually models: the engine is the one thing the game
       can honour, so it is the one thing the card claims */
    const rows = [['Engine', t.engineLabel]];
    q('#dhRows').innerHTML = rows
      .filter((r) => r[1] != null && r[1] !== '')
      .map((r) => `<div class="dh-spec__row"><span>${r[0]}</span><b>${r[1]}</b></div>`)
      .join('');
  }

  function render() {
    if (state.mode === 'trucks') renderTruck();
  }

  /* ------------------------------- open --------------------------------- */
  function open(mode, data) {
    state.mode = mode;
    state.data = data || {};
    state.index = Math.max(0, Math.min(data && data.index || 0, Math.max(0, (data.trucks || []).length - 1)));
    sTrucks.classList.add('on');
    document.body.classList.add('dh-garage-open');
    render();
  }

  function close() {
    state.mode = null;
    sTrucks.classList.remove('on');
    document.body.classList.remove('dh-garage-open');
  }

  /* ------------------------------ actions ------------------------------- */
  root.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const act = btn.dataset.act;
    const list = currentList();
    if (act === 'prev' || act === 'next') {
      if (!list.length) return;
      state.index = (state.index + (act === 'next' ? 1 : -1) + list.length) % list.length;
      render();
      emit(act);
      return;
    }
    if (act === 'exit' || act === 'back') { emit(act); close(); return; }
    if (act === 'drive') {
      /* the seam: the game reads engineId and calls setEngine with it */
      const it = currentItem() || {};
      emit('drive', { engineId: it.engineId || null });
      return;
    }
    emit(act);
  });

  window.addEventListener('keydown', (e) => {
    if (!state.mode) return;
    if (e.key === 'Escape') { emit('back'); close(); }
    if (e.key === 'ArrowLeft') { state.index = (state.index - 1 + currentList().length) % currentList().length; render(); emit('prev'); }
    if (e.key === 'ArrowRight') { state.index = (state.index + 1) % currentList().length; render(); emit('next'); }
  });

  window.DesertGarage = {
    open, close,
    isOpen: () => !!state.mode,
    setStage(node) {
      const stage = q('#dhStage');
      if (!stage) return;
      stage.innerHTML = '';
      if (node) stage.appendChild(node);
    }
  };

  /* --------------------------- preview hook ----------------------------- */
  const PREVIEW = {
    trucks: {
      index: 0,
      trucks: [
        { brand: 'Moon', badge: 'MOON', model: 'THA 620', engineLabel: '620 hp', engineId: 'heavy' },
        { brand: 'Moon', badge: 'MOON', model: 'THA 440', engineLabel: '440 hp', engineId: 'stock' }
      ]
    },
  };

  const want = new URLSearchParams(location.search).get('garage');
  if (want && PREVIEW[want]) {
    const start = () => open(want, PREVIEW[want]);
    if (document.readyState === 'complete') setTimeout(start, 300);
    else window.addEventListener('load', () => setTimeout(start, 300));
  }
})();
