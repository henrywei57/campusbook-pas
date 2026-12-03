// CampusBook — find and request PAS spaces.
// One file of screens + a small router. No build step.
import { PROTOTYPE_NOTICE, RULES, ASSUMPTIONS_APPROVED } from './config.js';
import { SPACES, CATEGORIES, PLAN_SOURCE, spaceById } from './spaces.js';
import { getApi } from './api.js';
import { ApiError } from './errors.js';
import { checkRequest, overlaps } from './rules.js';
import * as T from './time.js';
import { floorMap, mapLegend } from './map.js';
import { html, raw, mount } from './html.js';
import { ICON } from './icons.js';

const $ = (sel) => document.querySelector(sel);
const uuid = () =>
  crypto.randomUUID
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        return (c === 'x' ? r : (r & 3) | 8).toString(16);
      });
const attr = (on, name) => raw(on ? name : '');
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const POLL_MS = 30000;

// ───────────────────────── state ─────────────────────────
const state = {
  api: null,
  apiError: null,
  user: null,
  online: navigator.onLine,
  route: { name: 'find' },
  find: { q: '', floor: 'all', onlyReq: true, view: 'list' },
  mine: { items: [], syncedAt: 0, error: null, loading: false, fromCache: false },
  review: { items: [], syncedAt: 0, error: null, loading: false },
  spaceBusy: {},
  form: null,
  lastSent: null,
  notes: {},
  busyIds: new Set(),
  signin: { busy: false, error: '', email: '' },
  installPrompt: null,
  mapWhole: false,
};

const isDemo = () => state.api?.mode === 'demo';

const STATUS = {
  pending: {
    cls: 'wait',
    icon: ICON.clock,
    label: 'Waiting for review',
    hint: () => 'Not reserved yet',
  },
  approved: {
    cls: 'ok',
    icon: ICON.check,
    label: 'Confirmed',
    hint: () => (isDemo() ? 'Saved in this browser (demo)' : 'Saved in CampusBook'),
  },
  declined: { cls: 'bad', icon: ICON.x, label: 'Declined', hint: () => '' },
  cancelled: { cls: 'off', icon: ICON.slash, label: 'Cancelled', hint: () => '' },
};

// ───────────────────────── small views ─────────────────────────
const chip = (status) => {
  const m = STATUS[status];
  return html`<span class="chip chip-${m.cls}">${m.icon}${m.label}</span>`;
};

const callout = (kind, icon, body, role = '') =>
  html`<div class="callout callout-${kind}" ${raw(role ? `role="${role}"` : '')}>${icon}<div>${body}</div></div>`;

const fieldError = (msg) => html`<p class="field-error">${ICON.alert}${msg}</p>`;

function signInPrompt(why) {
  if (state.apiError && !state.api)
    return html`<section class="page narrow">${callout(
      'bad',
      ICON.wifiOff,
      html`<strong>Can’t connect to CampusBook right now.</strong> ${state.apiError.message}
        <p><button class="btn btn-sm" data-action="retry-init">Try again</button></p>`,
    )}</section>`;
  if (!state.api) return html`<section class="page narrow"><p class="muted">Connecting…</p></section>`;
  return html`<section class="page narrow">
    <div class="empty">
      ${ICON.user}
      <h1 class="h2">${why}</h1>
      <p><a class="btn btn-primary" href="#/account">Sign in</a></p>
    </div>
  </section>`;
}

// ───────────────────────── Find ─────────────────────────
function filteredSpaces() {
  const { q, floor, onlyReq } = state.find;
  const needle = q.trim().toLowerCase();
  return SPACES.filter(
    (s) =>
      (floor === 'all' || s.floor === floor) &&
      (!onlyReq || s.requestable) &&
      (!needle ||
        `${s.label} ${s.code} ${CATEGORIES[s.category]} floor ${s.floor}`.toLowerCase().includes(needle)),
  );
}

const spaceCard = (s) => {
  const badge = s.requestable
    ? html`<span class="badge badge-req">Requestable</span>`
    : html`<span class="badge badge-muted">View only</span>`;
  return html`<li>
    <a class="card card-link" href="#/space/${encodeURIComponent(s.id)}">
      <div class="card-main">
        <div class="card-title">${s.label} <span class="card-badge">${badge}</span></div>
        <div class="card-meta">Room ${s.code} · Floor ${s.floor} · ${CATEGORIES[s.category]}</div>
        ${s.near ? html`<div class="card-near">${ICON.pin}<span>${s.near}</span></div>` : ''}
      </div>
      <div class="card-side"><span class="card-side-badge">${badge}</span>${ICON.chevron}</div>
    </a>
  </li>`;
};

function viewResults() {
  const list = filteredSpaces();
  const floors = state.find.floor === 'all' ? [1, 2] : [state.find.floor];
  const matchIds = new Set(list.map((s) => s.id));
  const lists = floors.map((fl) => {
    const items = list.filter((s) => s.floor === fl);
    if (!items.length) return '';
    return html`<h2 class="floor-head">${ICON.layers}Floor ${fl}<span><span class="sr-only">, </span>${plural(items.length, 'space', 'spaces')}</span></h2>
      <ul class="cards">${items.map(spaceCard)}</ul>`;
  });
  return html`<p class="count" role="status">${plural(list.length, 'space', 'spaces')}${
    state.find.onlyReq ? ' you can request' : ''
  }</p>
  <div class="find-grid" data-view="${state.find.view}">
    <div class="find-list">
      ${list.length
        ? lists
        : html`<div class="empty">${ICON.search}<p>No spaces match “${state.find.q}”.</p>
            ${state.find.onlyReq
              ? html`<button class="btn btn-sm" data-action="show-all">Include view-only spaces</button>`
              : ''}</div>`}
    </div>
    <div class="find-map" aria-label="Maps">
      ${floors.map((fl) => floorMap(fl, { matchIds }))}
      ${mapLegend()}
    </div>
  </div>`;
}

function viewNextUp() {
  if (!state.user) return '';
  const now = Date.now();
  const up = state.mine.items
    .filter((r) => r.status !== 'cancelled' && new Date(r.endsAt) > now)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
    .slice(0, 2);
  if (!up.length) return '';
  return html`<section class="next-up" aria-labelledby="next-h">
    <div class="next-up-head"><h2 id="next-h">Your requests</h2><a href="#/requests">See all</a></div>
    <ul>${up.map((r) => {
      const s = spaceById(r.spaceId);
      return html`<li><a href="#/requests">${chip(r.status)}<strong>${s ? s.label : r.spaceId}</strong>
        <span class="muted">${T.fmtRange(r.startsAt, r.endsAt)}</span></a></li>`;
    })}</ul>
  </section>`;
}

function viewFind() {
  const f = state.find;
  return html`<section class="page page-wide">
    <header class="page-head">
      <h1>Find a space</h1>
      <p class="lede">Every labelled room on both floors. Pick a requestable one to ask for a time slot.</p>
    </header>
    ${viewNextUp()}
    <div class="filters" role="search">
      <label class="search">${ICON.search}<span class="sr-only">Search spaces</span>
        <input id="q" type="search" placeholder="Name or room code, e.g. 202M" value="${f.q}" autocomplete="off" data-input="q">
      </label>
      <div class="seg" role="group" aria-label="Floor">
        ${['all', 1, 2].map(
          (v) => html`<button type="button" class="seg-btn" id="floor-${v}" aria-pressed="${String(f.floor === v)}"
            data-action="floor" data-value="${v}">${v === 'all' ? 'Both floors' : `Floor ${v}`}</button>`,
        )}
      </div>
      <label class="check"><input type="checkbox" id="onlyReq" data-input="onlyReq" ${attr(f.onlyReq, 'checked')}>
        Requestable only</label>
      <div class="seg seg-view" role="group" aria-label="Show as">
        <button type="button" class="seg-btn" id="view-list" aria-pressed="${String(f.view === 'list')}" data-action="view" data-value="list">${ICON.list}List</button>
        <button type="button" class="seg-btn" id="view-map" aria-pressed="${String(f.view === 'map')}" data-action="view" data-value="map">${ICON.map}Map</button>
      </div>
    </div>
    <div id="results">${viewResults()}</div>
  </section>`;
}

