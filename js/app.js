/* Return Visits — main app. Vanilla JS, data in IndexedDB on the device. */
{
const VERSION = '0.2.5';
const BUILD = '2026-12-27';
const TZ = 'America/New_York';

const state = { people: [], schedule: [], me: null, watchId: null, dueDays: 30, tab: 'map', mapReady: false };
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------- dates ---------- */
function todayLocal() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
function daysSince(iso) {
  if (!iso) return null;
  const [y, m, d] = iso.split('-').map(Number);
  const then = new Date(y, m - 1, d); const now = new Date(); now.setHours(0, 0, 0, 0);
  return Math.round((now - then) / 86400000);
}
function nowTime() { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; }
// "Saturday, Dec 27, 2026 · 2:15 PM". Older entries have no time, so say so instead of guessing.
function visitWhen(v, opts = {}) {
  if (!v || !v.date) return 'Date unknown';
  const [y, m, d] = v.date.split('-').map(Number);
  const day = new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: opts.short ? 'short' : 'long', month: 'short', day: 'numeric', year: 'numeric' });
  return day + ' · ' + (v.time ? fmtTime(v.time) : 'time not recorded');
}
const visitKey = v => (v.date || '') + 'T' + (v.time || '');
function latestVisit(p, contactOnly) { return p.visits.filter(v => !contactOnly || isContact(v)).sort((a, b) => visitKey(b).localeCompare(visitKey(a)))[0]; }
function prettyDate(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}
function agoOf(iso) {
  const n = daysSince(iso);
  if (n === null) return '';
  if (n === 0) return 'today';
  if (n === 1) return 'yesterday';
  if (n < 60) return `${n} days ago`;
  if (n < 730) return `${Math.round(n / 30)} months ago`;
  return `${(n / 365).toFixed(1)} years ago`;
}
/* A visit is any time you went or called. A contact is a visit where you actually talked.
   kind: 'contact' | 'notHome'. Older entries saved as 'visit' (before 0.2.0) count as contacts. */
const isContact = v => v.kind !== 'notHome';
function lastVisitDate(p) { return p.visits.map(v => v.date).filter(Boolean).sort().pop() || null; }
function recomputeDates(p) {
  p.lastContact = p.visits.filter(isContact).map(v => v.date).filter(Boolean).sort().pop() || null;
  p.lastVisit = lastVisitDate(p);
}
function agoText(p) {
  const n = daysSince(p.lastContact);
  if (n === null) return p.lastContactText ? 'Date unclear' : 'No date';
  if (n === 0) return 'Today';
  if (n === 1) return 'Yesterday';
  if (n < 60) return `${n} days ago`;
  if (n < 730) return `${Math.round(n / 30)} months ago`;
  return `${(n / 365).toFixed(1)} years ago`;
}
// Legend text for the dot colors, built from the same thresholds dueClass uses.
function keyHTML() {
  const { ok, due } = thresholds();
  const rows = [
    ['ok', `Talked within ${ok} days`],
    ...(due > ok ? [['warn', `Talked ${ok + 1}-${due} days ago (due soon)`]] : []),
    ['late', `Over ${due} days since you talked (due)`],
    ['none', 'No contact date on file'],
  ];
  return rows.map(([c, t]) => `<div class="key-row"><span class="pin ${c}"></span>${esc(t)}</div>`).join('') +
    `<div class="key-row"><span class="pin none sched"></span>Blue ring: visit planned</div>
     <div class="key-row"><span class="me-dot sm"></span>You</div>
     <div class="key-row muted small">Not-home visits don't change the color. Change the days in Settings.</div>${state.tab === 'map' ? '<div class="key-row muted small">Tap this box to close it.</div>' : ''}`;
}
function thresholds() { const ok = Math.max(7, Math.floor(state.dueDays / 2)); return { ok, due: Math.max(ok, state.dueDays) }; }
function dueClass(p) {
  const n = daysSince(p.lastContact);
  if (n === null) return 'none';
  const { ok, due } = thresholds();
  if (n <= ok) return 'ok';
  if (n <= due) return 'warn';
  return 'late';
}

