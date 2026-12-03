// Picks the backend. With Supabase keys in config.js the app talks to the
// shared system; without them it runs in demo mode (this browser only).
//
// Both backends expose the same methods:
//   mode                     'supabase' | 'demo'
//   init()
//   currentUser()            { id, name, role, email } | null
//   signIn(email, password)  (supabase)   signInAs(userId) (demo)
//   signOut()
//   onChange(fn)             fn('auth' | 'data')
//   listMyRequests()
//   listForReview()          reviewer only
//   busySlots(spaceId, fromISO, toISO) -> [{ startsAt, endsAt, status, mine }]
//   submitRequest({ clientRef, spaceId, startsAt, endsAt, purpose, attendees })
//   reviewRequest(id, 'approved' | 'declined', note)
//   cancelRequest(id)
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

export const isConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

let ready;
export function getApi() {
  if (!ready) {
    ready = (async () => {
      const api = isConfigured
        ? (await import('./api-supabase.js')).createSupabaseApi()
        : (await import('./api-demo.js')).createDemoApi();
      await api.init();
      return api;
    })();
    // Let a later call try again (e.g. after coming back online).
    ready.catch(() => {
      ready = null;
    });
  }
  return ready;
}