// ───────────────────────── Space detail ─────────────────────────
function viewFacts(s) {
  const plan = s.floor === 1 ? PLAN_SOURCE.floor1 : PLAN_SOURCE.floor2;
  return html`<section class="facts" aria-labelledby="facts-h">
    <h2 id="facts-h">What we know</h2>
    <div class="fact fact-ok">
      <h3>${ICON.check}Verified — PAS floor plan</h3>
      <ul>
        <li>Label: <strong>${s.label}</strong></li>
        <li>Room code: <strong>${s.code}</strong></li>
        <li>Floor: <strong>${s.floor}</strong></li>
        <li>Position on the floor (map)</li>
        ${s.capacity != null ? html`<li>Capacity: <strong>${s.capacity}</strong></li>` : ''}
      </ul>
      <p class="fact-src">Source: ${plan}</p>
    </div>
    ${s.issue ? html`<div class="fact fact-bad"><h3>${ICON.alert}Needs checking</h3><p>${s.issue}</p></div>` : ''}
    <div class="fact fact-wait">
      <h3>${ICON.info}Prototype assumption${ASSUMPTIONS_APPROVED ? ' — approved by teacher' : ' — awaiting teacher approval'}</h3>
      <ul>
        ${s.requestable
          ? html`<li>Students may request this space.</li>
              <li>Weekdays ${RULES.dayStart}–${RULES.dayEnd}, ${RULES.minMinutes} min to ${RULES.maxMinutes / 60} h,
                up to ${RULES.maxDaysAhead} days ahead. <a href="#/about">All rules</a></li>
              <li>A reviewer approves or declines every request.</li>`
          : html`<li>Not requestable in this prototype — listed so people can find it.</li>`}
      </ul>
    </div>
    <div class="fact fact-unknown">
      <h3>${ICON.info}Unknown — not yet confirmed</h3>
      <ul>
        ${s.capacity == null ? html`<li>How many people it holds</li>` : ''}
        <li>Furniture and equipment</li>
        <li>Step-free route or lift access</li>
        <li>Who normally uses it, and when</li>
      </ul>
    </div>
  </section>`;
}

function viewSpaceBookings(s) {
  if (!state.user)
    return html`<section class="panel"><h2 class="h3">Confirmed bookings</h2>
      <p class="muted"><a href="#/account">Sign in</a> to see when this space is already booked.</p></section>`;
  const b = state.spaceBusy[s.id];
  let body;
  if (!b || (b.loading && !b.items)) body = html`<p class="muted">Checking…</p>`;
  else if (!b.items) body = html`<p class="warn">${ICON.wifiOff}Couldn’t load bookings: ${b.error?.message}</p>`;
  else {
    const confirmed = b.items.filter((x) => x.status === 'approved');
    const waiting = b.items.filter((x) => x.status === 'pending').length;
    body = html`${confirmed.length
      ? html`<ul class="slots">${confirmed.map(
          (x) => html`<li>${ICON.check}${T.fmtRange(x.startsAt, x.endsAt)}${x.mine ? html` <em>(yours)</em>` : ''}</li>`,
        )}</ul>`
      : html`<p class="muted">No confirmed bookings in the next ${RULES.maxDaysAhead} days.</p>`}
      ${waiting ? html`<p class="muted small">${plural(waiting, 'other request is', 'other requests are')} waiting for review.</p>` : ''}
      ${b.error ? html`<p class="warn small">${ICON.wifiOff}Showing the last result — refresh failed.</p>` : ''}`;
  }
  return html`<section class="panel">
    <div class="row-between"><h2 class="h3">Confirmed bookings</h2><span class="sync">${b?.at ? `Checked ${T.fmtAgo(b.at)}` : ''}</span></div>
    ${body}
  </section>`;
}

function viewSpace(id) {
  const s = spaceById(id);
  if (!s) return viewNotFound();
  return html`<section class="page">
    <a class="back" href="#/">${ICON.back}All spaces</a>
    <header class="page-head">
      <p class="eyebrow">Floor ${s.floor} · Room ${s.code} · ${CATEGORIES[s.category]}</p>
      <h1>${s.label}</h1>
      <p>${s.requestable
        ? html`<span class="badge badge-req">Requestable</span>`
        : html`<span class="badge badge-muted">Not requestable in this prototype</span>`}</p>
    </header>
    ${s.requestable
      ? html`<p class="actions"><a class="btn btn-primary btn-lg" href="#/space/${encodeURIComponent(s.id)}/request">${ICON.calendar}Request this space</a></p>`
      : ''}
    <div class="split">
      <div>
        <h2 class="h3">Where it is</h2>
        <p class="near">${ICON.pin}<span><strong>Floor ${s.floor}.</strong> ${s.near || 'Marked on the map below.'}</span></p>
        ${floorMap(s.floor, {
          selectedId: s.id,
          zoom: !state.mapWhole,
          tools: html`<button type="button" class="btn btn-ghost btn-sm" id="map-toggle" data-action="map-toggle">
            ${ICON.map}${state.mapWhole ? 'Zoom to room' : 'Whole floor'}</button>`,
        })}
        ${mapLegend()}
      </div>
      <div class="stack">
        ${s.requestable ? viewSpaceBookings(s) : ''}
        ${viewFacts(s)}
      </div>
    </div>
  </section>`;
}

// ───────────────────────── Request form ─────────────────────────
const LENGTHS = [];
for (let m = RULES.minMinutes; m <= RULES.maxMinutes; m += 30) LENGTHS.push(m);
const fmtLen = (m) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60}` : ''}`);

/** Is there any start time left on this date? (Used to grey out late "Today".) */
const dayHasRoom = (date) => {
  const last = T.minutesOf(RULES.dayEnd) - RULES.minMinutes;
  return T.schoolInstant(date, T.timeOf(last)) > new Date();
};

function ensureForm(spaceId) {
  const f = state.form;
  if (!f || f.spaceId !== spaceId || f.done) {
    state.form = {
      spaceId,
      date: T.requestableDates().find(dayHasRoom) || '',
      duration: LENGTHS.includes(60) ? 60 : LENGTHS[0],
      start: '',
      end: '',
      purpose: '',
      attendees: '',
      clientRef: uuid(), // the same id is reused if this draft is sent again
      phase: 'idle',
      error: null,
      fieldErrors: {},
      tried: false,
      busy: null,
    };
  }
  return state.form;
}

/** What a start time means for the chosen day and length. */
function slotInfo(f, t) {
  const end = T.timeOf(T.minutesOf(t) + f.duration);
  if (T.minutesOf(end) > T.minutesOf(RULES.dayEnd)) return { state: 'out', end };
  if (!f.date || T.schoolInstant(f.date, t) <= new Date()) return { state: 'past', end };
  const items = f.busy?.items;
  if (items) {
    const a = T.schoolInstant(f.date, t).toISOString();
    const b = T.schoolInstant(f.date, end).toISOString();
    const hits = items.filter((x) => overlaps(x.startsAt, x.endsAt, a, b));
    if (hits.some((x) => x.status === 'approved')) return { state: 'taken', end };
    if (hits.some((x) => x.mine)) return { state: 'mine', end };
    if (hits.length) return { state: 'contested', end };
    return { state: 'free', end };
  }
  // Bookings are still loading or couldn't be checked: never call this "available".
  return { state: 'unchecked', end };
}