/* ---------- geo ---------- */
function inTerritory(lat, lon) {
  const pts = window.TERRITORY.polygon; let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [yi, xi] = pts[i], [yj, xj] = pts[j];
    if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) c = !c;
  }
  return c;
}
function miles(a, b) {
  const R = 3958.8, r = x => x * Math.PI / 180;
  const dLa = r(b.lat - a.lat), dLo = r(b.lon - a.lon);
  const h = Math.sin(dLa / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLo / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
function distText(p) {
  if (!state.me || p.lat == null) return '';
  const mi = miles(state.me, p);
  const min = Math.round(mi / 3 * 60);
  return mi < 0.1 ? 'Right here' : `${mi.toFixed(2)} mi · ${min} min walk`;
}
function hasPin(p) { return p.lat != null && p.lon != null; }
function dirLink(p) {
  const dest = hasPin(p) ? `${p.lat},${p.lon}` : encodeURIComponent(p.address + ', Brooklyn, NY');
  return `https://www.google.com/maps/dir/?api=1&destination=${dest}&travelmode=walking`;
}
// Google Maps URLs "pano" action (developers.google.com/maps/documentation/urls). No API key needed.
function svLink(lat, lon) { return `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${(+lat).toFixed(6)}%2C${(+lon).toFixed(6)}`; }
function appleLink(p) {
  const q = hasPin(p) ? `daddr=${p.lat},${p.lon}` : `daddr=${encodeURIComponent(p.address + ', Brooklyn, NY')}`;
  return `https://maps.apple.com/?${q}&dirflg=w`;
}
function phones(p) {
  return (p.phone || '').split(/;|\/|,/).map(s => s.replace(/^(house|cell)\s*:\s*/i, '').trim())
    .map(s => ({ label: s, digits: s.replace(/\D/g, '') })).filter(x => x.digits.length >= 10).map(x => ({ ...x, digits: x.digits.slice(-10) }));
}

/* ---------- data ---------- */
async function load() {
  state.people = await DB.all('people');
  state.schedule = await DB.all('schedule');
  state.dueDays = (await DB.getMeta('dueDays')) || 30;
  // forward-compatible: fill missing fields
  for (const p of state.people) {
    p.visits ||= []; p.status ||= 'active'; p.nextTopic ||= ''; p.bestTime ||= ''; p.area ||= '';
    if (hasPin(p)) p.inTerritory = inTerritory(p.lat, p.lon);
  }
  await migrate(state.people);
}
// 0.2.0: last contact is now worked out from the history. Make sure no saved date is lost:
// a last-contact date with no matching history entry becomes a contact entry.
async function migrate(people) {
  const changed = [];
  for (const p of people) {
    if (p.schema >= 2) continue;
    if (p.lastContact && !p.visits.some(v => v.date === p.lastContact)) {
      p.visits.push({ date: p.lastContact, note: 'Last contact (from your list)', kind: 'contact' });
    }
    recomputeDates(p); p.schema = 2; changed.push(p);
  }
  if (changed.length) await DB.putMany('people', changed);
}
async function savePerson(p) {
  if (hasPin(p)) p.inTerritory = inTerritory(p.lat, p.lon); else p.inTerritory = null;
  recomputeDates(p); p.schema = 2;
  await DB.put('people', p);
  const i = state.people.findIndex(x => x.id === p.id);
  if (i >= 0) state.people[i] = p; else state.people.push(p);
  renderAll();
}
const byId = id => state.people.find(p => p.id === id);

/* ---------- toast & modal ---------- */
let toastT;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => t.hidden = true, 2600); }
// The first heading of a sheet moves into a header that stays put under the phone's status bar.
function openModal(html) {
  const body = $('#modal-body'); body.innerHTML = html;
  const h = body.firstElementChild && /^H[23]$/.test(body.firstElementChild.tagName) ? body.firstElementChild : null;
  $('#modal-title').textContent = h ? h.textContent : '';
  if (h) h.remove();
  $('#modal').hidden = false; document.querySelector('.modal-card').scrollTop = 0;
}
function closeModal() { $('#modal').hidden = true; $('#modal-body').innerHTML = ''; }
function confirmBox(msg, okText, onOk, danger) {
  openModal(`<h3>${esc(msg)}</h3><div class="actions"><button id="cb-no">Cancel</button><button id="cb-yes" class="${danger ? 'danger' : 'primary'}">${esc(okText)}</button></div>`);
  $('#cb-no').onclick = closeModal; $('#cb-yes').onclick = () => { closeModal(); onOk(); };
}

/* ---------- router ---------- */
const TABS = ['map', 'next', 'people', 'schedule', 'settings'];
function route() {
  const h = location.hash.replace('#', '');
  state.tab = TABS.includes(h) ? h : 'map';
  for (const t of TABS) $('#view-' + t).hidden = t !== state.tab;
  document.querySelectorAll('#tabs a').forEach(a => a.classList.toggle('on', a.dataset.tab === state.tab));
  if (state.tab === 'map') { initMap(); setTimeout(() => map && map.invalidateSize(), 50); }
  renderAll();
}

/* ---------- map ---------- */
let map, meMarker, meCircle, pinLayer, pickMode = null;
function initMap() {
  if (state.mapReady) return;
  state.mapReady = true;
  map = L.map('map', { zoomControl: false, attributionControl: true });
  L.control.zoom({ position: 'bottomright' }).addTo(map);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map);
  const poly = L.polygon(window.TERRITORY.polygon, { color: '#b5462f', weight: 3, fillColor: '#b5462f', fillOpacity: 0.06, interactive: false }).addTo(map);
  // Faded mask outside the territory
  const world = [[40.50, -74.10], [40.50, -73.70], [40.80, -73.70], [40.80, -74.10]];
  L.polygon([world, window.TERRITORY.polygon], { stroke: false, fillColor: '#13233a', fillOpacity: 0.22, interactive: false }).addTo(map);
  map.fitBounds(poly.getBounds(), { padding: [20, 20] });
  pinLayer = L.layerGroup().addTo(map);
  map.on('click', e => {
    // Ignore taps that began on an overlay (sheet, key, buttons) but reached the map anyway.
    const tgt = e.originalEvent && e.originalEvent.target;
    if (tgt && tgt.closest && tgt.closest('.sheet,.map-key,.mapbar')) return;
    if (pickMode) { const cb = pickMode; pickMode = null; cb(e.latlng); return; }
    $('#map-sheet').hidden = true;
  });
  $('#map-key').onclick = () => $('#btn-key').click();
  $('#btn-sv').onclick = () => {
    if ($('#btn-sv').textContent === 'Cancel') { pickMode = null; $('#btn-sv').textContent = 'Street View'; toast('Street View cancelled'); return; }
    $('#btn-sv').textContent = 'Cancel'; $('#map-sheet').hidden = true;
    toast('Tap a spot inside the territory');
    const cb = ll => { $('#btn-sv').textContent = 'Street View'; streetViewAt(ll.lat, ll.lng); };
    setTimeout(() => { pickMode = cb; }, 250); // so the tap that started this doesn't count as the pick
  };
  $('#btn-key').onclick = () => { const k = $('#map-key'); k.hidden = !k.hidden; $('#btn-key').textContent = k.hidden ? 'Key' : 'Hide key'; if (!k.hidden) k.innerHTML = keyHTML(); };
  $('#btn-fit').onclick = () => map.fitBounds(poly.getBounds(), { padding: [20, 20] });
  renderPins();
}
function renderPins() {
  if (!pinLayer) return;
  pinLayer.clearLayers();
  const sched = new Set(upcoming().map(s => s.personId));
  for (const p of state.people) {
    if (!hasPin(p) || p.status === 'archived') continue;
    const icon = L.divIcon({ className: '', html: `<div class="pin ${dueClass(p)} ${sched.has(p.id) ? 'sched' : ''}"></div>`, iconSize: [16, 16], iconAnchor: [8, 8] });
    L.marker([p.lat, p.lon], { icon, title: p.name }).addTo(pinLayer).on('click', () => showSheet(p));
  }
}
let svMarker;
function streetViewAt(lat, lon) {
  if (!inTerritory(lat, lon)) { toast('That spot is outside your territory'); return; }
  if (svMarker) svMarker.remove();
  svMarker = L.marker([lat, lon], { icon: L.divIcon({ className: '', html: '<div class="sv-dot"></div>', iconSize: [14, 14], iconAnchor: [7, 7] }) }).addTo(map);
  const s = $('#map-sheet');
  s.innerHTML = `<div class="row between"><b>Street View here</b><button id="sh-x" aria-label="Close" class="ghost">×</button></div>
    <p class="muted small">Opens Google Maps at the closest street photo to this spot.</p>
    <div class="actions"><a class="primary" href="${svLink(lat, lon)}" target="_blank" rel="noopener">Open Street View</a><button id="sv-again">Pick another spot</button></div>`;
  s.hidden = false;
  $('#sh-x').onclick = () => { s.hidden = true; if (svMarker) { svMarker.remove(); svMarker = null; } };
  $('#sv-again').onclick = () => { s.hidden = true; $('#btn-sv').click(); };
}
function showSheet(p) {
  const s = $('#map-sheet');
  s.innerHTML = `<div class="row between"><div><div class="nm"><b>${esc(p.name)}</b></div><div class="muted small">${esc(p.address)}</div></div><button id="sh-x" aria-label="Close" class="ghost">×</button></div>
    ${p.nextTopic ? `<div class="kv"><b>Share next</b>${esc(p.nextTopic)}</div>` : ''}
    <div class="muted small">${esc(agoText(p))}${distText(p) ? ' · ' + esc(distText(p)) : ''}</div>
    <div class="actions"><button class="primary" id="sh-open">Open</button><a href="${dirLink(p)}" target="_blank" rel="noopener">Directions</a>${p.inTerritory ? `<a href="${svLink(p.lat, p.lon)}" target="_blank" rel="noopener">Street View</a>` : ''}</div>`;
  s.hidden = false;
  $('#sh-x').onclick = () => s.hidden = true;
  $('#sh-open').onclick = () => openPerson(p.id);
}

