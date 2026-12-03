// CampusBook configuration.
//
// SHARED SYSTEM (Supabase)
//   Paste your project URL and the *anon / publishable* key below.
//   That key is designed to be public; Row Level Security protects the data.
//   NEVER put the service_role / secret key in this file — it is shipped to
//   every browser.
//
//   Leave both empty to run in DEMO MODE: data is saved only in this browser,
//   so demo mode is NOT the shared system the brief asks for. Use it for
//   design testing only.
export const SUPABASE_URL = 'https://neoccczyrwgmyqjatlky.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_NbQwS2oG2p78Fazaf-jTXQ_kZ6jVOJC';

// Required wording from the brief. Shown on every screen.
export const PROTOTYPE_NOTICE = 'PAS classroom prototype — bookings are for testing only.';

// BOOKING RULES — these are PROTOTYPE ASSUMPTIONS, not PAS policy.
// The same numbers are enforced on the server in supabase/01_schema.sql.
// If you change one, change both, then re-run the database tests.
export const RULES = {
  timeZone: 'Asia/Taipei',
  utcOffset: '+08:00', // Taiwan has no daylight saving time
  weekdaysOnly: true,
  dayStart: '08:00',
  dayEnd: '17:00',
  stepMinutes: 15,
  minMinutes: 30,
  maxMinutes: 120,
  maxDaysAhead: 14,
  maxPendingPerUser: 3,
  attendeesMax: 40,
  purposeMin: 3,
  purposeMax: 200,
};

// Flip to true only after your teacher has approved the rules above and the
// list of requestable spaces. The app labels them accordingly.
export const ASSUMPTIONS_APPROVED = false;
