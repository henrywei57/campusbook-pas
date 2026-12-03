// DEMO backend — saves to this browser's localStorage only.
//
// It mirrors the server rules so the interface can be designed and tested
// without a Supabase project, and so failure cases can be simulated. It is
// NOT the shared system: another device cannot see these requests, and two
// tabs can race each other. Never present demo results as proof that the
// real system prevents double bookings — test that against Supabase.
import { ApiError } from './errors.js';
import { RULES } from './config.js';
import { checkRequest, overlaps } from './rules.js';
import { schoolParts } from './time.js';

const DB_KEY = 'campusbook-demo-db-v1';
const USER_KEY = 'campusbook-demo-user'; // per tab, so two tabs can be two people
export const NET_KEY = 'campusbook-demo-network'; // 'normal' | 'fail' | 'lost'

export const DEMO_USERS = [
  { id: 'demo-student-1', name: 'Student One (test)', role: 'student', email: 'student1@demo.test' },
  { id: 'demo-student-2', name: 'Student Two (test)', role: 'student', email: 'student2@demo.test' },
  { id: 'demo-reviewer', name: 'Reviewer (test)', role: 'reviewer', email: 'reviewer@demo.test' },
];

const load = () => {
  try {
    return JSON.parse(localStorage.getItem(DB_KEY)) || { requests: [] };
  } catch {
    return { requests: [] };
  }
};
const save = (db) => localStorage.setItem(DB_KEY, JSON.stringify(db));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const uuid = () =>
  crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
const fail = (code, msg, kind = 'rule') => {
  throw new ApiError(kind, msg, code);
};