/* ---------- live location ---------- */
function startLocation() {
  if (!('geolocation' in navigator)) { toast('This browser cannot share location.'); return; }
  if (state.watchId != null) { if (state.me && map) map.setView([state.me.lat, state.me.lon], 17); return; }
  $('#locbadge').textContent = 'Finding you…';
  let first = true;
  state.watchId = navigator.geolocation.watchPosition(pos => {
    state.me = { lat: pos.coords.latitude, lon: pos.coords.longitude, acc: pos.coords.accuracy, at: Date.now() };
    const inside = inTerritory(state.me.lat, state.me.lon);
    const b = $('#locbadge'); b.className = 'badge ' + (inside ? 'in' : 'out'); b.textContent = inside ? 'In territory' : 'Outside territory';
    if (map) {
      const ll = [state.me.lat, state.me.lon];
      if (!meMarker) {
        meMarker = L.marker(ll, { icon: L.divIcon({ className: '', html: '<div class="me-dot"></div>', iconSize: [18, 18], iconAnchor: [9, 9] }), zIndexOffset: 1000 }).addTo(map);
        meCircle = L.circle(ll, { radius: state.me.acc, color: '#2f6fde', weight: 1, fillOpacity: 0.08, interactive: false }).addTo(map);
      } else { meMarker.setLatLng(ll); meCircle.setLatLng(ll).setRadius(state.me.acc); }
      if (first && state.tab === 'map') map.setView(ll, 17);
    }
    first = false;
    $('#btn-locate').textContent = 'Center on me';
    // Only the Next list depends on where you are. Re-rendering other tabs on every
    // GPS update wiped whatever you were typing (e.g. the due-days setting).
    if (state.tab === 'next') renderNextThrottled();
  }, err => {
    $('#locbadge').className = 'badge off'; $('#locbadge').textContent = 'Location off';
    state.watchId = null;
    toast(err.code === 1 ? 'Location blocked. Allow it in Settings > Safari > Location (or for the home screen app).' : 'Could not get your location yet.');
  }, { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 });
}
let nextT; function renderNextThrottled() { clearTimeout(nextT); nextT = setTimeout(renderNext, 1500); }

/* ---------- rows ---------- */
// extra: short text for the right column. below: a full-width line under the name (long text goes here).
function personRow(p, extra = '', below = '') {
  const flags = [];
  if (p.locationNote) flags.push(`<span class="flag">${hasPin(p) ? 'Approximate pin' : 'Address needs a check'}</span>`);
  if (hasPin(p) && p.inTerritory === false) flags.push('<span class="flag out">Outside territory</span>');
  if (p.status === 'handoff') flags.push('<span class="flag">Hand over to a sister</span>');
  const sub = p.address || (p.phone ? 'Phone: ' + p.phone : 'No address or phone');
  return `<div class="person" data-id="${esc(p.id)}" role="button" tabindex="0">
    <span class="dot ${dueClass(p)}"></span>
    <div><div class="nm">${esc(p.name)}</div>${below ? `<div class="lastv">${below}</div>` : ''}<div class="sub">${esc(sub)}</div>
      ${p.nextTopic ? `<div class="topic">Share: ${esc(p.nextTopic)}</div>` : ''}
      ${p.bestTime ? `<div class="sub">Best time: ${esc(p.bestTime)}</div>` : ''}
      ${flags.join(' ')}</div>
    <div class="right">${esc(agoText(p))}${p.lastVisit && p.lastVisit > (p.lastContact || '') ? '<br>Not home ' + esc(agoOf(p.lastVisit)) : ''}${extra ? '<br>' + extra : ''}</div></div>`;
}
function bindRows(root) {
  root.querySelectorAll('.person').forEach(el => {
    el.onclick = () => openPerson(el.dataset.id);
    el.onkeydown = e => { if (e.key === 'Enter') openPerson(el.dataset.id); };
  });
}