const SLOT_WORDS = {
  free: 'available',
  unchecked: 'bookings not checked yet',
  contested: 'someone else has asked for an overlapping time',
  taken: 'already confirmed for someone else',
  mine: 'you already asked for this time',
  past: 'already passed',
  out: 'too late to fit before closing',
};

function viewSlots(f) {
  const first = T.minutesOf(RULES.dayStart);
  const last = T.minutesOf(RULES.dayEnd);
  const rows = [];
  for (let h = Math.floor(first / 60); h * 60 < last; h++) {
    const cells = [];
    for (let m = 0; m < 60; m += RULES.stepMinutes) {
      const mins = h * 60 + m;
      if (mins < first || mins >= last) {
        cells.push(html`<span class="slot slot-none" aria-hidden="true"></span>`);
        continue;
      }
      const t = T.timeOf(mins);
      const info = slotInfo(f, t);
      const picked = f.start === t;
      const off = ['out', 'past', 'taken', 'mine'].includes(info.state);
      cells.push(html`<button type="button" id="slot-${t.replace(':', '')}" class="slot slot-${info.state} ${picked ? 'is-picked' : ''}"
        data-action="pick-start" data-value="${t}" aria-pressed="${String(picked)}"
        aria-label="${t} to ${info.end}, ${SLOT_WORDS[info.state]}" ${attr(off, 'disabled')}>${t}</button>`);
    }
    rows.push(html`<div class="slot-row">${cells}</div>`);
  }
  return html`<div class="slot-grid" role="group" aria-label="Start time">${rows}</div>
    <ul class="slot-legend">
      <li><span class="sk"></span>Free</li>
      <li><span class="sk sk-contested"></span>Someone else asked</li>
      <li><span class="sk sk-taken"></span>Confirmed for someone</li>
      <li><span class="sk sk-picked"></span>Your choice</li>
    </ul>`;
}

function viewSlotStatus(f) {
  const b = f.busy;
  if (!b || (b.loading && !b.items)) return html`<span class="sync">Checking bookings…</span>`;
  if (!b.items)
    return html`<span class="warn small">${ICON.wifiOff}Couldn’t check bookings. CampusBook still checks when you send.</span>`;
  return html`<span class="sync">Checked ${T.fmtAgo(b.at)}${b.error ? ' (refresh failed)' : ''}</span>`;
}

function clashInfo(f) {
  if (!f.busy?.items || !f.start || !f.end) return { html: '', blocked: false };
  const a = T.schoolInstant(f.date, f.start).toISOString();
  const b = T.schoolInstant(f.date, f.end).toISOString();
  const hits = f.busy.items.filter((x) => overlaps(x.startsAt, x.endsAt, a, b));
  const confirmed = hits.find((x) => x.status === 'approved');
  if (confirmed)
    return {
      blocked: true,
      html: callout(
        'bad',
        ICON.x,
        html`<strong>Already confirmed ${confirmed.mine ? 'for you' : 'for someone else'}</strong>
          (${T.fmtTime(confirmed.startsAt)}–${T.fmtTime(confirmed.endsAt)}). Pick another time.`,
        'alert',
      ),
    };
  if (hits.some((x) => x.mine))
    return {
      blocked: true,
      html: callout('bad', ICON.x, html`<strong>You already have a request waiting for this time.</strong>`, 'alert'),
    };
  if (hits.length)
    return {
      blocked: false,
      html: callout(
        'wait',
        ICON.clock,
        html`<strong>${plural(hits.length, 'other person has', 'other people have')} asked for an overlapping time.</strong>
          You can still send yours; only one can be confirmed.`,
      ),
    };
  return { blocked: false, html: '' };
}

function viewPicked(f) {
  if (!f.start) return html`<p class="picked picked-empty">${ICON.clock}Pick a start time above.</p>`;
  return html`<p class="picked">${ICON.calendar}<strong>${T.fmtDateLabel(f.date)}, ${f.start}–${f.end}</strong>
    <span class="muted">${fmtLen(f.duration)}</span></p>`;
}

function viewFormProblem(f) {
  if (f.phase === 'unknown')
    return callout(
      'wait',
      ICON.wifiOff,
      html`<strong>We couldn’t confirm whether your request reached CampusBook.</strong>
        Nothing is confirmed. Sending again is safe — it won’t create a second request.
        <p class="btn-row"><button class="btn btn-sm btn-primary" data-action="resend" ${attr(!state.online, 'disabled')}>Send again</button>
        <a class="btn btn-sm" href="#/requests">Check My requests</a></p>`,
      'alert',
    );
  if (f.phase === 'error' && f.error)
    return callout('bad', ICON.x, html`<strong>Not sent.</strong> ${f.error.message}`, 'alert');
  if (f.tried && Object.keys(f.fieldErrors).length)
    return callout('bad', ICON.alert, html`<strong>Not sent.</strong> Fix the highlighted fields.`, 'alert');
  return '';
}

const stepLabel = (n, text) => html`<span class="step-label"><span class="step-num">${n}</span>${text}</span>`;

function viewRequest(id) {
  const s = spaceById(id);
  if (!s) return viewNotFound();
  if (!s.requestable)
    return html`<section class="page narrow">${callout('bad', ICON.x, html`${s.label} can’t be requested in this prototype.`)}</section>`;
  if (!state.user) return signInPrompt(`Sign in to request ${s.label}.`);
  const f = ensureForm(id);
  const errs = f.tried ? f.fieldErrors : {};
  const clash = clashInfo(f);
  const sending = f.phase === 'sending';
  const dates = T.requestableDates();
  const timeErr = errs.start || errs.end;
  return html`<section class="page narrow">
    <a class="back" href="#/space/${encodeURIComponent(s.id)}">${ICON.back}${s.label}</a>
    <header class="page-head">
      <p class="eyebrow">Floor ${s.floor} · Room ${s.code}</p>
      <h1>Request ${s.label}</h1>
    </header>
    ${callout(
      'info',
      ICON.info,
      html`<strong>This sends a request, not a booking.</strong> A reviewer approves or declines it.
        The space is yours once My requests shows ${chip('approved')}.`,
    )}
    <div id="form-problem">${viewFormProblem(f)}</div>
    <form class="form" data-form="request" novalidate>
      <fieldset>
        <legend>${stepLabel(1, 'Day')}</legend>
        <div class="chips" role="radiogroup" aria-label="Day">
          ${dates.map(
            (d) => html`<button type="button" role="radio" id="day-${d}" aria-checked="${String(d === f.date)}"
              class="chip-btn" data-action="pick-date" data-value="${d}" ${attr(!dayHasRoom(d), 'disabled')}>${T.fmtDateLabel(d)}</button>`,
          )}
        </div>
        ${errs.date ? fieldError(errs.date) : ''}
      </fieldset>
      <fieldset>
        <legend>${stepLabel(2, 'How long')}</legend>
        <div class="chips" role="radiogroup" aria-label="Length">
          ${LENGTHS.map(
            (m) => html`<button type="button" role="radio" id="len-${m}" aria-checked="${String(m === f.duration)}"
              class="chip-btn" data-action="pick-length" data-value="${m}">${fmtLen(m)}</button>`,
          )}
        </div>
      </fieldset>
      <fieldset>
        <legend class="slot-head">${stepLabel(3, 'Start time')}<span id="slot-status">${viewSlotStatus(f)}</span></legend>
        <div id="slots">${viewSlots(f)}</div>
        ${timeErr ? fieldError(timeErr) : ''}
      </fieldset>
      <div>
        <div id="picked">${viewPicked(f)}</div>
        <div id="clash">${clash.html}</div>
      </div>
      <label class="field ${errs.purpose ? 'has-error' : ''}"><span>${stepLabel(4, 'What is it for?')}</span>
        <input id="f-purpose" type="text" maxlength="${RULES.purposeMax}" value="${f.purpose}" data-input="purpose"
          placeholder="e.g. Group project meeting" autocomplete="off">
        <small>The reviewer sees this. Don’t include personal information.</small>
        ${errs.purpose ? fieldError(errs.purpose) : ''}
      </label>
      <label class="field field-narrow ${errs.attendees ? 'has-error' : ''}"><span>${stepLabel(5, 'People')}</span>
        <input id="f-attendees" type="number" inputmode="numeric" min="1" max="${RULES.attendeesMax}" value="${f.attendees}" data-input="attendees" placeholder="e.g. 4">
        <small>Capacity not yet confirmed.</small>
        ${errs.attendees ? fieldError(errs.attendees) : ''}
      </label>
      <div class="form-actions">
        <button id="send" class="btn btn-primary btn-lg" type="submit" ${attr(!state.online || sending || clash.blocked, 'disabled')}>
          ${sending ? 'Sending…' : 'Send request'}</button>
        ${!state.online ? html`<p class="warn small">${ICON.wifiOff}You’re offline. Nothing can be sent until you reconnect.</p>` : ''}
      </div>
    </form>
  </section>`;
}