export function createDemoApi() {
  const listeners = new Set();
  const emit = (what) => listeners.forEach((fn) => fn(what));
  let user = null;

  window.addEventListener('storage', (e) => {
    if (e.key === DB_KEY) emit('data');
  });

  // Simulated network. "lost" = the change is saved, but the reply never arrives.
  async function call(fn, { mutates = false } = {}) {
    await wait(200 + Math.random() * 300);
    const net = localStorage.getItem(NET_KEY) || 'normal';
    if (!navigator.onLine || net === 'fail') throw new ApiError('network', 'Could not reach CampusBook.');
    if (!user) fail('CB_AUTH', 'Please sign in again.', 'auth');
    const result = fn(load());
    if (mutates) emit('data');
    if (mutates && net === 'lost') throw new ApiError('network', 'The connection dropped before CampusBook replied.');
    return structuredClone(result);
  }

  const view = (r) => ({ ...r, mine: user && r.requesterId === user.id });

  return {
    mode: 'demo',
    users: DEMO_USERS,

    async init() {
      const id = sessionStorage.getItem(USER_KEY);
      user = DEMO_USERS.find((u) => u.id === id) || null;
    },
    currentUser: () => user,
    onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    async signInAs(id) {
      user = DEMO_USERS.find((u) => u.id === id) || null;
      if (user) sessionStorage.setItem(USER_KEY, id);
      emit('auth');
      return user;
    },
    async signOut() {
      user = null;
      sessionStorage.removeItem(USER_KEY);
      emit('auth');
    },
    resetDemoData() {
      localStorage.removeItem(DB_KEY);
      emit('data');
    },

    listMyRequests: () =>
      call((db) =>
        db.requests
          .filter((r) => r.requesterId === user.id)
          .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
          .map(view),
      ),

    listForReview: () =>
      call((db) => {
        if (user.role !== 'reviewer') fail('CB_FORBIDDEN', 'Only reviewers can see all requests.', 'auth');
        const since = Date.now() - 24 * 3600e3;
        return db.requests
          .filter((r) => new Date(r.endsAt) > since)
          .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
          .map(view);
      }),

    busySlots: (spaceId, from, to) =>
      call((db) =>
        db.requests
          .filter(
            (r) =>
              r.spaceId === spaceId &&
              (r.status === 'pending' || r.status === 'approved') &&
              overlaps(r.startsAt, r.endsAt, from, to),
          )
          .map((r) => ({ startsAt: r.startsAt, endsAt: r.endsAt, status: r.status, mine: r.requesterId === user.id })),
      ),

    submitRequest: (input) =>
      call(
        (db) => {
          const dupe = db.requests.find((r) => r.requesterId === user.id && r.clientRef === input.clientRef);
          if (dupe) return view(dupe); // same draft sent twice -> same request

          const a = schoolParts(new Date(input.startsAt));
          const b = schoolParts(new Date(input.endsAt));
          if (a.date !== b.date) fail('CB_HOURS', 'A request must start and end on the same day.');
          const errors = checkRequest({
            spaceId: input.spaceId,
            date: a.date,
            start: a.time,
            end: b.time,
            purpose: input.purpose,
            attendees: input.attendees,
          });
          const first = Object.values(errors)[0];
          if (first) fail('CB_INVALID', first);

          const clash = (r) => r.spaceId === input.spaceId && overlaps(r.startsAt, r.endsAt, input.startsAt, input.endsAt);
          if (db.requests.some((r) => r.status === 'approved' && clash(r)))
            fail('CB_TAKEN', 'This time is already confirmed for someone else. Choose another time.', 'conflict');

          const open = db.requests.filter(
            (r) => r.requesterId === user.id && r.status === 'pending' && new Date(r.endsAt) > Date.now(),
          );
          if (open.length >= RULES.maxPendingPerUser)
            fail('CB_LIMIT', `You already have ${RULES.maxPendingPerUser} requests waiting for review.`);
          if (db.requests.some((r) => r.requesterId === user.id && r.status === 'pending' && clash(r)))
            fail('CB_DUPLICATE', 'You already have a request for this space that overlaps this time.');

          const row = {
            id: uuid(),
            clientRef: input.clientRef,
            requesterId: user.id,
            requesterName: user.name,
            spaceId: input.spaceId,
            startsAt: new Date(input.startsAt).toISOString(),
            endsAt: new Date(input.endsAt).toISOString(),
            purpose: input.purpose.trim(),
            attendees: Number(input.attendees),
            status: 'pending',
            note: '',
            createdAt: new Date().toISOString(),
            decidedAt: null,
          };
          db.requests.push(row);
          save(db);
          return view(row);
        },
        { mutates: true },
      ),

    reviewRequest: (id, decision, note = '') =>
      call(
        (db) => {
          if (user.role !== 'reviewer') fail('CB_FORBIDDEN', 'Only reviewers can approve or decline requests.', 'auth');
          const r = db.requests.find((x) => x.id === id);
          if (!r) fail('CB_NOT_FOUND', 'That request no longer exists.');
          if (r.status !== 'pending') fail('CB_ALREADY_DECIDED', `This request is already ${r.status}.`);
          const now = new Date().toISOString();
          let autoDeclined = 0;
          if (decision === 'approved') {
            if (new Date(r.startsAt) < Date.now()) fail('CB_PAST', 'This request’s start time has passed.');
            const clash = (x) => x.id !== r.id && x.spaceId === r.spaceId && overlaps(x.startsAt, x.endsAt, r.startsAt, r.endsAt);
            if (db.requests.some((x) => x.status === 'approved' && clash(x)))
              fail('CB_CONFLICT', 'This time overlaps a confirmed booking for the same space. Decline it instead.', 'conflict');
            for (const x of db.requests) {
              if (x.status === 'pending' && clash(x)) {
                Object.assign(x, { status: 'declined', note: 'Another request was confirmed for this time.', decidedAt: now });
                autoDeclined++;
              }
            }
          }
          Object.assign(r, { status: decision, note: (note || '').trim(), decidedAt: now });
          save(db);
          return { ...view(r), autoDeclined };
        },
        { mutates: true },
      ),

    cancelRequest: (id) =>
      call(
        (db) => {
          const r = db.requests.find((x) => x.id === id && x.requesterId === user.id);
          if (!r) fail('CB_NOT_FOUND', 'Request not found.');
          if (r.status !== 'pending' && r.status !== 'approved') fail('CB_ALREADY_DECIDED', `This request is already ${r.status}.`);
          if (new Date(r.endsAt) <= Date.now()) fail('CB_PAST', 'This booking has already ended.');
          Object.assign(r, { status: 'cancelled', decidedAt: new Date().toISOString() });
          save(db);
          return view(r);
        },
        { mutates: true },
      ),
  };
}