function recentLine(p) {
  const v = latestVisit(p);
  return v ? `Last visit: ${esc(visitWhen(v, { short: true }))}${isContact(v) ? '' : ' (not home)'}` : 'No visits logged';
}
/* ---------- next ---------- */
function renderNext() {
  const sort = document.querySelector('input[name=nextsort]:checked').value;
  const active = state.people.filter(p => p.status !== 'archived' && p.status !== 'handoff');
  const hint = $('#next-hint'), list = $('#next-list');
  $('#btn-walk').hidden = !(sort === 'near' && state.me);
  if (sort === 'near') {
    if (!state.me) {
      hint.innerHTML = 'Turn on your location to see who is closest.';
      list.innerHTML = `<button class="primary block" id="nx-loc">Show my location</button>`;
      $('#nx-loc').onclick = startLocation; return;
    }
    const near = active.filter(hasPin).map(p => ({ p, d: miles(state.me, p) })).sort((a, b) => a.d - b.d);
    hint.textContent = `${near.length} people with a pin, closest first. Phone-only contacts are under "Longest since contact".`;
    list.innerHTML = near.map(x => personRow(x.p, esc(distText(x.p)))).join('');
  } else if (sort === 'due') {
    const rank = p => { const n = daysSince(p.lastContact); return n === null ? -1 : n; };
    const arr = active.slice().sort((a, b) => rank(b) - rank(a));
    hint.textContent = 'Longest since you last talked with them first. Not-home visits don\'t reset this. People with no date are at the bottom.';
    list.innerHTML = arr.map(p => personRow(p, distText(p) ? esc(distText(p)) : '')).join('');
  } else if (sort === 'recent') {
    const arr = active.slice().sort((a, b) => (b.lastVisit || '').localeCompare(a.lastVisit || '') || a.name.localeCompare(b.name));
    hint.textContent = 'Most recent visit first, whether or not they were home.';
    list.innerHTML = arr.map(p => personRow(p, '', recentLine(p))).join('');
  } else {
    const groups = {};
    for (const p of active) { const g = hasPin(p) ? (p.area || 'Other') : (p.phone ? 'Phone only' : 'No address yet'); (groups[g] ||= []).push(p); }
    const order = ['East Flatbush', 'Canarsie', 'Flatlands', 'Brownsville edge', 'Other', 'Phone only', 'No address yet'];
    hint.textContent = 'Grouped by neighborhood so you can cover one area per outing.';
    list.innerHTML = Object.keys(groups).sort((a, b) => order.indexOf(a) - order.indexOf(b)).map(g =>
      `<div class="group-h">${esc(g)} · ${groups[g].length}</div>` + groups[g].sort((a, b) => (a.address || '').localeCompare(b.address || '')).map(p => personRow(p)).join('')).join('');
  }
  bindRows(list);
}
function planWalk() {
  if (!state.me) return;
  let pool = state.people.filter(p => hasPin(p) && p.status === 'active');
  const stops = []; let cur = state.me;
  while (stops.length < 5 && pool.length) {
    pool.sort((a, b) => miles(cur, a) - miles(cur, b));
    const n = pool.shift(); stops.push(n); cur = n;
  }
  const last = stops[stops.length - 1];
  const wps = stops.slice(0, -1).map(p => `${p.lat},${p.lon}`).join('|');
  const url = `https://www.google.com/maps/dir/?api=1&origin=${state.me.lat},${state.me.lon}&destination=${last.lat},${last.lon}&travelmode=walking${wps ? '&waypoints=' + encodeURIComponent(wps) : ''}`;
  openModal(`<h3>Walking order</h3><ol>${stops.map(p => `<li><b>${esc(p.name)}</b> · ${esc(p.address)}${p.nextTopic ? `<br><span class="muted small">Share: ${esc(p.nextTopic)}</span>` : ''}</li>`).join('')}</ol>
    <div class="actions"><a class="primary" href="${url}" target="_blank" rel="noopener">Open in Google Maps</a></div>`);
}

/* ---------- people ---------- */
function renderPeople() {
  const q = $('#search').value.trim().toLowerCase();
  const f = document.querySelector('input[name=pfilter]:checked').value;
  let arr = state.people.filter(p => p.status !== 'archived');
  if (f === 'map') arr = arr.filter(hasPin);
  if (f === 'phone') arr = arr.filter(p => !hasPin(p) && phones(p).length);
  if (f === 'fix') arr = arr.filter(p => p.locationNote || (!hasPin(p) && p.address && !/new jersey|nj 0/i.test(p.address)));
  if (f === 'out') arr = arr.filter(p => hasPin(p) && p.inTerritory === false);
  if (q) arr = arr.filter(p => [p.name, p.address, p.notes, p.nextTopic, p.phone, ...p.visits.map(v => v.note)].join(' ').toLowerCase().includes(q));
  const ps = document.querySelector('input[name=psort]:checked').value;
  if (ps === 'recent') arr.sort((a, b) => (b.lastVisit || '').localeCompare(a.lastVisit || '') || a.name.localeCompare(b.name));
  else arr.sort((a, b) => a.name.localeCompare(b.name));
  $('#people-count').textContent = `${arr.length} of ${state.people.filter(p => p.status !== 'archived').length}`;
  $('#people-list').innerHTML = arr.length ? arr.map(p => personRow(p, '', ps === 'recent' ? recentLine(p) : '')).join('') : `<div class="empty muted">${state.people.length ? 'Nobody matches.' : 'No one yet. Import your list in Settings, or tap Add.'}</div>`;
  bindRows($('#people-list'));
}