// ───────────────────────── After sending ─────────────────────────
function viewSteps(r) {
  const decided = r.status !== 'pending';
  const ok = r.status === 'approved';
  return html`<ol class="steps">
    <li class="done"><span class="dot">${ICON.check}</span><div><strong>Sent and saved</strong>
      <small>${T.fmtTime(r.createdAt)}, ${T.fmtDate(r.createdAt)}</small></div></li>
    <li class="${decided ? 'done' : 'current'}"><span class="dot">${decided ? ICON.check : ICON.clock}</span>
      <div><strong>Reviewer decides</strong><small>${decided ? 'Done' : 'Now'}</small></div></li>
    <li class="${decided ? (ok ? 'done' : r.status === 'declined' ? 'bad' : 'off') : 'todo'}">
      <span class="dot">${decided ? (ok ? ICON.check : ICON.x) : ''}</span>
      <div><strong>${decided ? STATUS[r.status].label : 'Confirmed or declined'}</strong>
      <small>${decided ? '' : 'You’ll see it in My requests'}</small></div></li>
  </ol>`;
}

function viewSent(id) {
  const r = state.mine.items.find((x) => x.id === id) || (state.lastSent?.id === id ? state.lastSent : null);
  if (!r)
    return html`<section class="page narrow"><div class="empty">${ICON.inbox}
      <p>This request isn’t on this device.</p><a class="btn" href="#/requests">Open My requests</a></div></section>`;
  const hero = {
    pending: [
      'wait',
      ICON.clock,
      'Request sent — not confirmed yet',
      html`${isDemo() ? 'Saved in this browser (demo mode)' : 'CampusBook saved your request'} at
        ${T.fmtTime(r.createdAt)}. A reviewer will approve or decline it.
        <strong>Don’t use the space unless it shows Confirmed.</strong>`,
    ],
    approved: ['ok', ICON.check, 'Confirmed reservation', 'A reviewer approved this request. The space is booked for you.'],
    declined: ['bad', ICON.x, 'Request declined', r.note || 'The reviewer declined this request.'],
    cancelled: ['off', ICON.slash, 'Request cancelled', 'You cancelled this request.'],
  }[r.status];
  return html`<section class="page narrow">
    <div class="hero hero-${hero[0]}" role="status">
      <span class="hero-ic">${hero[1]}</span>
      <h1>${hero[2]}</h1>
      <p>${hero[3]}</p>
    </div>
    ${viewSteps(r)}
    <ul class="reqs">${requestCard(r)}</ul>
    <p class="btn-row"><a class="btn btn-primary" href="#/requests">My requests</a>
      <a class="btn btn-ghost" href="#/">Find another space</a></p>
  </section>`;
}

// ───────────────────────── My requests ─────────────────────────
function requestCard(r, { actions = false } = {}) {
  const s = spaceById(r.spaceId);
  const m = STATUS[r.status];
  const busy = state.busyIds.has(r.id);
  const live = (r.status === 'pending' || r.status === 'approved') && new Date(r.endsAt) > Date.now();
  return html`<li class="req req-${m.cls}">
    <div class="req-status">${chip(r.status)}<span class="req-hint">${m.hint()}</span></div>
    <h3 class="req-title"><a href="#/space/${encodeURIComponent(r.spaceId)}">${s ? s.label : r.spaceId}</a>
      <span class="muted">${s ? `Room ${s.code} · Floor ${s.floor}` : ''}</span></h3>
    <p class="req-line">${ICON.calendar}${T.fmtRange(r.startsAt, r.endsAt)}</p>
    <p class="req-line req-purpose">${r.purpose} · ${plural(r.attendees, 'person', 'people')}</p>
    ${r.note ? html`<p class="req-note"><strong>Reviewer:</strong> ${r.note}</p>` : ''}
    ${actions && live
      ? html`<div class="req-actions"><button class="btn btn-ghost btn-sm" data-action="cancel" data-id="${r.id}"
          ${attr(busy || !state.online, 'disabled')}>${busy ? 'Cancelling…' : r.status === 'approved' ? 'Cancel booking' : 'Withdraw request'}</button></div>`
      : ''}
    ${actions && r.status === 'declined' && s?.requestable && new Date(r.startsAt) > Date.now()
      ? html`<div class="req-actions"><a class="btn btn-sm" href="#/space/${encodeURIComponent(r.spaceId)}/request">${ICON.calendar}Request another time</a></div>`
      : ''}
  </li>`;
}

function syncControl(data, action) {
  return html`<div class="sync-ctl">
    <span class="sync">${data.loading ? 'Updating…' : data.syncedAt ? `Updated ${T.fmtAgo(data.syncedAt)}` : ''}</span>
    <button class="btn btn-ghost btn-sm" data-action="${action}" ${attr(!state.online || data.loading, 'disabled')}>${ICON.refresh}Refresh</button>
  </div>`;
}

function staleNote(data) {
  if (data.error && !data.syncedAt)
    return callout('bad', ICON.wifiOff, html`<strong>Couldn’t load requests.</strong> ${data.error.message}`);
  if ((data.error || !state.online || data.fromCache) && data.syncedAt)
    return callout(
      'wait',
      ICON.wifiOff,
      html`<strong>Showing what this device saved ${T.fmtAgo(data.syncedAt)}.</strong> A reviewer may have changed a status since.`,
    );
  return '';
}

