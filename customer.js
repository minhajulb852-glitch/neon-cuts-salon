/* Customer dashboard */
(function () {
  'use strict';
  const { api, live, toast, el, fmtMin, beep, salonScene } = window.SQ;
  const $ = id => document.getElementById(id);
  const KEY = 'sq_tickets';
  // carry over bookings saved by the previous page
  try { if (!localStorage.getItem(KEY) && localStorage.nc) localStorage.setItem(KEY, localStorage.nc); } catch (_) { /* ignore */ }
  async function booking(t, cancel) {
    const r = await fetch('/api/booking/' + t.id + (cancel ? '/cancel' : ''), { method: cancel ? 'POST' : 'GET', headers: { 'x-secret': t.secret } });
    const d = await r.json();
    if (!r.ok) throw Object.assign(new Error(d.error), { status: r.status });
    if (d.status === 'done') d.status = 'completed';
    d.chair = 1;
    return d;
  }

  const scene = salonScene($('scene'));
  let state = null;
  let tickets = loadTickets();       // [{id, secret, token, startAhead, alerted:{}}]
  const ticketData = {};             // id -> ticket view from server
  let servicesKey = '';

  function loadTickets() {
    try { return JSON.parse(localStorage.getItem(KEY) || '[]').filter(t => t && t.id); }
    catch (_) { return []; }
  }
  function saveTickets() {
    try { localStorage.setItem(KEY, JSON.stringify(tickets)); } catch (_) { /* storage unavailable */ }
  }

  /* ---------- live state ---------- */
  function setText(id, v, flash) {
    const n = $(id);
    if (n.textContent !== String(v)) {
      n.textContent = v;
      if (flash) { n.classList.remove('flash'); void n.offsetWidth; n.classList.add('flash'); }
    }
  }

  function render(s) {
    const prevSalon = state && state.salonId;
    state = s;
    if (prevSalon && prevSalon !== s.salonId) { tickets = []; saveTickets(); }
    document.title = s.salonName + ' · Live Queue';
    setText('salonName', s.salonName);
    setText('footName', s.salonName);
    setText('hours', s.openingHours ? 'Open ' + s.openingHours : 'Live queue');

    const pill = $('statusPill');
    pill.className = 'status-pill ' + (s.isOpen ? 'open' : 'closed');
    setText('statusText', s.isOpen ? 'SALON OPEN' : 'SALON CLOSED');

    setText('nowServing', s.currentToken || '–', true);
    setText('nowServingSub', s.servingTokens.length > 1 ? 'Also: ' + s.servingTokens.slice(1).join(', ') : (s.currentToken ? 'In the chair now' : 'No one in the chair'));
    setText('nextToken', s.nextToken || '–', true);
    setText('waitingCount', s.waitingCount, true);
    setText('estWait', s.isOpen || s.waitingCount ? fmtMin(s.estimatedWait) : '–');
    setText('chairsFree', s.chairsFree + '/' + s.chairsTotal);
    setText('chairsFreeSub', s.chairsFree ? 'available now' : 'chair busy');
    setText('rushLabel', s.rush.label);
    const meter = $('rushMeter');
    meter.className = 'rush-meter l' + s.rush.level;
    [...meter.children].forEach((i, k) => i.classList.toggle('on', k < Math.max(s.rush.level, 0)));

    setText('chairsCaption', s.chairsTotal === 1 ? (s.chairsBusy ? 'Chair in use' : 'Chair free') : s.chairsBusy + ' of ' + s.chairsTotal + ' chairs in use');
    setText('servedCaption', s.servedToday + ' served today');
    scene.update(s);

    renderChairs(s);
    renderQueue(s);
    renderJoin(s);
    refreshTickets();
  }

  function renderChairs(s) {
    const wrap = $('chairs');
    wrap.innerHTML = '';
    s.chairs.filter(c => c.active || c.token).forEach(c => {
      wrap.appendChild(el('div', { class: 'chair-card ' + (c.token ? 'busy' : 'free') }, [
        el('div', { class: 'cn', text: 'CHAIR ' + c.n }),
        el('div', { class: 'ct', text: c.token || 'FREE' }),
        el('div', { class: 'cs', text: c.token ? (c.service + ' · ~' + fmtMin(c.remainingMin) + ' left') : 'Available' })
      ]));
    });
    $('chairSummary').textContent = s.chairsFree + ' free';
  }

  function renderQueue(s) {
    const list = $('queueList');
    const mine = new Set(tickets.map(t => t.token));
    list.innerHTML = '';
    if (!s.queue.length) {
      list.appendChild(el('li', { class: 'empty', text: s.isOpen ? 'No one is waiting. Join now and walk right in!' : 'The queue is empty.' }));
    }
    s.queue.forEach(q => {
      const isMe = mine.has(q.token) && tickets.some(t => ticketData[t.id] && ticketData[t.id].token === q.token && ticketData[t.id].status === 'waiting');
      list.appendChild(el('li', { class: 'qitem' + (isMe ? ' me' : '') }, [
        el('div', { class: 'qpos', text: '#' + q.position }),
        el('div', {}, [
          el('div', { class: 'qtoken' }, [q.token + ' ', isMe ? el('span', { class: 'badge online', text: 'You' }) : null]),
          el('div', { class: 'qmeta', text: (q.name ? q.name + ' · ' : '') + q.service })
        ]),
        el('div', { class: 'qeta', text: fmtMin(q.eta) })
      ]));
    });
    $('queueSummary').textContent = s.waitingCount + ' waiting';
  }

  function renderJoin(s) {
    const key = JSON.stringify(s.services);
    if (key !== servicesKey) {
      servicesKey = key;
      const sel = $('jService');
      const prev = sel.value;
      sel.innerHTML = '';
      s.services.forEach(x => sel.appendChild(el('option', { value: x.id, text: x.name + ' · ' + x.minutes + ' min' })));
      if (prev && s.services.some(x => String(x.id) === prev)) sel.value = prev;
    }
    $('closedBanner').classList.toggle('hidden', s.isOpen);
    const full = s.queueFull && s.isOpen;
    $('joinBtn').disabled = !s.isOpen || full;
    $('joinBtn').textContent = !s.isOpen ? 'Salon Closed' : full ? 'Queue Full' : 'Get My Token';
    if (s.whatsappEnabled) {
      $('phoneLabel').textContent = 'WhatsApp number *';
      $('phoneHint').textContent = 'Add it to get your token and "you\'re next" alerts on WhatsApp.';
    }
  }

  /* ---------- my tickets ---------- */
  let refreshing = false;
  async function refreshTickets() {
    if (refreshing) return;
    refreshing = true;
    try {
      await Promise.all(tickets.map(async t => {
        try {
          const r = { ticket: await booking(t) };
          handleTransition(t, ticketData[t.id], r.ticket);
          ticketData[t.id] = r.ticket;
        } catch (e) {
          if (e.status === 404) { tickets = tickets.filter(x => x.id !== t.id); delete ticketData[t.id]; saveTickets(); }
        }
      }));
    } finally { refreshing = false; }
    renderTickets();
    if (state) renderQueue(state);
  }

  function handleTransition(t, before, now) {
    t.alerted = t.alerted || {};
    if (now.status === 'serving' && !t.alerted.serving) {
      t.alerted.serving = true; saveTickets();
      alertUser('It\'s your turn! Token ' + now.token + ' — please go to chair ' + now.chair + '.');
    } else if (now.status === 'waiting' && now.position === 1 && !t.alerted.next) {
      t.alerted.next = true; saveTickets();
      alertUser('You\'re next! Token ' + now.token + ' — please be at the salon.');
    } else if (before && before.status === 'waiting' && now.status === 'cancelled') {
      toast('Token ' + now.token + ' was cancelled.', 'err');
    }
  }

  function alertUser(msg) {
    toast(msg);
    beep();
    if (navigator.vibrate) navigator.vibrate([300, 150, 300, 150, 500]);
    try {
      if ('Notification' in window && Notification.permission === 'granted' && document.hidden) {
        new Notification(state ? state.salonName : 'Salon queue', { body: msg, icon: '/img/icon.svg' });
      }
    } catch (_) { /* notifications unavailable */ }
  }

  function renderTickets() {
    const wrap = $('tickets');
    wrap.innerHTML = '';
    tickets.forEach(t => {
      const d = ticketData[t.id];
      if (!d) return;
      const card = el('section', { class: 'glass glow ticket', 'aria-live': 'polite' });
      card.appendChild(el('div', { class: 't-label', text: 'Your Token' }));
      card.appendChild(el('div', { class: 't-token', text: d.token }));
      const statusText = { waiting: 'Waiting', serving: 'Your turn — Chair ' + d.chair, completed: 'Completed', cancelled: 'Cancelled' }[d.status] || d.status;
      card.appendChild(el('div', { class: 't-status ' + d.status, text: statusText }));

      if (d.status === 'waiting') {
        if (t.startAhead == null || d.ahead > t.startAhead) { t.startAhead = d.ahead; saveTickets(); }
        card.appendChild(el('div', { class: 't-grid' }, [
          el('div', {}, [el('b', { text: '#' + d.position }), el('span', { text: 'Position' })]),
          el('div', {}, [el('b', { text: String(d.ahead) }), el('span', { text: 'Ahead of you' })]),
          el('div', {}, [el('b', { text: fmtMin(d.eta) }), el('span', { text: 'Est. wait' })])
        ]));
        const pct = t.startAhead > 0 ? Math.round((1 - d.ahead / t.startAhead) * 100) : 100;
        const bar = el('div', { class: 'progress' }, [el('i', { style: 'width:' + Math.max(pct, 6) + '%' })]);
        card.appendChild(bar);
        card.appendChild(el('p', { class: 't-msg', text: d.position === 1 ? 'You\'re next! Please be at the salon.' : (d.service + ' · Keep this page open — it updates live.') }));
        const actions = el('div', { class: 'ticket-actions' });
        if ('Notification' in window && Notification.permission === 'default' && window.isSecureContext) {
          actions.appendChild(el('button', { class: 'btn sm', type: 'button', text: '🔔 Alert me', onclick: () => Notification.requestPermission().then(renderTickets) }));
        }
        actions.appendChild(el('button', { class: 'btn danger sm', type: 'button', text: 'Cancel Token', onclick: () => cancel(t, d) }));
        card.appendChild(actions);
      } else if (d.status === 'serving') {
        card.appendChild(el('p', { class: 't-msg', text: 'Please go to chair ' + d.chair + '. Enjoy your ' + d.service.toLowerCase() + '!' }));
      } else {
        card.appendChild(el('p', { class: 't-msg', text: d.status === 'completed' ? 'Thank you for visiting! See you again.' : 'This token is no longer in the queue.' }));
        card.appendChild(el('div', { class: 'ticket-actions' }, [
          el('button', { class: 'btn ghost sm', type: 'button', text: 'Dismiss', onclick: () => { tickets = tickets.filter(x => x.id !== t.id); saveTickets(); renderTickets(); } })
        ]));
      }
      wrap.appendChild(card);
    });
  }

  async function cancel(t, d) {
    if (!confirm('Cancel token ' + d.token + '? You will lose your place in the queue.')) return;
    try {
      await booking(t, true);
      ticketData[t.id] = await booking(t);
      toast('Token ' + d.token + ' cancelled.');
      renderTickets();
    } catch (e) { toast(e.message, 'err'); }
  }

  /* ---------- join ---------- */
  $('joinForm').addEventListener('submit', async e => {
    e.preventDefault();
    const name = $('jName').value.trim();
    if (!name) { toast('Please enter your name.', 'err'); $('jName').focus(); return; }
    const btn = $('joinBtn');
    btn.disabled = true; btn.textContent = 'Booking…';
    try {
      const r = await api('/api/book', { name, phone: $('jPhone').value.trim(), service: +$('jService').value, whatsapp: $('jWa').checked });
      tickets.push({ id: r.id, secret: r.secret, token: r.token, alerted: {} });
      saveTickets();
      $('jPhone').value = '';
      renderTickets();
      refreshTickets();
      toast('You\'re in! Your token is ' + r.token + '.');
      window.scrollTo({ top: $('tickets').getBoundingClientRect().top + window.scrollY - 16, behavior: 'smooth' });
    } catch (err) {
      toast(err.message, 'err');
    } finally {
      if (state) renderJoin(state); else btn.disabled = false;
    }
  });

  try { const n = localStorage.getItem('sq_name'); if (n) $('jName').value = n; } catch (_) { /* ignore */ }

  live(render, ok => $('conn').classList.toggle('off', !ok));

  // Arriving from the QR code: bring the join form into view
  if (/[?&]join=1/.test(location.search)) {
    setTimeout(() => {
      $('joinPanel').scrollIntoView({ behavior: 'smooth', block: 'start' });
      if (!tickets.length) $('jName').focus({ preventScroll: true });
    }, 600);
  }
  // keep countdowns fresh even between server pushes
  setInterval(refreshTickets, 20000);
})();