/* ---------- person page ---------- */
function openPerson(id) {
  const p = byId(id); if (!p) return;
  const ph = phones(p);
  const sched = upcoming().filter(s => s.personId === id);
  openModal(`
    <h2>${esc(p.name)}</h2>
    <div class="muted">${esc(p.address || 'No address')}</div>
    ${p.locationNote ? `<div class="flag">${esc(p.locationNote)}</div>` : ''}
    ${hasPin(p) && p.inTerritory === false ? '<div class="flag out">Outside your territory</div>' : ''}
    <div class="actions">
      <button class="primary" id="pp-log">Log a visit</button>
      <button id="pp-plan">Plan a visit</button>
      <button id="pp-map">${hasPin(p) ? 'Show on map' : 'Place on map'}</button>
      ${ph.map(x => `<a href="tel:${x.digits}">Call ${esc(x.label)}</a><a href="sms:${x.digits}">Text</a>`).join('')}
      ${p.address || hasPin(p) ? `<a href="${dirLink(p)}" target="_blank" rel="noopener">Google Maps</a><a href="${appleLink(p)}" target="_blank" rel="noopener">Apple Maps</a>` : ''}
      ${hasPin(p) && p.inTerritory ? `<a href="${svLink(p.lat, p.lon)}" target="_blank" rel="noopener">Street View</a>` : ''}
    </div>
    ${p.nextTopic ? `<div class="kv"><b>Share next</b>${esc(p.nextTopic)}</div>` : ''}
    ${p.bestTime ? `<div class="kv"><b>Best time</b>${esc(p.bestTime)}</div>` : ''}
    <div class="kv"><b>Last contact (talked)</b>${esc(p.lastContact ? visitWhen(latestVisit(p, true)) + ' (' + agoText(p) + ')' : (p.lastContactText || 'Unknown'))}</div>
    ${p.lastVisit && p.lastVisit > (p.lastContact || '') ? `<div class="kv"><b>Last visit</b>${esc(visitWhen(latestVisit(p)))}, not home</div>` : ''}
    ${p.notes ? `<div class="kv"><b>Notes</b>${esc(p.notes)}</div>` : ''}
    ${sched.length ? `<div class="kv"><b>Planned</b>${sched.map(s => esc(slotText(s))).join('<br>')}</div>` : ''}
    <h3 style="margin-top:16px">History</h3>
    ${p.visits.length ? '<p class="muted small">Tap an entry to fix it.</p>' + p.visits.map((v, i) => ({ v, i })).sort((a, b) => visitKey(b.v).localeCompare(visitKey(a.v))).map(({ v, i }) => `<div class="visit ${isContact(v) ? '' : 'nh'}" data-vi="${i}" role="button" tabindex="0"><div class="when-line"><b>${esc(visitWhen(v))}</b></div><span class="vk">${isContact(v) ? 'Talked' : 'Not home'}</span> ${esc(v.note || '')}</div>`).join('') : '<p class="muted">No visits logged yet.</p>'}
    <div class="actions">
      <button id="pp-edit">Edit details</button>
      <button id="pp-pin">${hasPin(p) ? 'Move pin' : 'Set pin'}</button>
      <button id="pp-arch" class="danger">Archive</button>
    </div>`);
  $('#pp-log').onclick = () => logVisit(p);
  $('#pp-plan').onclick = () => planVisit(p);
  $('#pp-map').onclick = () => hasPin(p) ? showOnMap(p) : setPin(p);
  document.querySelectorAll('#modal-body .visit[data-vi]').forEach(el => { el.onclick = () => editVisit(p, Number(el.dataset.vi)); el.onkeydown = e => { if (e.key === 'Enter') el.onclick(); }; });
  $('#pp-edit').onclick = () => editPerson(p);
  $('#pp-pin').onclick = () => setPin(p);
  $('#pp-arch').onclick = () => confirmBox(`Archive ${p.name}? They leave your lists but stay in your backup.`, 'Archive', async () => { p.status = 'archived'; await savePerson(p); toast('Archived'); });
}
function logVisit(p) {
  openModal(`<h3>Log a visit with ${esc(p.name)}</h3>
    <div class="row gap"><label class="field" style="flex:1">Date<input id="lv-date" type="date" value="${todayLocal()}"></label>
    <label class="field" style="flex:1">Time<input id="lv-time" type="time" value="${nowTime()}"></label></div>
    <p class="muted small" id="lv-dow"></p>
    ${kindPicker('lv', 'contact')}
    <label class="field">What happened<textarea id="lv-note" placeholder="What you discussed, what you left, their question"></textarea></label>
    <label class="field">Share next time<input id="lv-next" type="text" value="${esc(p.nextTopic)}"></label>
    <label class="field">Best time to come back<input id="lv-best" type="text" value="${esc(p.bestTime)}"></label>
    <div class="actions"><button id="lv-cancel">Cancel</button><button class="primary" id="lv-save">Save</button></div>`);
  const dow = () => { const v = $('#lv-date').value; $('#lv-dow').textContent = v ? visitWhen({ date: v, time: $('#lv-time').value }) : ''; };
  $('#lv-date').oninput = dow; $('#lv-time').oninput = dow; dow();
  $('#lv-cancel').onclick = () => openPerson(p.id);
  $('#lv-save').onclick = async () => {
    const date = $('#lv-date').value || todayLocal(); const time = $('#lv-time').value || '';
    const kind = document.querySelector('input[name=lv-kind]:checked').value;
    p.visits.push({ date, time, note: $('#lv-note').value.trim(), kind });
    p.nextTopic = $('#lv-next').value.trim(); p.bestTime = $('#lv-best').value.trim();
    // a logged visit fulfils any plan for that person on or before that date
    for (const s of state.schedule.filter(s => s.personId === p.id && s.date <= date && !s.done)) { s.done = true; await DB.put('schedule', s); }
    await savePerson(p); toast(kind === 'contact' ? 'Contact saved' : 'Visit saved (not home)'); openPerson(p.id);
  };
}
function kindPicker(prefix, kind) {
  return `<div class="field">Were they home?<div class="row wrap gap">
    <label class="chip"><input type="radio" name="${prefix}-kind" value="contact" ${kind !== 'notHome' ? 'checked' : ''}> Talked with them</label>
    <label class="chip"><input type="radio" name="${prefix}-kind" value="notHome" ${kind === 'notHome' ? 'checked' : ''}> Not home / no answer</label>
  </div></div>`;
}
function editVisit(p, i) {
  const v = p.visits[i]; if (!v) return;
  openModal(`<h3>Fix this entry for ${esc(p.name)}</h3>
    <div class="row gap"><label class="field" style="flex:1">Date<input id="ev-date" type="date" value="${esc(v.date || '')}"></label>
    <label class="field" style="flex:1">Time<input id="ev-time" type="time" value="${esc(v.time || '')}"></label></div>
    <p class="muted small">${v.time ? '' : 'No time was recorded for this visit. Add one if you remember it.'}</p>
    ${kindPicker('ev', isContact(v) ? 'contact' : 'notHome')}
    <label class="field">Note<textarea id="ev-note">${esc(v.note || '')}</textarea></label>
    <div class="actions"><button id="ev-cancel">Cancel</button><button class="primary" id="ev-save">Save</button><button id="ev-del" class="danger">Delete entry</button></div>`);
  $('#ev-cancel').onclick = () => openPerson(p.id);
  $('#ev-save').onclick = async () => {
    v.date = $('#ev-date').value || v.date; v.note = $('#ev-note').value.trim();
    const t = $('#ev-time').value; if (t) v.time = t; else delete v.time;
    v.kind = document.querySelector('input[name=ev-kind]:checked').value;
    await savePerson(p); toast('Entry updated'); openPerson(p.id);
  };
  $('#ev-del').onclick = () => confirmBox('Delete this history entry?', 'Delete', async () => { p.visits.splice(i, 1); await savePerson(p); toast('Entry deleted'); openPerson(p.id); }, true);
}
function showOnMap(p) {
  closeModal(); location.hash = '#map';
  setTimeout(() => { initMap(); map.invalidateSize(); map.setView([p.lat, p.lon], 18); showSheet(p); }, 150);
}
function editPerson(p, isNew) {
  openModal(`<h3>${isNew ? 'Add a return visit' : 'Edit ' + esc(p.name)}</h3>
    <label class="field">Name<input id="ep-name" type="text" value="${esc(p.name)}"></label>
    <label class="field">Address<input id="ep-addr" type="text" value="${esc(p.address)}" placeholder="e.g. 581 East 86th Street"></label>
    <label class="field">Phone<input id="ep-phone" type="tel" value="${esc(p.phone)}"></label>
    <label class="field">Share next time<input id="ep-next" type="text" value="${esc(p.nextTopic)}"></label>
    <label class="field">Best time<input id="ep-best" type="text" value="${esc(p.bestTime)}"></label>
    <label class="field">Notes<textarea id="ep-notes">${esc(p.notes)}</textarea></label>
    ${isNew ? `<div class="row gap"><label class="field" style="flex:1">Met on<input id="ep-date" type="date" value="${todayLocal()}"></label><label class="field" style="flex:1">Time<input id="ep-time" type="time" value="${nowTime()}"></label></div>` : ''}
    <label class="field"><input id="ep-here" type="checkbox" style="width:auto;min-height:0"> Pin at my current location instead of the address</label>
    <div class="actions"><button id="ep-cancel">Cancel</button><button class="primary" id="ep-save">Save</button></div>`);
  $('#ep-cancel').onclick = () => isNew ? closeModal() : openPerson(p.id);
  $('#ep-save').onclick = async () => {
    const name = $('#ep-name').value.trim(); if (!name) { toast('Add a name'); return; }
    const oldAddr = p.address;
    Object.assign(p, { name, address: $('#ep-addr').value.trim(), phone: $('#ep-phone').value.trim(), nextTopic: $('#ep-next').value.trim(), bestTime: $('#ep-best').value.trim(), notes: $('#ep-notes').value.trim() });
    if (isNew) { const d = $('#ep-date').value || todayLocal(); const t = $('#ep-time').value; p.visits.push({ date: d, ...(t ? { time: t } : {}), note: 'First call', kind: 'contact' }); }
    if ($('#ep-here').checked) {
      if (!state.me) { toast('Turn on location first'); startLocation(); return; }
      p.lat = state.me.lat; p.lon = state.me.lon; p.locationNote = '';
    } else if (p.address && (p.address !== oldAddr || !hasPin(p))) {
      toast('Looking up address…');
      const g = await geocode(p.address);
      if (g) { p.lat = g.lat; p.lon = g.lon; p.area = g.area || p.area; p.locationNote = ''; }
      else { p.locationNote = 'The city map could not find this address. Tap Set pin to place it by hand.'; }
    }
    await savePerson(p); toast('Saved'); openPerson(p.id);
  };
}
async function geocode(addr) {
  try {
    const text = /brooklyn|ny\b/i.test(addr) ? addr : addr + ', Brooklyn, NY';
    const r = await fetch('https://geosearch.planninglabs.nyc/v2/search?size=1&text=' + encodeURIComponent(text));
    const j = await r.json(); const f = j.features && j.features[0]; if (!f) return null;
    const pr = f.properties || {};
    if (pr.borough && pr.borough !== 'Brooklyn') return null;
    const num = (addr.match(/^\s*(\d+)/) || [])[1];
    if (num && pr.housenumber && pr.housenumber !== num) return null; // city fell back to a different building
    return { lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0], area: pr.neighbourhood || '' };
  } catch { return null; }
}
function setPin(p) {
  closeModal(); location.hash = '#map';
  setTimeout(() => {
    toast('Tap the map where ' + p.name + ' lives');
    if (hasPin(p)) map.setView([p.lat, p.lon], 18);
    pickMode = async ll => { p.lat = ll.lat; p.lon = ll.lng; p.locationNote = ''; await savePerson(p); toast('Pin saved'); };
  }, 200);
}
function addPerson() {
  const p = { id: 'p' + Date.now().toString(36), name: '', address: '', phone: '', notes: '', nextTopic: '', bestTime: '', lastContact: null, lastContactText: '', lat: null, lon: null, locationNote: '', status: 'active', visits: [], area: '' };
  editPerson(p, true);
}