function viewRequests() {
  if (!state.user) return signInPrompt('Sign in to see your requests.');
  const m = state.mine;
  const now = Date.now();
  // Declined requests for future times stay in view: the outcome is what the student needs to see.
  const live = (r) => r.status !== 'cancelled' && new Date(r.endsAt) > now;
  const upcoming = m.items.filter(live);
  const rest = m.items.filter((r) => !live(r)).sort((a, b) => b.startsAt.localeCompare(a.startsAt));
  return html`<section class="page narrow">
    <header class="page-head row-between"><h1>My requests</h1>${syncControl(m, 'refresh-mine')}</header>
    ${staleNote(m)}
    ${upcoming.length
      ? html`<h2 class="sr-only">Upcoming</h2><ul class="reqs">${upcoming.map((r) => requestCard(r, { actions: true }))}</ul>`
      : m.loading && !m.syncedAt
        ? html`<p class="muted">Loading…</p>`
        : html`<div class="empty">${ICON.inbox}<p>No upcoming requests.</p><a class="btn btn-primary" href="#/">Find a space</a></div>`}
    ${rest.length
      ? html`<details class="past"><summary>Past and cancelled (${rest.length})</summary>
          <ul class="reqs">${rest.map((r) => requestCard(r))}</ul></details>`
      : ''}
    <p class="muted small">Statuses come from ${isDemo() ? 'this browser (demo mode)' : 'the shared CampusBook system'}.
      The list refreshes every 30 seconds while open.</p>
  </section>`;
}

// ───────────────────────── Review (reviewer role) ─────────────────────────
function reviewCard(r, all) {
  const s = spaceById(r.spaceId);
  const same = (x) => x.id !== r.id && x.spaceId === r.spaceId && overlaps(x.startsAt, x.endsAt, r.startsAt, r.endsAt);
  const conflict = all.find((x) => x.status === 'approved' && same(x));
  const competing = all.filter((x) => x.status === 'pending' && same(x));
  const started = new Date(r.startsAt) <= Date.now();
  const busy = state.busyIds.has(r.id);
  const off = !state.online || busy;
  return html`<li class="req req-wait">
    <div class="req-status">${chip('pending')}<span class="req-hint">Sent ${T.fmtAgo(Date.parse(r.createdAt))}</span></div>
    <h3 class="req-title"><a href="#/space/${encodeURIComponent(r.spaceId)}">${s ? s.label : r.spaceId}</a>
      <span class="muted">${s ? `Room ${s.code} · Floor ${s.floor}` : ''}</span></h3>
    <p class="req-line">${ICON.calendar}${T.fmtRange(r.startsAt, r.endsAt)}</p>
    <p class="req-line">${ICON.user}${r.requesterName || 'Unknown requester'}</p>
    <p class="req-line req-purpose">“${r.purpose}” · ${plural(r.attendees, 'person', 'people')}</p>
    ${conflict
      ? callout('bad', ICON.x, html`<strong>Overlaps a confirmed booking</strong> (${T.fmtTime(conflict.startsAt)}–${T.fmtTime(conflict.endsAt)}). It can’t be approved.`)
      : ''}
    ${!conflict && competing.length
      ? callout(
          'wait',
          ICON.alert,
          html`<strong>${plural(competing.length, 'other request overlaps', 'other requests overlap')}.</strong>
            Approving this one declines ${competing.length === 1 ? 'it' : 'them'} automatically.`,
        )
      : ''}
    ${started ? callout('wait', ICON.clock, 'This start time has passed, so it can only be declined.') : ''}
    <label class="field"><span>Note to the student (optional)</span>
      <input id="note-${r.id}" type="text" maxlength="200" data-note="${r.id}" value="${state.notes[r.id] || ''}"
        placeholder="e.g. Please return the key to the office"></label>
    <div class="req-actions">
      <button class="btn btn-ok btn-sm" data-action="approve" data-id="${r.id}" ${attr(off || conflict || started, 'disabled')}>${ICON.check}Approve</button>
      <button class="btn btn-bad btn-sm" data-action="decline" data-id="${r.id}" ${attr(off, 'disabled')}>${ICON.x}Decline</button>
    </div>
  </li>`;
}

function viewReview() {
  if (!state.user) return signInPrompt('Sign in with a reviewer account.');
  if (state.user.role !== 'reviewer')
    return html`<section class="page narrow">${callout('info', ICON.info, 'Only reviewer accounts can approve or decline requests.')}</section>`;
  const rv = state.review;
  const now = Date.now();
  const pending = rv.items.filter((r) => r.status === 'pending' && new Date(r.endsAt) > now);
  const confirmed = rv.items.filter((r) => r.status === 'approved' && new Date(r.endsAt) > now);
  return html`<section class="page narrow">
    <header class="page-head row-between"><h1>Review requests</h1>${syncControl(rv, 'refresh-review')}</header>
    ${staleNote(rv)}
    <h2 class="h3">Waiting for review (${pending.length})</h2>
    ${pending.length
      ? html`<ul class="reqs">${pending.map((r) => reviewCard(r, rv.items))}</ul>`
      : html`<p class="muted">${rv.loading && !rv.syncedAt ? 'Loading…' : 'Nothing waiting.'}</p>`}
    <h2 class="h3">Confirmed, upcoming (${confirmed.length})</h2>
    ${confirmed.length
      ? html`<ul class="reqs compact">${confirmed.map(
          (r) => html`<li class="req req-ok">
            <div class="req-status">${chip('approved')}</div>
            <h3 class="req-title">${spaceById(r.spaceId)?.label || r.spaceId} <span class="muted">${spaceById(r.spaceId)?.code || ''}</span></h3>
            <p class="req-line">${ICON.calendar}${T.fmtRange(r.startsAt, r.endsAt)}</p>
            <p class="req-line">${ICON.user}${r.requesterName}</p></li>`,
        )}</ul>`
      : html`<p class="muted">None.</p>`}
  </section>`;
}

// ───────────────────────── Account ─────────────────────────
function viewInstall() {
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  let body;
  if (standalone) body = html`<p>${ICON.check}You’re using the installed app.</p>`;
  else if (state.installPrompt)
    body = html`<button class="btn" data-action="install">${ICON.download}Install CampusBook</button>`;
  else if (ios) body = html`<p>In Safari, tap <strong>Share</strong>, then <strong>Add to Home Screen</strong>.</p>`;
  else
    body = html`<p>Use your browser’s menu: <strong>Install app</strong> (Chrome, Edge) or <strong>Add to Dock</strong> (Safari on Mac).</p>`;
  return html`<section class="panel"><h2 class="h3">Install the app</h2>${body}</section>`;
}

function viewDemoTools() {
  if (!isDemo()) return '';
  const net = localStorage.getItem('campusbook-demo-network') || 'normal';
  const opt = (v, label) =>
    html`<label class="radio"><input type="radio" name="net" value="${v}" data-input="demo-net" ${attr(net === v, 'checked')}> ${label}</label>`;
  return html`<section class="panel panel-demo">
    <h2 class="h3">Demo tools</h2>
    <p class="small">Demo mode keeps data in this browser. Open a second tab and sign in as another test user to act as two people.</p>
    <fieldset class="radios"><legend>Simulate the connection</legend>
      ${opt('normal', 'Normal')}
      ${opt('fail', 'Requests fail (nothing reaches CampusBook)')}
      ${opt('lost', 'Reply lost (change is saved, but the reply never arrives)')}
    </fieldset>
    <p><button class="btn btn-sm btn-ghost" data-action="demo-reset">Delete all demo requests</button></p>
  </section>`;
}

