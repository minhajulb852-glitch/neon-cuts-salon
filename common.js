/* Shared helpers: API calls, live updates, toasts, formatting, salon illustration */
(function () {
  'use strict';

  async function api(path, body, method) {
    const opts = { method: method || (body ? 'POST' : 'GET'), headers: {}, credentials: 'same-origin' };
    if (body) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
    let res;
    try { res = await fetch(path, opts); }
    catch (e) { throw new Error('Cannot reach the salon server. Check your connection.'); }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { const err = new Error(data.error || ('Request failed (' + res.status + ')')); err.status = res.status; throw err; }
    return data;
  }

  /** Live state via Server-Sent Events, with polling fallback. */
  function live(onState, onConn) {
    let es = null, pollTimer = null, lastVersion = -1;
    function handle(s) { lastVersion = s.version; onState(s); }
    function poll() {
      clearInterval(pollTimer);
      pollTimer = setInterval(() => api('/api/state').then(handle).catch(() => onConn && onConn(false)), 5000);
    }
    function connect() {
      if (!window.EventSource) { poll(); api('/api/state').then(handle); return; }
      es = new EventSource('/events');
      const pull = () => api('/api/state').then(s => { onConn && onConn(true); clearInterval(pollTimer); handle(s); }).catch(() => onConn && onConn(false));
      es.onopen = pull;
      es.onmessage = pull;
      es.onerror = () => { onConn && onConn(false); poll(); };
      setInterval(pull, 30000);
    }
    connect();
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) api('/api/state').then(handle).catch(() => {});
    });
    return { refresh: () => api('/api/state').then(handle) };
  }

  function toast(msg, type) {
    let wrap = document.getElementById('toasts');
    if (!wrap) { wrap = document.createElement('div'); wrap.id = 'toasts'; document.body.appendChild(wrap); }
    const t = document.createElement('div');
    t.className = 'toast ' + (type || 'ok');
    t.setAttribute('role', 'status');
    t.textContent = msg;
    wrap.appendChild(t);
    setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 400); }, 3800);
  }

  function el(tag, attrs, children) {
    const n = document.createElement(tag);
    if (attrs) for (const k in attrs) {
      if (k === 'class') n.className = attrs[k];
      else if (k === 'text') n.textContent = attrs[k];
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] !== null && attrs[k] !== undefined && attrs[k] !== false) n.setAttribute(k, attrs[k]);
    }
    (children || []).forEach(c => { if (c != null) n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return n;
  }

  function fmtMin(m) {
    if (m == null) return '–';
    if (m <= 0) return 'Now';
    if (m < 60) return m + ' min';
    const h = Math.floor(m / 60), r = m % 60;
    return h + 'h' + (r ? ' ' + r + 'm' : '');
  }
  function fmtTime(ts) {
    if (!ts) return '–';
    return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  function since(ts, now) {
    const m = Math.max(0, Math.floor(((now || Date.now()) - ts) / 60000));
    return m < 60 ? m + 'm' : Math.floor(m / 60) + 'h ' + (m % 60) + 'm';
  }

  function beep() {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      [0, 0.25].forEach((t, i) => {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = 'sine'; o.frequency.value = i ? 1046 : 784;
        g.gain.setValueAtTime(0.0001, ctx.currentTime + t);
        g.gain.exponentialRampToValueAtTime(0.3, ctx.currentTime + t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + t + 0.35);
        o.connect(g).connect(ctx.destination);
        o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.4);
      });
    } catch (_) { /* audio not available */ }
  }

  /* ---------- Animated salon illustration (driven by live chair data) ---------- */
  const NS = 'http://www.w3.org/2000/svg';
  function s(tag, attrs, parent) {
    const n = document.createElementNS(NS, tag);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  }

  function salonScene(host) {
    const svg = s('svg', { viewBox: '0 0 800 340', class: 'salon-svg', role: 'img', 'aria-label': 'Live salon illustration' });
    const defs = s('defs', {}, svg);
    defs.innerHTML =
      '<filter id="glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="3" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>' +
      '<linearGradient id="floor" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1b4dff" stop-opacity=".35"/><stop offset="1" stop-color="#1b4dff" stop-opacity="0"/></linearGradient>' +
      '<linearGradient id="mirror" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3ee8ff" stop-opacity=".18"/><stop offset=".5" stop-color="#3ee8ff" stop-opacity=".04"/><stop offset="1" stop-color="#2f7bff" stop-opacity=".14"/></linearGradient>' +
      '<pattern id="pole" width="20" height="20" patternUnits="userSpaceOnUse" patternTransform="rotate(35)"><rect width="20" height="20" fill="#e8fbff"/><rect width="7" height="20" fill="#ff3d6e"/><rect x="10" width="5" height="20" fill="#2f7bff"/><animateTransform attributeName="patternTransform" type="translate" from="0 0" to="0 20" dur="1.4s" repeatCount="indefinite" additive="sum"/></pattern>';

    // back wall grid lines
    const wall = s('g', { opacity: '.25' }, svg);
    for (let x = 0; x <= 800; x += 40) s('line', { x1: x, y1: 0, x2: x, y2: 290, stroke: '#2f7bff', 'stroke-width': '.4' }, wall);
    // floor
    s('rect', { x: 0, y: 292, width: 800, height: 48, fill: 'url(#floor)' }, svg);
    s('line', { x1: 0, y1: 292, x2: 800, y2: 292, stroke: '#3ee8ff', 'stroke-width': 2, filter: 'url(#glow)' }, svg);

    // neon sign
    const sign = s('g', { class: 'neon-sign', filter: 'url(#glow)' }, svg);
    s('rect', { x: 300, y: 10, width: 200, height: 40, rx: 20, fill: 'none', stroke: '#3ee8ff', 'stroke-width': 2 }, sign);
    const txt = s('text', { x: 400, y: 37, 'text-anchor': 'middle', fill: '#bff7ff', 'font-size': 20, 'font-family': 'Orbitron, Sora, sans-serif', 'letter-spacing': 6 }, sign);
    txt.textContent = 'SALON';
    s('text', { x: 318, y: 37, fill: '#3ee8ff', 'font-size': 18 }, sign).textContent = '✂';

    // barber pole
    const pole = s('g', { filter: 'url(#glow)' }, svg);
    s('rect', { x: 26, y: 70, width: 26, height: 12, rx: 4, fill: '#9fdcff' }, pole);
    s('rect', { x: 29, y: 82, width: 20, height: 110, rx: 9, fill: 'url(#pole)', stroke: '#9fdcff', 'stroke-width': 1.5 }, pole);
    s('rect', { x: 26, y: 192, width: 26, height: 12, rx: 4, fill: '#9fdcff' }, pole);

    // hair particles
    const parts = s('g', { class: 'particles' }, svg);
    for (let i = 0; i < 14; i++) {
      s('circle', { cx: 90 + (i * 53) % 640, cy: 80 + (i * 37) % 180, r: (i % 3) + 1, fill: i % 2 ? '#3ee8ff' : '#2f7bff', style: 'animation-delay:' + (i * 0.6) + 's' }, parts);
    }

    const stage = s('g', {}, svg);
    host.innerHTML = '';
    host.appendChild(svg);

    let lastKey = '';
    function update(state) {
      const chairs = state.chairs.filter(c => c.active || c.token).slice(0, 4);
      const waiting = state.waitingCount;
      const key = JSON.stringify(chairs.map(c => [c.n, c.token])) + '|' + Math.min(waiting, 5) + '|' + state.isOpen;
      if (key === lastKey) return;
      lastKey = key;
      stage.innerHTML = '';
      sign.setAttribute('class', 'neon-sign' + (state.isOpen ? '' : ' off'));

      const n = Math.max(chairs.length, 1);
      const areaStart = 90, areaEnd = 590;
      const gap = (areaEnd - areaStart) / n;
      chairs.forEach((ch, i) => drawStation(stage, areaStart + gap * (i + 0.5), ch, i));
      drawBench(stage, waiting);
      if (!state.isOpen) {
        const g = s('g', { filter: 'url(#glow)' }, stage);
        s('rect', { x: 250, y: 130, width: 300, height: 70, rx: 14, fill: '#050b1f', 'fill-opacity': '.85', stroke: '#ff4d7e', 'stroke-width': 2 }, g);
        const t = s('text', { x: 400, y: 175, 'text-anchor': 'middle', fill: '#ff8fb0', 'font-size': 26, 'font-family': 'Orbitron, Sora, sans-serif', 'letter-spacing': 4 }, g);
        t.textContent = 'CLOSED';
      }
    }

    function drawStation(g0, cx, ch, i) {
      const busy = !!ch.token;
      const g = s('g', { class: 'station' + (busy ? ' busy' : ''), style: 'animation-delay:' + i * 0.15 + 's' }, g0);
      // mirror
      s('rect', { x: cx - 42, y: 66, width: 84, height: 100, rx: 42, fill: 'url(#mirror)', stroke: busy ? '#3ee8ff' : '#2f7bff', 'stroke-width': 2, filter: 'url(#glow)' }, g);
      // mirror lamp
      s('circle', { cx: cx, cy: 62, r: 4, fill: busy ? '#3ee8ff' : '#2f7bff', class: 'lamp' }, g);
      // token label
      const label = s('text', { x: cx, y: 125, 'text-anchor': 'middle', 'font-size': busy ? 18 : 13, 'font-family': 'Orbitron, Sora, sans-serif', fill: busy ? '#e6fdff' : '#6f9bd6', 'letter-spacing': 1 }, g);
      label.textContent = busy ? ch.token : 'FREE';
      const cl = s('text', { x: cx, y: 145, 'text-anchor': 'middle', 'font-size': 9, fill: '#6f9bd6', 'letter-spacing': 2 }, g);
      cl.textContent = 'CHAIR ' + ch.n;

      // chair
      const chair = s('g', { filter: 'url(#glow)', stroke: '#3ee8ff', 'stroke-width': 2.2, fill: '#0b1a3d' }, g);
      s('rect', { x: cx - 26, y: 186, width: 52, height: 56, rx: 10 }, chair);      // backrest
      s('rect', { x: cx - 36, y: 238, width: 72, height: 14, rx: 6 }, chair);       // seat
      s('rect', { x: cx - 42, y: 226, width: 10, height: 18, rx: 4 }, chair);       // arm
      s('rect', { x: cx + 32, y: 226, width: 10, height: 18, rx: 4 }, chair);
      s('rect', { x: cx - 4, y: 252, width: 8, height: 32, rx: 2 }, chair);         // pole
      s('ellipse', { cx: cx, cy: 287, rx: 28, ry: 5 }, chair);                       // base

      if (busy) {
        // customer with cape
        const cust = s('g', { class: 'customer' }, g);
        s('path', { d: `M${cx - 30} 244 L${cx} 196 L${cx + 30} 244 Z`, fill: '#3ee8ff', 'fill-opacity': '.22', stroke: '#3ee8ff', 'stroke-width': 1.6 }, cust);
        s('circle', { cx: cx, cy: 182, r: 15, fill: '#102a55', stroke: '#9fe9ff', 'stroke-width': 2 }, cust);
        s('path', { d: `M${cx - 15} 178 Q${cx} 158 ${cx + 15} 178`, fill: '#9fe9ff', 'fill-opacity': '.5' }, cust);
        // barber
        const bx = cx + 36;
        const barber = s('g', { class: 'barber', filter: 'url(#glow)' }, g);
        s('circle', { cx: bx, cy: 166, r: 11, fill: '#0b1a3d', stroke: '#6ab8ff', 'stroke-width': 2 }, barber);
        s('path', { d: `M${bx - 12} 236 L${bx - 9} 182 Q${bx} 176 ${bx + 9} 182 L${bx + 12} 236 Z`, fill: '#0b1a3d', stroke: '#6ab8ff', 'stroke-width': 2 }, barber);
        // arm + scissors (animated)
        const arm = s('g', { class: 'snip-arm', style: `transform-origin:${bx - 6}px 190px` }, barber);
        s('line', { x1: bx - 6, y1: 190, x2: bx - 22, y2: 180, stroke: '#6ab8ff', 'stroke-width': 3, 'stroke-linecap': 'round' }, arm);
        const sc = s('g', { class: 'scissors', style: `transform-origin:${bx - 24}px 178px` }, arm);
        s('line', { x1: bx - 24, y1: 178, x2: bx - 34, y2: 172, stroke: '#e6fdff', 'stroke-width': 2, 'stroke-linecap': 'round', class: 'blade-a', style: `transform-origin:${bx - 24}px 178px` }, sc);
        s('line', { x1: bx - 24, y1: 178, x2: bx - 34, y2: 180, stroke: '#e6fdff', 'stroke-width': 2, 'stroke-linecap': 'round', class: 'blade-b', style: `transform-origin:${bx - 24}px 178px` }, sc);
      }
    }

    function drawBench(g0, waiting) {
      const g = s('g', {}, g0);
      const bench = s('g', { filter: 'url(#glow)', stroke: '#2f7bff', 'stroke-width': 2, fill: '#0b1a3d' }, g);
      s('rect', { x: 618, y: 246, width: 166, height: 12, rx: 5 }, bench);
      s('rect', { x: 628, y: 258, width: 7, height: 28 }, bench);
      s('rect', { x: 767, y: 258, width: 7, height: 28 }, bench);
      const shown = Math.min(waiting, 4);
      for (let i = 0; i < shown; i++) {
        const x = 642 + i * 40;
        const p = s('g', { class: 'waiter', style: 'animation-delay:' + (i * 0.4) + 's' }, g);
        s('circle', { cx: x, cy: 206, r: 11, fill: '#102a55', stroke: '#9fe9ff', 'stroke-width': 1.8 }, p);
        s('path', { d: `M${x - 14} 246 L${x - 11} 222 Q${x} 216 ${x + 11} 222 L${x + 14} 246 Z`, fill: '#2f7bff', 'fill-opacity': '.3', stroke: '#9fe9ff', 'stroke-width': 1.6 }, p);
      }
      const lbl = s('text', { x: 701, y: 312, 'text-anchor': 'middle', 'font-size': 11, fill: '#9fc4f5', 'letter-spacing': 2 }, g);
      lbl.textContent = waiting ? (waiting + ' WAITING') : 'NO QUEUE';
      if (waiting > 4) {
        const more = s('text', { x: 701, y: 190, 'text-anchor': 'middle', 'font-size': 13, fill: '#3ee8ff', 'font-family': 'Orbitron, Sora, sans-serif' }, g);
        more.textContent = '+' + (waiting - 4) + ' more';
      }
    }

    return { update };
  }

  window.SQ = { api, live, toast, el, fmtMin, fmtTime, since, beep, salonScene };
})();