/* ---------- schedule & calendar ---------- */
function upcoming() { const t = todayLocal(); return state.schedule.filter(s => !s.done && s.date >= t).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)); }
function slotText(s) { return `${prettyDate(s.date)} at ${fmtTime(s.time)} (${s.mins} min)`; }
function fmtTime(t) { const [h, m] = t.split(':').map(Number); const d = new Date(2000, 0, 1, h, m); return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); }
function planVisit(p) {
  openModal(`<h3>Plan a visit with ${esc(p.name)}</h3>
    ${p.bestTime ? `<p class="muted">Best time: ${esc(p.bestTime)}</p>` : ''}
    <label class="field">Date<input id="pv-date" type="date" value="${todayLocal()}"></label>
    <label class="field">Start time<input id="pv-time" type="time" value="10:00"></label>
    <label class="field">How long<select id="pv-mins"><option>15</option><option selected>30</option><option>45</option><option>60</option></select></label>
    <div class="actions"><button id="pv-cancel">Cancel</button><button class="primary" id="pv-save">Save and add to calendar</button></div>`);
  $('#pv-cancel').onclick = () => openPerson(p.id);
  $('#pv-save').onclick = async () => {
    const s = { id: 's' + Date.now().toString(36), personId: p.id, date: $('#pv-date').value || todayLocal(), time: $('#pv-time').value || '10:00', mins: Number($('#pv-mins').value), done: false };
    await DB.put('schedule', s); state.schedule.push(s); renderAll();
    calendarChoice(s);
  };
}
function eventFor(s) {
  const p = byId(s.personId) || { name: 'Return visit', address: '' };
  const [y, m, d] = s.date.split('-').map(Number), [hh, mm] = s.time.split(':').map(Number);
  const start = new Date(y, m - 1, d, hh, mm), end = new Date(start.getTime() + s.mins * 60000);
  const details = [p.nextTopic && 'Share: ' + p.nextTopic, p.bestTime && 'Best time: ' + p.bestTime, p.phone && 'Phone: ' + p.phone].filter(Boolean).join('\n');
  return { title: 'Return visit: ' + p.name, start, end, location: p.address ? p.address + (/(brooklyn|nj)/i.test(p.address) ? '' : ', Brooklyn, NY') : '', details };
}
const gstamp = d => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
function googleUrl(s) {
  const e = eventFor(s);
  return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(e.title)}&dates=${gstamp(e.start)}/${gstamp(e.end)}&details=${encodeURIComponent(e.details)}&location=${encodeURIComponent(e.location)}&ctz=${TZ}`;
}
function icsText(list) {
  const fold = t => String(t).replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Return Visits//EN', 'CALSCALE:GREGORIAN'];
  for (const s of list) {
    const e = eventFor(s);
    lines.push('BEGIN:VEVENT', `UID:${s.id}@return-visits`, `DTSTAMP:${gstamp(new Date())}`, `DTSTART:${gstamp(e.start)}`, `DTEND:${gstamp(e.end)}`,
      `SUMMARY:${fold(e.title)}`, `LOCATION:${fold(e.location)}`, `DESCRIPTION:${fold(e.details)}`,
      'BEGIN:VALARM', 'TRIGGER:-PT30M', 'ACTION:DISPLAY', `DESCRIPTION:${fold(e.title)}`, 'END:VALARM', 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}
function downloadFile(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
function calendarChoice(s) {
  openModal(`<h3>Add to your calendar</h3><p class="muted">${esc(slotText(s))}</p>
    <div class="actions">
      <a class="primary" href="${googleUrl(s)}" target="_blank" rel="noopener">Google Calendar</a>
      <button id="cc-ics">Apple or Outlook (.ics)</button>
      <button id="cc-skip">Just keep it in the app</button>
    </div>`);
  $('#cc-ics').onclick = () => { downloadFile('return-visit.ics', icsText([s]), 'text/calendar'); };
  $('#cc-skip').onclick = () => { closeModal(); location.hash = '#schedule'; };
}
function renderSchedule() {
  const up = upcoming();
  const list = $('#sched-list');
  if (!up.length) { list.innerHTML = '<div class="empty muted">Nothing planned yet. Open someone and tap Plan a visit.</div>'; $('#btn-ics-all').hidden = true; return; }
  $('#btn-ics-all').hidden = false;
  let html = '', day = '';
  for (const s of up) {
    const p = byId(s.personId);
    if (s.date !== day) { day = s.date; html += `<div class="day-h">${esc(new Date(...s.date.split('-').map((v, i) => i === 1 ? v - 1 : +v)).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' }))}</div>`; }
    html += `<div class="slot"><div class="when">${esc(fmtTime(s.time))}</div><div><b>${esc(p ? p.name : 'Removed')}</b><div class="muted small">${esc(p ? p.address : '')}</div></div>
      <div class="row gap"><a class="chip" href="${googleUrl(s)}" target="_blank" rel="noopener">Google</a><button class="chip" data-del="${esc(s.id)}">Remove</button></div></div>`;
  }
  list.innerHTML = html;
  list.querySelectorAll('[data-del]').forEach(b => b.onclick = () => confirmBox('Remove this planned visit from the app? (It stays in your calendar if you added it.)', 'Remove', async () => {
    await DB.del('schedule', b.dataset.del); state.schedule = state.schedule.filter(s => s.id !== b.dataset.del); renderAll();
  }, true));
}

