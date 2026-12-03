// SHARED backend — Supabase (Postgres + Auth).
// Every write goes through a database function (see supabase/01_schema.sql)
// that checks the rules and the user's role. The app never writes tables
// directly, and Row Level Security stops it from reading other people's
// requests (reviewers excepted).
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';
import { ApiError, fromServerMessage } from './errors.js';

const PROFILE_CACHE = 'campusbook-profile';
const TIMEOUT_MS = 15000;

function loadScript(src) {
  return new Promise((resolve, reject) => {
    if (window.supabase) return resolve();
    const el = document.createElement('script');
    el.src = src;
    el.onload = () => resolve();
    el.onerror = () => reject(new ApiError('network', 'Could not load CampusBook’s connection library.'));
    document.head.appendChild(el);
  });
}

// A request that hangs is treated like a lost connection.
function fetchWithTimeout(url, opts = {}) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  if (opts.signal) opts.signal.addEventListener('abort', () => ctl.abort());
  return fetch(url, { ...opts, signal: ctl.signal }).finally(() => clearTimeout(timer));
}

function toApiError(error) {
  if (error instanceof ApiError) return error;
  const msg = (error && (error.message || error.error_description)) || String(error);
  if (msg.startsWith('CB_')) return fromServerMessage(msg);
  if (!navigator.onLine || /fetch|network|load failed|abort/i.test(msg))
    return new ApiError('network', 'Could not reach CampusBook.');
  if (/jwt|token|not authenticated|invalid login/i.test(msg)) return new ApiError('auth', msg);
  return new ApiError('unknown', msg);
}

const norm = (r) => ({
  id: r.id,
  clientRef: r.client_ref,
  requesterId: r.requester,
  requesterName: r.requester_profile?.display_name || '',
  spaceId: r.space_id,
  startsAt: r.starts_at,
  endsAt: r.ends_at,
  purpose: r.purpose,
  attendees: r.attendees,
  status: r.status,
  note: r.decision_note || '',
  createdAt: r.created_at,
  decidedAt: r.decided_at,
});

const COLS =
  'id,client_ref,requester,space_id,starts_at,ends_at,purpose,attendees,status,decision_note,created_at,decided_at';

export function createSupabaseApi() {
  let client;
  let session = null;
  let profile = null;
  const listeners = new Set();
  const emit = (what) => listeners.forEach((fn) => fn(what));

  async function loadProfile() {
    if (!session) {
      profile = null;
      return;
    }
    const uid = session.user.id;
    try {
      const { data, error } = await client.from('profiles').select('id,display_name,role').eq('id', uid).single();
      if (error) throw error;
      profile = data;
      localStorage.setItem(PROFILE_CACHE, JSON.stringify(data));
    } catch (e) {
      // Offline start: fall back to the last profile seen for this user.
      const cached = JSON.parse(localStorage.getItem(PROFILE_CACHE) || 'null');
      profile = cached && cached.id === uid ? cached : null;
      if (!profile) throw toApiError(e);
    }
  }

  async function run(promise) {
    let res;
    try {
      res = await promise;
    } catch (e) {
      throw toApiError(e);
    }
    if (res.error) throw toApiError(res.error);
    return res.data;
  }

  const me = () => session?.user?.id;

  return {
    mode: 'supabase',

    async init() {
      await loadScript('vendor/supabase.js');
      client = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        auth: { persistSession: true, autoRefreshToken: true },
        global: { fetch: fetchWithTimeout },
      });
      const { data } = await client.auth.getSession();
      session = data.session;
      await loadProfile().catch(() => {});
      client.auth.onAuthStateChange((event, s) => {
        // Don't await Supabase calls inside this callback (supabase-js advice).
        setTimeout(async () => {
          const changedUser = (s?.user?.id || null) !== (session?.user?.id || null);
          session = s;
          if (changedUser || event === 'SIGNED_IN') await loadProfile().catch(() => {});
          if (!s) profile = null;
          emit('auth');
        }, 0);
      });
    },

    currentUser() {
      if (!session || !profile) return null;
      return { id: profile.id, name: profile.display_name, role: profile.role, email: session.user.email };
    },

    onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },

    async signIn(email, password) {
      const data = await run(client.auth.signInWithPassword({ email, password }));
      session = data.session;
      await loadProfile();
      emit('auth');
      return this.currentUser();
    },

    async signOut() {
      await client.auth.signOut().catch(() => {});
      session = null;
      profile = null;
      emit('auth');
    },

    async listMyRequests() {
      const rows = await run(
        client.from('requests').select(COLS).eq('requester', me()).order('starts_at', { ascending: true }),
      );
      return rows.map((r) => ({ ...norm(r), mine: true }));
    },

    async listForReview() {
      const since = new Date(Date.now() - 24 * 3600e3).toISOString();
      const rows = await run(
        client
          .from('requests')
          .select(`${COLS},requester_profile:profiles!requests_requester_fkey(display_name)`)
          .gte('ends_at', since)
          .order('starts_at', { ascending: true }),
      );
      return rows.map((r) => ({ ...norm(r), mine: r.requester === me() }));
    },

    async busySlots(spaceId, from, to) {
      const rows = await run(client.rpc('busy_slots', { p_space_id: spaceId, p_from: from, p_to: to }));
      return rows.map((r) => ({ startsAt: r.starts_at, endsAt: r.ends_at, status: r.status, mine: r.mine }));
    },

    async submitRequest(i) {
      const row = await run(
        client.rpc('submit_request', {
          p_client_ref: i.clientRef,
          p_space_id: i.spaceId,
          p_starts_at: i.startsAt,
          p_ends_at: i.endsAt,
          p_purpose: i.purpose,
          p_attendees: Number(i.attendees),
        }),
      );
      return { ...norm(row), mine: true };
    },

    async reviewRequest(id, decision, note = '') {
      const row = await run(client.rpc('review_request', { p_id: id, p_decision: decision, p_note: note }));
      return { ...norm(row), autoDeclined: row.auto_declined ?? 0 };
    },

    async cancelRequest(id) {
      const row = await run(client.rpc('cancel_request', { p_id: id }));
      return { ...norm(row), mine: true };
    },
  };
}
