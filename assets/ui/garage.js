/* ==========================================================================
   Desert Haul — garage and trailer screens
   HUD/screens lane. Self-contained: no imports, no framework, no build step.
   Loaded with <script defer>; exposes window.DesertGarage.

     DesertGarage.open('trucks',  { balance, trucks, index })
     DesertGarage.open('trailers',{ balance, trailers, index })
     DesertGarage.open('trailer', { balance, trailers, index })
     DesertGarage.close()
     DesertGarage.isOpen()
     DesertGarage.setStage(node)   // drop the 3D truck render into the bay

   Every interaction fires one event so the game can wire real data later:

     document.addEventListener('garage:action', e => e.detail)
       { action: 'purchase'|'customize'|'tradein'|'sell'|'configure'|'drive'
                |'exit'|'back'|'dealer'|'prev'|'next'|'tab'|'page',
         mode:   'trucks'|'trailers'|'trailer',
         index:  number,          // which truck / trailer is showing
         item:   object|null,     // the record behind it
         value:  any }            // tab id, page number, ...

   Preview without touching the game: index.html?garage=trucks
                                        index.html?garage=trailers
                                        index.html?garage=trailer
   ========================================================================== */
(() => {
  'use strict';

  const money = (n) => '\u20ac ' + Number(n || 0).toLocaleString('en-US');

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
    cart: '<svg viewBox="0 0 24 24"><path d="M3 4h2.2l2.3 10.6h10.1L20 7H6"/><circle cx="9.2" cy="19" r="1.5"/><circle cx="17.2" cy="19" r="1.5"/></svg>',
    trailer: '<svg viewBox="0 0 24 24"><path d="M2.5 7.5h13v7h-13z"/><path d="M15.5 10.5h3.4l2.1 2.6v1.4h-5.5z"/><circle cx="6" cy="17.4" r="1.7"/><circle cx="11" cy="17.4" r="1.7"/><circle cx="18" cy="17.4" r="1.7"/></svg>',
    garage: '<svg viewBox="0 0 24 24"><path d="M3 20V8.6L12 4l9 4.6V20h-4.4v-6.2H7.4V20z"/></svg>',
    drivers: '<svg viewBox="0 0 24 24"><circle cx="9" cy="7.6" r="2.7"/><path d="M3.4 19.4c0-3.4 2.5-5.3 5.6-5.3s5.6 1.9 5.6 5.3z"/><circle cx="17" cy="8.6" r="2.2"/><path d="M13.6 19.4c.2-2.8 1.9-4.4 4.3-4.4 1.9 0 3.5 1.2 4 3.2z"/></svg>',
    trucks: '<svg viewBox="0 0 24 24"><path d="M2 15.4V8h10.6v7.4z"/><path d="M12.6 10.4h4.2l3.2 3.2v1.8h-7.4z"/><circle cx="6" cy="17.6" r="1.8"/><circle cx="17" cy="17.6" r="1.8"/></svg>',
    person: '<svg viewBox="0 0 24 24"><circle cx="12" cy="9" r="3.5"/><path d="M4.8 21c0-4.1 3.2-6.4 7.2-6.4s7.2 2.3 7.2 6.4"/></svg>'
  };

  /* trailer art: a plain side view, stands in until the render lanes supply
     real thumbnails */
  function trailerArt(kind) {
    const body = { lowbed: '#b8402a', curtain: '#7d97c4', open: '#dedede', oversize: '#dedede' }[kind] || '#dedede';
    const axles = kind === 'lowbed' ? [56, 68, 80] : [70, 82];
    const box = (kind === 'curtain' || kind === 'open' || kind === 'oversize')
      ? `<rect x="6" y="5" width="100" height="29" rx="1.5" fill="${body}"/>
         <rect x="6" y="5" width="100" height="29" rx="1.5" fill="none" stroke="rgba(0,0,0,.18)"/>`
      : '';
    const deck = kind === 'lowbed'
      ? `<rect x="6" y="26" width="104" height="5" rx="1" fill="${body}"/>` : '';
    return `<svg viewBox="0 0 120 56" preserveAspectRatio="xMidYMid meet">
      ${box}${deck}
      <rect x="6" y="${kind === 'lowbed' ? 32 : 35}" width="104" height="4" rx="1" fill="#3b3b3b"/>
      ${axles.map((x) => `<circle cx="${x}" cy="43" r="7" fill="#191919"/>
        <circle cx="${x}" cy="43" r="2.6" fill="#9a9a9a"/>`).join('')}
      <rect x="106" y="20" width="8" height="15" rx="1" fill="#4a4a4a"/>
    </svg>`;
  }

  /* ------------------------------ markup -------------------------------- */
  function bay() {
    return `<div class="dh-bay">
      <div class="dh-bay__wall"></div>
      <div class="dh-bay__door"></div>
      <div class="dh-bay__glow"></div>
      <div class="dh-bay__floor"></div>
      <div class="dh-bay__lamp" style="left:22%"></div>
      <div class="dh-bay__lamp" style="left:44%"></div>
      <div class="dh-bay__lamp" style="left:64%"></div>
      <div class="dh-bay__shaft" style="left:18%"></div>
      <div class="dh-bay__shaft" style="left:50%"></div>
      <div class="dh-stage" id="dhStage"></div>
    </div>`;
  }

  const root = h('div');
  root.id = 'dhGarageRoot';

  /* --- truck dealer ----------------------------------------------------- */
  const sTrucks = h('div', 'dh-screen');
  sTrucks.id = 'dhTrucks';
  sTrucks.innerHTML = `${bay()}
    <button class="dh-tab dh-tab--exit" data-act="exit">${I.left} Exit</button>
    <div class="dh-balance">Your Balance: <b id="dhBal">\u20ac 0</b>
      <span class="dh-cart">${I.cart}</span></div>
    <aside class="dh-spec">
      <div class="dh-spec__top">
        <div class="dh-spec__code" id="dhCode">THA</div>
        <div class="dh-badge" id="dhBadge">MOON</div>
      </div>
      <div class="dh-spec__rows" id="dhRows"></div>
      <button class="dh-btn dh-btn--white dh-btn--wide" data-act="customize">
        <span class="chev"></span>Customize</button>
      <div class="dh-spec__total">Total Price: <b id="dhTotal">\u20ac 0</b></div>
      <div class="dh-spec__actions">
        <button class="dh-btn dh-btn--dark" data-act="tradein">Trade In</button>
        <button class="dh-btn dh-btn--green" data-act="purchase">Purchase</button>
      </div>
    </aside>
    <div class="dh-picker">
      <button class="dh-arrow" data-act="prev" aria-label="previous truck">${I.left}</button>
      <div class="dh-picker__brand">
        <div class="dh-badge dh-badge--sm" id="dhBadgeSm">MOON</div>
        <div class="dh-picker__name" id="dhBrand">Moon</div>
      </div>
      <div class="dh-picker__model"><b id="dhModel">THA</b><i id="dhCount">1/1</i></div>
      <button class="dh-arrow" data-act="next" aria-label="next truck">${I.right}</button>
    </div>`;

  /* --- trailer list ----------------------------------------------------- */
  const sTrailers = h('div', 'dh-screen');
  sTrailers.id = 'dhTrailers';
  sTrailers.innerHTML = `
    <div class="dh-bay" style="background:radial-gradient(80% 70% at 30% 20%,#123240 0%,#0b1c26 55%,#07131a 100%)"></div>
    <button class="dh-tab dh-tab--back" data-act="back">${I.left} Back</button>
    <nav class="dh-nav">
      <button class="on" data-act="tab" data-tab="trailers">${I.trailer}Trailers</button>
      <button data-act="tab" data-tab="garages">${I.garage}Garages</button>
      <button data-act="tab" data-tab="drivers">${I.drivers}Drivers</button>
      <button data-act="tab" data-tab="trucks">${I.trucks}Trucks</button>
    </nav>
    <div class="dh-head">Owned Trailers</div>
    <button class="dh-dealer-btn" data-act="dealer">${I.cart} Trailer Dealer</button>
    <div class="dh-list" id="dhList"></div>
    <aside class="dh-panel">
      <div class="dh-panel__img" id="dhPanelArt"></div>
      <div class="dh-panel__name" id="dhPanelName">-</div>
      <div class="dh-panel__specs">
        <div><span>Axle Count</span><b id="dhAxles">-</b></div>
        <div><span>Weight</span><b id="dhWeight">-</b></div>
      </div>
      <div class="dh-panel__owner">
        ${I.garage}<span id="dhPGarage">-</span><em id="dhPDriver">-</em>${I.drivers}
      </div>
      <div class="dh-panel__actions">
        <button class="dh-btn dh-btn--dark" data-act="sell">Sell</button>
        <button class="dh-btn dh-btn--teal" data-act="configure">Configure</button>
        <button class="dh-btn dh-btn--dark" data-act="drive">Drive</button>
      </div>
    </aside>
    <div class="dh-pager">
      <button data-act="page" data-page="-1">\u2039</button>
      <span id="dhPage">1</span>
      <button data-act="page" data-page="1">\u203a</button>
    </div>`;

  /* --- trailer dealer --------------------------------------------------- */
  const sTrailer = h('div', 'dh-screen');
  sTrailer.id = 'dhTrailer';
  sTrailer.innerHTML = `${bay()}
    <button class="dh-tab dh-tab--exit" data-act="exit">${I.left} Exit</button>
    <div class="dh-balance">Your Balance: <b id="dhBal2">\u20ac 0</b>
      <span class="dh-cart">${I.cart}</span></div>
    <aside class="dh-spec" style="top:auto;height:auto;padding-top:12px">
      <div class="dh-spec__total">Total Price: <b id="dhTotal2">\u20ac 0</b></div>
      <div class="dh-spec__actions">
        <button class="dh-btn dh-btn--white" data-act="customize"><span class="chev"></span>Customize</button>
        <button class="dh-btn dh-btn--green" data-act="purchase">Purchase</button>
      </div>
    </aside>
    <div class="dh-td-name">
      <button class="dh-arrow" data-act="prev">${I.left}</button>
      <span id="dhTdName">-</span>
      <button class="dh-arrow" data-act="next">${I.right}</button>
    </div>`;

  root.append(sTrucks, sTrailers, sTrailer);
  document.body.appendChild(root);

  /* ------------------------------- state -------------------------------- */
  const state = { mode: null, data: null, index: 0 };

  const q = (sel, r = root) => r.querySelector(sel);
  const all = (sel, r = root) => Array.from(r.querySelectorAll(sel));

  function currentList() {
    const d = state.data || {};
    return (state.mode === 'trucks' ? d.trucks : d.trailers) || [];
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
    const d = state.data || {};
    const t = currentItem() || {};
    const list = currentList();
    q('#dhBal').textContent = money(d.balance);
    q('#dhCode').textContent = t.code || '';
    q('#dhBadge').textContent = t.badge || '';
    q('#dhBadgeSm').textContent = t.badge || '';
    q('#dhBrand').textContent = t.brand || '';
    q('#dhModel').textContent = t.model || '';
    q('#dhCount').textContent = (state.index + 1) + '/' + Math.max(1, list.length);
    const rows = [
      ['Chassis', t.chassis], ['Engine', t.engine],
      ['Torque', t.torque], ['Base Price', money(t.base)]
    ];
    q('#dhRows').innerHTML = rows
      .filter((r) => r[1] != null && r[1] !== '')
      .map((r) => `<div class="dh-spec__row"><span>${r[0]}</span><b>${r[1]}</b></div>`)
      .join('');
    q('#dhTotal').textContent = money(t.total != null ? t.total : t.base);
  }

  function renderTrailers() {
    const d = state.data || {};
    const list = currentList();
    const listEl = q('#dhList');
    listEl.innerHTML = '';
    list.forEach((t, i) => {
      const row = h('button', 'dh-row' + (i === state.index ? ' on' : ''));
      row.dataset.i = String(i);
      row.innerHTML = `
        <div class="dh-row__thumb">${trailerArt(t.kind)}</div>
        <div class="dh-row__name">${t.name}</div>
        <div class="dh-row__meta">
          <div class="dh-avatar">${I.person}</div>
          <div class="dh-fields">
            <div class="dh-field"><i>Driver</i><b>${t.driver || '-'}</b></div>
            <div class="dh-field"><i>Garage</i><b>${t.garage || '-'}</b></div>
          </div>
        </div>`;
      row.addEventListener('click', () => { state.index = i; renderTrailers(); emit('select'); });
      listEl.appendChild(row);
    });
    const t = currentItem() || {};
    q('#dhPanelArt').innerHTML = trailerArt(t.kind);
    q('#dhPanelName').textContent = t.name || '-';
    q('#dhAxles').textContent = t.axles != null ? t.axles : '-';
    q('#dhWeight').textContent = t.weight || '-';
    q('#dhPGarage').textContent = t.garage || '-';
    q('#dhPDriver').textContent = t.driver || '-';
    q('#dhPage').textContent = String((d.page || 1));
  }

  function renderTrailerDealer() {
    const d = state.data || {};
    const t = currentItem() || {};
    q('#dhBal2').textContent = money(d.balance);
    q('#dhTdName').textContent = t.name || '-';
    q('#dhTotal2').textContent = money(t.total != null ? t.total : t.price);
  }

  function render() {
    if (state.mode === 'trucks') renderTruck();
    else if (state.mode === 'trailers') renderTrailers();
    else if (state.mode === 'trailer') renderTrailerDealer();
  }

  /* ------------------------------- open --------------------------------- */
  function open(mode, data) {
    state.mode = mode;
    state.data = data || {};
    state.index = Math.max(0, Math.min(data && data.index || 0, Math.max(0, (mode === 'trucks' ? (data.trucks || []) : (data.trailers || [])).length - 1)));
    sTrucks.classList.toggle('on', mode === 'trucks');
    sTrailers.classList.toggle('on', mode === 'trailers');
    sTrailer.classList.toggle('on', mode === 'trailer');
    document.body.classList.add('dh-garage-open');
    render();
  }

  function close() {
    state.mode = null;
    [sTrucks, sTrailers, sTrailer].forEach((s) => s.classList.remove('on'));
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
    if (act === 'tab') {
      all('.dh-nav button').forEach((b) => b.classList.toggle('on', b === btn));
      emit('tab', { value: btn.dataset.tab });
      return;
    }
    if (act === 'page') {
      emit('page', { value: (state.data.page || 1) + Number(btn.dataset.page) });
      return;
    }
    if (act === 'exit' || act === 'back') { emit(act); close(); return; }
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
      balance: 45177,
      index: 0,
      trucks: [
        { brand: 'Moon', badge: 'MOON', code: 'THA', model: 'THA', chassis: '4x2', engine: '310 hp', torque: '1550 Nm', base: 9000, total: 9000 },
        { brand: 'Stream', badge: 'STREAM', code: 'ST', model: 'ST', chassis: '4x2', engine: '370 hp', torque: '1900 Nm', base: 36000, total: 36000 },
        { brand: 'Moon', badge: 'MOON', code: 'M2', model: 'M2', chassis: '6x4', engine: '420 hp', torque: '2100 Nm', base: 27500, total: 27500 },
        { brand: 'Stream', badge: 'STREAM', code: 'S3', model: 'S3', chassis: '6x4', engine: '500 hp', torque: '2500 Nm', base: 48500, total: 48500 }
      ]
    },
    trailers: {
      balance: 45177,
      index: 0,
      page: 1,
      trailers: [
        { name: 'Lowbed - 6x0', kind: 'lowbed', axles: 6, weight: '23,000 kg', driver: 'CourteousAres103', garage: 'Milano', total: 42000 },
        { name: 'Curtain Side', kind: 'curtain', axles: 3, weight: '18,400 kg', driver: '-', garage: 'Nancy', total: 4000 },
        { name: 'Double Open', kind: 'open', axles: 3, weight: '19,200 kg', driver: '-', garage: 'Stuttgart', total: 6500 },
        { name: 'Oversize - 2x0', kind: 'oversize', axles: 4, weight: '26,800 kg', driver: '-', garage: 'Milano', total: 11200 }
      ]
    },
    trailer: {
      balance: 45177,
      index: 0,
      trailers: [
        { name: 'Curtain Side', kind: 'curtain', axles: 3, weight: '18,400 kg', total: 4000 },
        { name: 'Double Open', kind: 'open', axles: 3, weight: '19,200 kg', total: 6500 }
      ]
    }
  };

  const want = new URLSearchParams(location.search).get('garage');
  if (want && PREVIEW[want]) {
    const start = () => open(want, PREVIEW[want]);
    if (document.readyState === 'complete') setTimeout(start, 300);
    else window.addEventListener('load', () => setTimeout(start, 300));
  }
})();
