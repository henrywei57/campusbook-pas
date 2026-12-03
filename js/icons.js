// Inline icons (24px stroke icons). Decorative: always paired with text.
import { raw } from './html.js';

const i = (d) =>
  raw(
    `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`,
  );

export const ICON = {
  search: i('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>'),
  map: i('<path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2Z"/><path d="M9 4v14M15 6v14"/>'),
  list: i('<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>'),
  pin: i('<path d="M12 21s-7-6.2-7-11a7 7 0 1 1 14 0c0 4.8-7 11-7 11Z"/><circle cx="12" cy="10" r="2.5"/>'),
  clock: i('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
  check: i('<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>'),
  x: i('<circle cx="12" cy="12" r="9"/><path d="m9 9 6 6M15 9l-6 6"/>'),
  slash: i('<circle cx="12" cy="12" r="9"/><path d="M6 18 18 6"/>'),
  back: i('<path d="m15 18-6-6 6-6"/>'),
  chevron: i('<path d="m9 18 6-6-6-6"/>'),
  wifiOff: i('<path d="M2 2l20 20M8.5 16.4a5 5 0 0 1 7 0M5 12.6a10 10 0 0 1 5.2-2.8M19 12.6a10 10 0 0 0-2-1.5M2 8.8a15 15 0 0 1 4.2-2.7M22 8.8A15 15 0 0 0 11 5.1"/><path d="M12 20h.01"/>'),
  alert: i('<path d="M12 3 2 20h20L12 3Z"/><path d="M12 10v4M12 17h.01"/>'),
  info: i('<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>'),
  refresh: i('<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>'),
  user: i('<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>'),
  inbox: i('<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.5 5h13L22 12v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-6L5.5 5Z"/>'),
  calendar: i('<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>'),
  download: i('<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>'),
  stairs: i('<path d="M3 20h5v-5h5v-5h5V5h3"/>'),
  layers: i('<path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 13 9 5 9-5"/>'),
};