/* ---------- import / export ---------- */
function parseCSV(text) {
  const rows = []; let row = [], f = '', q = false;
  text = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true; else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; }
    else f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  const head = rows.shift().map(h => h.trim().toLowerCase());
  const col = k => head.findIndex(h => h.startsWith(k));
  const iN = col('name'), iA = col('address'), iP = col('phone'), iL = col('last'), iNo = col('notes');
  return rows.filter(r => r.some(x => x.trim())).map((r, n) => {
    const last = (r[iL] || '').trim(); const ds = last.match(/\d{4}-\d{2}-\d{2}/g);
    const lc = ds ? ds.sort().pop() : null;
    return { id: 'c' + Date.now().toString(36) + n, name: (r[iN] || '').trim(), address: (r[iA] || '').trim(), phone: (r[iP] || '').trim(), lastContactText: last, lastContact: lc,
      notes: (r[iNo] || '').trim(), nextTopic: '', bestTime: '', lat: null, lon: null, locationNote: '', status: 'active', visits: lc ? [{ date: lc, note: 'Imported', kind: 'contact' }] : [], area: '' };
  });
}
async function importFile(file) {
  const text = await file.text();
  let people, schedule = [];
  try {
    if (/\.csv$/i.test(file.name) || /^\uFEFF?name,/i.test(text)) people = parseCSV(text);
    else { const j = JSON.parse(text); people = j.people || []; schedule = j.schedule || []; }
  } catch { toast('That file could not be read.'); return; }
  if (!people.length) { toast('No people found in that file.'); return; }
  const existing = new Set(state.people.map(p => p.id));
  const dupes = people.filter(p => existing.has(p.id)).length;
  confirmBox(`Import ${people.length} people${dupes ? ` (${dupes} already here will be replaced with the file's version)` : ''}?`, 'Import', async () => {
    people.forEach(p => { p.visits ||= []; delete p.schema; }); await migrate(people);
    await DB.putMany('people', people); if (schedule.length) await DB.putMany('schedule', schedule);
    await load(); renderAll(); toast(`Imported ${people.length}`);
    if (state.mapReady) map.invalidateSize();
  });
}
function exportAll() {
  const data = { version: 1, app: 'return-visits', exportedAt: new Date().toISOString(), people: state.people, schedule: state.schedule };
  downloadFile(`return-visits-backup-${todayLocal()}.json`, JSON.stringify(data, null, 1), 'application/json');
}