function viewAccount() {
  if (!state.api) return signInPrompt('');
  const u = state.user;
  if (!u) {
    if (isDemo())
      return html`<section class="page narrow">
        <header class="page-head"><h1>Sign in</h1>
          <p class="lede">Demo mode: choose a test person. No password is needed because nothing leaves this browser.</p></header>
        <ul class="pick">
          ${state.api.users.map(
            (x) => html`<li><button class="card card-link" data-action="demo-user" data-value="${x.id}">
              <div class="card-main"><div class="card-title">${x.name}</div><div class="card-meta">${x.role === 'reviewer' ? 'Reviewer — approves or declines' : 'Student — finds and requests'}</div></div>${ICON.chevron}</button></li>`,
          )}
        </ul>
        ${viewDemoTools()}
      </section>`;
    return html`<section class="page narrow">
      <header class="page-head"><h1>Sign in</h1>
        <p class="lede">Use a CampusBook test account. There is no public sign-up — accounts are created for testers.</p></header>
      ${state.signin.error ? callout('bad', ICON.alert, state.signin.error, 'alert') : ''}
      <form class="form" data-form="signin">
        <label class="field"><span>Email</span><input id="email" name="email" type="email" autocomplete="username" required value="${state.signin.email}" data-input="email"></label>
        <label class="field"><span>Password</span><input id="password" name="password" type="password" autocomplete="current-password" required></label>
        <div class="form-actions"><button class="btn btn-primary" type="submit" ${attr(state.signin.busy || !state.online, 'disabled')}>${state.signin.busy ? 'Signing in…' : 'Sign in'}</button>
        ${!state.online ? html`<p class="warn small">${ICON.wifiOff}You’re offline.</p>` : ''}</div>
      </form>
    </section>`;
  }
  return html`<section class="page narrow">
    <header class="page-head"><h1>Account</h1></header>
    <section class="panel">
      <p class="who-big">${ICON.user}<span><strong>${u.name}</strong><small>${u.email || ''}</small></span></p>
      <p>Role: <strong>${u.role === 'reviewer' ? 'Reviewer' : 'Student'}</strong>
        ${u.role === 'reviewer' ? html` — <a href="#/review">review requests</a>` : ''}</p>
      <p>Data: <strong>${isDemo() ? 'Demo — this browser only' : 'Shared CampusBook system'}</strong></p>
      <p><button class="btn btn-ghost btn-sm" data-action="sign-out">Sign out</button></p>
    </section>
    ${viewInstall()}
    ${viewDemoTools()}
    <p><a href="#/about">About this prototype and its data</a></p>
  </section>`;
}

// ───────────────────────── About ─────────────────────────
function viewAbout() {
  const reqList = SPACES.filter((s) => s.requestable);
  const issues = SPACES.filter((s) => s.issue);
  return html`<section class="page narrow prose">
    <header class="page-head"><h1>About this prototype</h1>
      <p class="lede">${PROTOTYPE_NOTICE} Accounts are fictional and requests are simulated.</p></header>

    <h2>How a request becomes a reservation</h2>
    <ol>
      <li><strong>Request</strong> — you choose a requestable space, a day and a time, and send it. It is saved as
        ${chip('pending')}. Nothing is reserved yet.</li>
      <li><strong>Review</strong> — a reviewer account approves or declines it.</li>
      <li><strong>Result</strong> — ${chip('approved')} means the shared system saved the booking. ${chip('declined')} shows the reviewer’s note.</li>
    </ol>
    <p>The database refuses to confirm two overlapping bookings for the same space, even if two reviewers press
      Approve at the same moment. When one request is confirmed, overlapping requests that are still waiting are declined
      automatically with an explanation.</p>

    <h2>When the connection fails</h2>
    <ul>
      <li>You can still browse spaces and maps, and see requests this device saved last time (with the time they were saved).</li>
      <li>You can’t send, approve, decline or cancel anything offline. The buttons are disabled and say why.</li>
      <li>If a request was sent but no reply came back, the app says it can’t tell whether it was saved. Sending it again is
        safe: CampusBook recognises the same draft and won’t create a second request.</li>
      <li>The app never shows “Confirmed” unless that status came from ${isDemo() ? 'the data store' : 'the shared system'}.</li>
    </ul>

    <h2>Where the space information comes from</h2>
    <div class="fact fact-ok"><h3>${ICON.check}Verified</h3>
      <p>Space labels, room codes and floors are copied from the PAS floor plans
        (${PLAN_SOURCE.floor1}, ${PLAN_SOURCE.floor2}), including their spelling. The maps are simplified tracings of those plans.</p></div>
    <div class="fact fact-wait"><h3>${ICON.info}Prototype assumptions${ASSUMPTIONS_APPROVED ? ' — approved by teacher' : ' — awaiting teacher approval'}</h3>
      <ul>
        <li>Requestable spaces (${reqList.length}): ${reqList.map((s) => `${s.label} ${s.code}`).join(', ')}.</li>
        <li>Requests: weekdays, ${RULES.dayStart}–${RULES.dayEnd} (${RULES.timeZone} time), ${RULES.stepMinutes}-minute steps,
          ${RULES.minMinutes} minutes to ${RULES.maxMinutes / 60} hours, up to ${RULES.maxDaysAhead} days ahead,
          at most ${RULES.maxPendingPerUser} waiting at once, 1–${RULES.attendeesMax} people.</li>
        <li>One reviewer role approves or declines; students can withdraw their own requests or cancel confirmed bookings.</li>
      </ul></div>
    <div class="fact fact-unknown"><h3>${ICON.info}Unknown</h3>
      <ul>
        <li>Capacities, furniture and equipment of every space.</li>
        <li>Which spaces PAS actually lets students book, and who approves them.</li>
        <li>Step-free routes and lifts (the plans do not label lifts).</li>
        <li>Whether door signs match the plan spelling (e.g. “Muti-Interactive Rm.”).</li>
      </ul></div>
    ${issues.length
      ? html`<div class="fact fact-bad"><h3>${ICON.alert}Plan inconsistencies to check (${issues.length})</h3>
          <ul>${[...new Set(issues.map((s) => s.issue))].map(
            (txt) => html`<li>${txt} <span class="muted">(${issues.filter((s) => s.issue === txt).map((s) => s.code).join(', ')})</span></li>`,
          )}</ul></div>`
      : ''}

    <h2>Privacy</h2>
    <p>Other people see only that a time is booked or requested — not who asked or why. Reviewers see the requester’s
      display name and the purpose. Don’t type personal information into a request.</p>
    <p class="muted small">Data mode: ${isDemo() ? 'Demo (this browser only)' : 'Shared system'}.</p>
  </section>`;
}

const viewNotFound = () =>
  html`<section class="page narrow"><div class="empty">${ICON.search}<p>That page doesn’t exist.</p>
    <a class="btn" href="#/">Find a space</a></div></section>`;

// ───────────────────────── routing & rendering ─────────────────────────
function parseRoute() {
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  if (!parts.length) return { name: 'find' };
  if (parts[0] === 'space' && parts[1]) return { name: parts[2] === 'request' ? 'request' : 'space', id: parts[1] };
  if (parts[0] === 'sent' && parts[1]) return { name: 'sent', id: parts[1] };
  if (['requests', 'review', 'account', 'about'].includes(parts[0])) return { name: parts[0] };
  return { name: 'notfound' };
}

const SECTION = { find: 'find', space: 'find', request: 'find', sent: 'requests', requests: 'requests', review: 'review', account: 'account', about: 'about' };

function currentView() {
  const r = state.route;
  switch (r.name) {
    case 'find': return viewFind();
    case 'space': return viewSpace(r.id);
    case 'request': return viewRequest(r.id);
    case 'sent': return viewSent(r.id);
    case 'requests': return viewRequests();
    case 'review': return viewReview();
    case 'account': return viewAccount();
    case 'about': return viewAbout();
    default: return viewNotFound();
  }
}

function titleFor(r) {
  const s = r.id && spaceById(r.id);
  const t = {
    find: 'Find a space', space: s?.label, request: s && `Request ${s.label}`, sent: 'Request status',
    requests: 'My requests', review: 'Review requests', account: 'Account', about: 'About',
  }[r.name];
  return `${t ? `${t} · ` : ''}CampusBook`;
}