/* ---------- render ---------- */
function renderAll() {
  renderPins();
  if (state.tab === 'next') renderNext();
  if (state.tab === 'people') renderPeople();
  if (state.tab === 'schedule') renderSchedule();
  if (state.tab === 'settings' && document.activeElement !== $('#due-days')) $('#due-days').value = state.dueDays;
  if (!$('#map-key').hidden) $('#map-key').innerHTML = keyHTML();
  if (state.tab === 'settings') $('#settings-key').innerHTML = keyHTML();
  $('#about').textContent = `Return Visits ${VERSION} · built ${BUILD} · ${state.people.length} people on this device`;
}

/* ---------- wire up ---------- */
async function main() {
  await load();
  window.addEventListener('hashchange', route);
  $('#tabs').addEventListener('click', e => { const a = e.target.closest('a'); if (a && location.hash === a.getAttribute('href')) route(); });
  $('#btn-locate').onclick = startLocation;
  $('#btn-add').onclick = addPerson;
  $('#btn-walk').onclick = planWalk;
  $('#search').addEventListener('input', renderPeople);
  document.querySelectorAll('input[name=pfilter],input[name=psort]').forEach(r => r.onchange = renderPeople);
  document.querySelectorAll('input[name=nextsort]').forEach(r => r.onchange = renderNext);
  $('#modal-close').onclick = closeModal;
  $('#modal').addEventListener('click', e => { if (e.target.id === 'modal') closeModal(); });
  $('#file-import').onchange = e => { const f = e.target.files[0]; if (f) importFile(f); e.target.value = ''; };
  $('#btn-export').onclick = exportAll;
  $('#btn-ics-all').onclick = () => downloadFile('return-visits.ics', icsText(upcoming()), 'text/calendar');
  $('#btn-reset').onclick = () => confirmBox('Erase every person and plan from this phone? Export a backup first.', 'Continue', () =>
    confirmBox('Last check: this cannot be undone.', 'Erase everything', async () => { await DB.clear('people'); await DB.clear('schedule'); await load(); renderAll(); toast('Erased'); }, true), true);
  let dueT;
  const saveDue = async (final) => {
    const el = $('#due-days'), n = Math.round(Number(el.value));
    if (!(n >= 1 && n <= 365)) { if (final) { el.value = state.dueDays; toast('Use a number from 1 to 365'); } return; }
    if (n === state.dueDays) return;
    state.dueDays = n; await DB.setMeta('dueDays', n); renderPins(); $('#settings-key').innerHTML = keyHTML(); toast(`Due after ${n} days`);
  };
  $('#due-days').addEventListener('input', () => { clearTimeout(dueT); dueT = setTimeout(() => saveDue(false), 700); });
  $('#due-days').addEventListener('change', () => { clearTimeout(dueT); saveDue(true); });
  $('#due-days').addEventListener('keydown', e => { if (e.key === 'Enter') e.target.blur(); });
  route();
  if (!state.people.length) { location.hash = '#settings'; toast('Start by importing your list'); }
  // Auto-start location if already granted
  try { const perm = await navigator.permissions?.query({ name: 'geolocation' }); if (perm && perm.state === 'granted') startLocation(); } catch {}
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('service-worker.js').catch(() => {});
  // Home-screen apps on iPhone often resume instead of restarting, so check for a new version
  // whenever the app comes back to the screen, and reload if there is one.
  const checkUpdate = async () => {
    try {
      const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' });
      const v = (await r.json()).version;
      if (v && v !== VERSION && $('#modal').hidden) { toast('Updating to ' + v + '…'); setTimeout(() => location.reload(), 600); }
    } catch {}
  };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkUpdate(); });
  checkUpdate();
}
main();
}