function renderBanners() {
  const out = [];
  if (!state.online)
    out.push(html`<div class="banner banner-off">${ICON.wifiOff}<span><strong>You’re offline.</strong>
      You can browse spaces and see requests saved on this device, but you can’t send or change anything.</span></div>`);
  if (isDemo())
    out.push(html`<div class="banner banner-demo">${ICON.info}<span><strong>Demo mode.</strong> Requests are saved in this
      browser only, not in the shared CampusBook system. <a href="#/about">Details</a></span></div>`);
  if (state.apiError && !state.api && state.online)
    out.push(html`<div class="banner banner-bad">${ICON.alert}<span>Can’t connect to CampusBook.
      <button class="linkbtn" data-action="retry-init">Try again</button></span></div>`);
  mount($('#banners'), out);
}

function renderNav() {
  const section = SECTION[state.route.name];
  document.querySelectorAll('[data-nav]').forEach((a) => {
    if (a.dataset.nav === section) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
    if (a.dataset.nav === 'review') a.hidden = state.user?.role !== 'reviewer';
  });
  $('#who').textContent = state.user ? state.user.name : 'Sign in';
  const waiting = state.user
    ? state.mine.items.filter((r) => r.status === 'pending' && new Date(r.endsAt) > Date.now()).length
    : 0;
  document.querySelectorAll('[data-badge]').forEach((b) => {
    b.hidden = !waiting;
    b.textContent = waiting;
    b.setAttribute('aria-label', `${waiting} waiting for review`);
  });
}

function render() {
  renderBanners();
  renderNav();
  mount($('#view'), currentView());
  document.title = titleFor(state.route);
}

function onRoute() {
  const prev = state.route;
  state.route = parseRoute();
  if (prev.name !== state.route.name || prev.id !== state.route.id) window.scrollTo(0, 0);
  loadForRoute();
  render();
}

// ───────────────────────── data loading ─────────────────────────
const cacheKey = () => `campusbook-mine-${state.user?.id}`;

function loadMineCache() {
  try {
    const c = JSON.parse(localStorage.getItem(cacheKey()) || 'null');
    if (c) state.mine = { items: c.items, syncedAt: c.syncedAt, error: null, loading: false, fromCache: true };
  } catch {
    /* ignore a broken cache */
  }
}

function saveMineCache() {
  try {
    localStorage.setItem(cacheKey(), JSON.stringify({ items: state.mine.items, syncedAt: state.mine.syncedAt }));
  } catch {
    /* storage full or blocked: the app still works without the cache */
  }
}

function upsertMine(row) {
  const i = state.mine.items.findIndex((x) => x.id === row.id);
  if (i >= 0) state.mine.items[i] = row;
  else state.mine.items.push(row);
}

const routeIs = (...names) => names.includes(state.route.name);

const OFFLINE = () => new ApiError('network', 'You’re offline.');

async function refreshMine() {
  if (!state.api || !state.user || state.mine.loading) return;
  if (!state.online) {
    state.mine.error = OFFLINE();
    return;
  }
  state.mine.loading = true;
  if (routeIs('requests')) render();
  try {
    const items = await state.api.listMyRequests();
    state.mine = { items, syncedAt: Date.now(), error: null, loading: false, fromCache: false };
    saveMineCache();
  } catch (e) {
    state.mine.loading = false;
    state.mine.error = e;
  }
  if (routeIs('requests', 'sent')) render();
  else renderNav();
}

async function refreshReview() {
  if (!state.api || state.user?.role !== 'reviewer' || state.review.loading) return;
  if (!state.online) {
    state.review.error = OFFLINE();
    return;
  }
  state.review.loading = true;
  if (routeIs('review')) render();
  try {
    const items = await state.api.listForReview();
    state.review = { items, syncedAt: Date.now(), error: null, loading: false };
  } catch (e) {
    state.review.loading = false;
    state.review.error = e;
  }
  if (routeIs('review')) render();
}

async function loadSpaceBusy(id) {
  const s = spaceById(id);
  if (!state.api || !state.user || !s?.requestable) return;
  const prev = state.spaceBusy[id] || {};
  if (!state.online) {
    state.spaceBusy[id] = { ...prev, loading: false, error: OFFLINE() };
    return;
  }
  state.spaceBusy[id] = { ...prev, loading: true };
  const from = new Date().toISOString();
  const to = new Date(Date.now() + (RULES.maxDaysAhead + 1) * 864e5).toISOString();
  try {
    const items = await state.api.busySlots(id, from, to);
    state.spaceBusy[id] = { items, at: Date.now(), loading: false, error: null };
  } catch (e) {
    state.spaceBusy[id] = { ...prev, loading: false, error: e };
  }
  if (routeIs('space') && state.route.id === id) render();
}

async function loadFormBusy() {
  const f = state.form;
  if (!state.api || !state.user || !f || !f.date) return;
  const date = f.date;
  const prev = f.busy?.date === date ? f.busy : { items: null };
  if (!state.online) {
    f.busy = { ...prev, date, loading: false, error: OFFLINE() };
    updateFormBits();
    return;
  }
  f.busy = { ...prev, date, loading: true };
  updateFormBits();
  try {
    const items = await state.api.busySlots(f.spaceId, T.schoolInstant(date, '00:00').toISOString(), T.schoolInstant(date, '23:59').toISOString());
    if (state.form === f && f.date === date) f.busy = { date, items, at: Date.now(), loading: false };
  } catch (e) {
    if (state.form === f && f.date === date) f.busy = { ...f.busy, loading: false, error: e };
  }
  updateFormBits();
}

/** Re-draw only the parts of the request form that depend on loaded data. */
function updateFormBits() {
  if (!routeIs('request') || !state.form || !$('#slots')) return;
  const f = state.form;
  const clash = clashInfo(f);
  mount($('#slots'), viewSlots(f));
  mount($('#slot-status'), viewSlotStatus(f));
  mount($('#clash'), clash.html);
  const send = $('#send');
  if (send) send.disabled = !state.online || f.phase === 'sending' || clash.blocked;
}

function loadForRoute() {
  const r = state.route;
  if (r.name === 'space') loadSpaceBusy(r.id);
  if (r.name === 'request' && state.user && spaceById(r.id)?.requestable) {
    const f = ensureForm(r.id);
    if (!f.busy || f.busy.date !== f.date || Date.now() - (f.busy.at || 0) > 10000) loadFormBusy();
  }
  if (r.name === 'requests' || r.name === 'sent') refreshMine();
  if (r.name === 'review') refreshReview();
}

function tick() {
  if (document.hidden || !state.online || !state.user) return;
  refreshMine();
  loadForRoute();
}

// ───────────────────────── actions ─────────────────────────
let toastTimer;
function toast(msg, kind = 'info') {
  const el = $('#toast');
  el.className = `toast toast-${kind} is-on`;
  el.textContent = msg;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('is-on'), 5000);
}

async function submitRequest() {
  const f = state.form;
  if (!f || f.phase === 'sending') return;
  f.tried = true;
  f.fieldErrors = checkRequest(f);
  if (Object.keys(f.fieldErrors).length) {
    f.phase = 'idle';
    f.error = null;
    render();
    $('.has-error input, .has-error select, .chips')?.focus?.();
    return;
  }
  if (!state.online) {
    f.phase = 'error';
    f.error = new ApiError('network', 'You’re offline, so nothing was sent.');
    render();
    return;
  }
  f.phase = 'sending';
  f.error = null;
  render();
  try {
    const row = await state.api.submitRequest({
      clientRef: f.clientRef,
      spaceId: f.spaceId,
      startsAt: T.schoolInstant(f.date, f.start).toISOString(),
      endsAt: T.schoolInstant(f.date, f.end).toISOString(),
      purpose: f.purpose.trim(),
      attendees: Number(f.attendees),
    });
    upsertMine(row);
    saveMineCache();
    state.lastSent = row;
    f.done = true;
    f.phase = 'idle';
    location.hash = `#/sent/${row.id}`;
  } catch (e) {
    const err = e instanceof ApiError ? e : new ApiError('unknown', e?.message || String(e));
    f.phase = err.kind === 'network' ? 'unknown' : 'error';
    f.error = err;
    render();
    $('#form-problem')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    if (err.kind === 'conflict') loadFormBusy();
  }
}

async function cancelRequest(id) {
  const r = state.mine.items.find((x) => x.id === id);
  const what = r?.status === 'approved' ? 'Cancel this confirmed booking?' : 'Withdraw this request?';
  if (!confirm(`${what} This can’t be undone.`)) return;
  state.busyIds.add(id);
  render();
  try {
    const row = await state.api.cancelRequest(id);
    upsertMine(row);
    toast(r?.status === 'approved' ? 'Booking cancelled.' : 'Request withdrawn.', 'ok');
  } catch (e) {
    toast(e.kind === 'network' ? 'Couldn’t confirm the change. Refreshing to show the real status…' : e.message, 'bad');
  }
  state.busyIds.delete(id);
  await refreshMine();
  render();
}

async function reviewRequest(id, decision) {
  if (decision === 'declined' && !confirm('Decline this request? The student will see your note.')) return;
  state.busyIds.add(id);
  render();
  try {
    const res = await state.api.reviewRequest(id, decision, state.notes[id] || '');
    delete state.notes[id];
    const extra = res.autoDeclined ? ` ${plural(res.autoDeclined, 'overlapping request was', 'overlapping requests were')} declined automatically.` : '';
    toast(decision === 'approved' ? `Confirmed.${extra}` : 'Declined.', 'ok');
  } catch (e) {
    toast(e.kind === 'network' ? 'Couldn’t confirm the change reached CampusBook. Refreshing…' : e.message, 'bad');
  }
  state.busyIds.delete(id);
  await refreshReview();
  render();
}

function onSignedIn() {
  state.user = state.api.currentUser();
  state.mine = { items: [], syncedAt: 0, error: null, loading: false, fromCache: false };
  state.review = { items: [], syncedAt: 0, error: null, loading: false };
  state.spaceBusy = {};
  state.form = null;
  if (state.user) {
    loadMineCache();
    refreshMine();
    if (state.user.role === 'reviewer') refreshReview();
  }
  loadForRoute();
  render();
}

async function signOut() {
  try {
    localStorage.removeItem(cacheKey()); // don't leave requests on a shared device
  } catch {
    /* ignore */
  }
  await state.api.signOut();
}

async function signIn(form) {
  state.signin = { busy: true, error: '', email: form.email.value.trim() };
  render();
  try {
    await state.api.signIn(state.signin.email, form.password.value);
    state.signin = { busy: false, error: '', email: '' };
    toast('Signed in.', 'ok');
    location.hash = '#/';
  } catch (e) {
    state.signin.busy = false;
    state.signin.error =
      e.kind === 'network' ? 'Couldn’t reach CampusBook. Check your connection and try again.' : 'That email and password don’t match a test account.';
    render();
  }
}

async function initApi() {
  try {
    state.api = await getApi();
    state.apiError = null;
    state.api.onChange((what) => {
      if (what === 'auth') onSignedIn();
      else tick();
    });
    onSignedIn();
  } catch (e) {
    state.apiError = e;
    render();
  }
}

// ───────────────────────── events ─────────────────────────
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (!el || el.disabled) return;
  const { action, value, id } = el.dataset;
  switch (action) {
    case 'floor':
      state.find.floor = value === 'all' ? 'all' : Number(value);
      render();
      break;
    case 'view':
      state.find.view = value;
      render();
      break;
    case 'show-all':
      state.find.onlyReq = false;
      render();
      break;
    case 'pick-date': {
      const f = state.form;
      f.date = value;
      if (f.start && ['out', 'past', 'taken', 'mine'].includes(slotInfo(f, f.start).state)) f.start = f.end = '';
      f.busy = null;
      render();
      loadFormBusy();
      break;
    }
    case 'pick-length': {
      const f = state.form;
      f.duration = Number(value);
      if (f.start) {
        if (['out', 'past', 'taken', 'mine'].includes(slotInfo(f, f.start).state)) f.start = f.end = '';
        else f.end = T.timeOf(T.minutesOf(f.start) + f.duration);
      }
      render();
      break;
    }
    case 'pick-start': {
      const f = state.form;
      f.start = value;
      f.end = T.timeOf(T.minutesOf(value) + f.duration);
      render();
      break;
    }
    case 'map-toggle':
      state.mapWhole = !state.mapWhole;
      render();
      break;
    case 'resend':
      submitRequest();
      break;
    case 'refresh-mine':
      refreshMine();
      break;
    case 'refresh-review':
      refreshReview();
      break;
    case 'cancel':
      cancelRequest(id);
      break;
    case 'approve':
      reviewRequest(id, 'approved');
      break;
    case 'decline':
      reviewRequest(id, 'declined');
      break;
    case 'demo-user':
      state.api.signInAs(value).then(() => (location.hash = '#/'));
      break;
    case 'demo-reset':
      if (confirm('Delete every demo request in this browser?')) {
        state.api.resetDemoData();
        toast('Demo data deleted.');
      }
      break;
    case 'sign-out':
      signOut();
      break;
    case 'install':
      state.installPrompt?.prompt();
      state.installPrompt?.userChoice.finally(() => {
        state.installPrompt = null;
        render();
      });
      break;
    case 'retry-init':
      initApi();
      break;
  }
});

document.addEventListener('input', (e) => {
  const t = e.target;
  const k = t.dataset.input;
  if (k === 'q') {
    state.find.q = t.value;
    mount($('#results'), viewResults());
  } else if ((k === 'purpose' || k === 'attendees') && state.form) {
    state.form[k] = t.value;
  } else if (k === 'email') {
    state.signin.email = t.value;
  } else if (t.dataset.note) {
    state.notes[t.dataset.note] = t.value;
  }
});

document.addEventListener('change', (e) => {
  const t = e.target;
  const k = t.dataset.input;
  if (k === 'onlyReq') {
    state.find.onlyReq = t.checked;
    mount($('#results'), viewResults());
  } else if (k === 'demo-net') {
    localStorage.setItem('campusbook-demo-network', t.value);
    toast(t.value === 'normal' ? 'Connection back to normal.' : 'Simulated connection problem is on.');
  }
});

document.addEventListener('submit', (e) => {
  const form = e.target;
  if (form.dataset.form === 'request') {
    e.preventDefault();
    submitRequest();
  } else if (form.dataset.form === 'signin') {
    e.preventDefault();
    signIn(form);
  }
});

window.addEventListener('hashchange', onRoute);
window.addEventListener('online', () => {
  state.online = true;
  if (!state.api) initApi();
  render();
  tick();
});
window.addEventListener('offline', () => {
  state.online = false;
  render();
});
document.addEventListener('visibilitychange', tick);
setInterval(tick, POLL_MS);

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  state.installPrompt = e;
  if (routeIs('account')) render();
});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}

document.querySelector('.notice-text').textContent = PROTOTYPE_NOTICE;
onRoute();
initApi();
