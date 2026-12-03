// Simplified floor maps, traced approximately from the PAS floor plans.
// Orientation follows the printed plan (not compass north).
import { SPACES, STAIRS, BLOCKS, VOIDS } from './spaces.js';
import { html, raw } from './html.js';

// Drawing bounds (plan image coordinates).
const B = { x: 28, y: 70, w: 1236, h: 806 };
const ZOOM_W = 560;
const ZOOM_H = Math.round((ZOOM_W * B.h) / B.w);

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
const escAttr = (s) =>
  String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const rect = ([x, y, w, h], cls, extra = '') =>
  `<rect class="${cls}" x="${x}" y="${y}" width="${w}" height="${h}" ${extra}/>`;

/**
 * @param {1|2} floor
 * @param {{ selectedId?: string, matchIds?: Set<string>, zoom?: boolean, tools?: any }} opt
 *   zoom  – frame the selected room and its neighbours instead of the whole floor
 *   tools – extra controls rendered in the map's caption row
 */
export function floorMap(floor, opt = {}) {
  const { selectedId = null, matchIds = null, zoom = false, tools = '' } = opt;
  const rooms = SPACES.filter((s) => s.floor === floor);
  const selected = rooms.find((s) => s.id === selectedId);

  // View window
  let vb = { ...B };
  if (zoom && selected) {
    const [x, y, w, h] = selected.box;
    vb = {
      x: clamp(x + w / 2 - ZOOM_W / 2, B.x, B.x + B.w - ZOOM_W),
      y: clamp(y + h / 2 - ZOOM_H / 2, B.y, B.y + B.h - ZOOM_H),
      w: ZOOM_W,
      h: ZOOM_H,
    };
  }
  const k = vb.w / B.w; // 1 = whole floor, < 1 = zoomed in

  const parts = [
    `<defs><pattern id="stairs-${floor}" width="7" height="7" patternUnits="userSpaceOnUse">` +
      `<path d="M0 0H7" class="map-stair-line"/></pattern></defs>`,
  ];
  for (const b of BLOCKS[floor] || []) parts.push(rect(b, 'map-block', 'rx="8"'));
  for (const v of VOIDS[floor] || []) {
    parts.push(rect(v, 'map-void', 'rx="8"'));
    parts.push(
      `<text class="map-void-label" x="${v[0] + v[2] / 2}" y="${v[1] + v[3] / 2}" font-size="${22 * Math.max(k, 0.6)}">Atrium — open to Floor 1</text>`,
    );
  }
  for (const s of STAIRS[floor] || []) parts.push(rect(s, 'map-stairs', `fill="url(#stairs-${floor})"`));

  for (const s of rooms) {
    const cls = ['map-room'];
    if (s.requestable) cls.push('is-req');
    if (matchIds && !matchIds.has(s.id)) cls.push('is-dim');
    if (s.id === selectedId) cls.push('is-sel');
    const name = `${s.label}, room ${s.code}${s.requestable ? ', requestable' : ''}`;
    parts.push(
      `<a href="#/space/${encodeURIComponent(s.id)}" aria-label="${escAttr(name)}">` +
        `${rect(s.box, cls.join(' '), 'rx="4"')}<title>${escAttr(name)}</title></a>`,
    );
  }

  // Room codes. Whole floor: requestable rooms only. Zoomed: every room, so
  // neighbours can be used as landmarks.
  for (const s of rooms) {
    if (s.id === selectedId) continue;
    const [x, y, w, h] = s.box;
    if (zoom) {
      parts.push(
        `<text class="map-code ${s.requestable ? 'is-req' : 'is-plain'}" x="${x + w / 2}" y="${y + h / 2}" font-size="${26 * k}">${s.code}</text>`,
      );
      continue;
    }
    if (!s.requestable || (matchIds && !matchIds.has(s.id)) || w < 50) continue;
    parts.push(
      `<text class="map-code is-req" x="${x + w / 2}" y="${y + h / 2}" font-size="${Math.min(32, Math.max(24, w / 2.6))}">${s.code}</text>`,
    );
  }

  if (selected && zoom) {
    // Zoomed: the page heading already names the room, so mark it in place
    // (pin + code) instead of a tag that would hide its neighbours.
    const [x, y, w, h] = selected.box;
    const cx = x + w / 2;
    parts.push(
      `<g class="map-pin" transform="translate(${cx} ${y + h * 0.5}) scale(${k})">` +
        `<path d="M0 0 C -14 -22 -24 -32 -24 -46 a24 24 0 1 1 48 0 C 24 -32 14 -22 0 0Z"/>` +
        `<circle cx="0" cy="-46" r="9"/></g>` +
        `<text class="map-code is-sel" x="${cx}" y="${y + h * 0.5 + 22 * k}" font-size="${28 * k}">${selected.code}</text>`,
    );
  } else if (selected) {
    const [x, y, w, h] = selected.box;
    const cx = x + w / 2;
    const ty = Math.max(y + Math.min(h / 2, 30 * k), vb.y + 76 * k);
    const fs = 30 * k;
    const tag = `${selected.label} · ${selected.code}`;
    const tagW = Math.min(tag.length * fs * 0.6 + fs * 1.4, vb.w - 12 * k);
    const tagH = fs * 1.65;
    const tagX = clamp(cx - tagW / 2, vb.x + 6 * k, vb.x + vb.w - tagW - 6 * k);
    const above = ty - 72 * k - tagH - 8 * k;
    const tagY = above < vb.y + 4 * k ? ty + 14 * k : above;
    parts.push(
      `<g class="map-pin" transform="translate(${cx} ${ty}) scale(${k})">` +
        `<path d="M0 0 C -14 -22 -24 -32 -24 -46 a24 24 0 1 1 48 0 C 24 -32 14 -22 0 0Z"/>` +
        `<circle cx="0" cy="-46" r="9"/></g>` +
        `<g class="map-tag"><rect x="${tagX}" y="${tagY}" width="${tagW}" height="${tagH}" rx="${tagH / 2}"/>` +
        `<text x="${tagX + tagW / 2}" y="${tagY + tagH / 2}" font-size="${fs}">${escAttr(tag)}</text></g>`,
    );
  }

  const label = selected
    ? `Simplified map of Floor ${floor}. ${selected.label} (${selected.code}) is marked.`
    : `Simplified map of Floor ${floor}. Requestable spaces are highlighted.`;

  return html`<figure class="map">
    <figcaption class="map-cap"><span class="floor-tag">Floor ${floor}</span>${tools}</figcaption>
    ${raw(
      `<svg viewBox="${vb.x} ${vb.y} ${vb.w} ${vb.h}" role="img" aria-label="${escAttr(label)}" preserveAspectRatio="xMidYMid meet">${parts.join('')}</svg>`,
    )}
  </figure>`;
}

export function mapLegend() {
  return html`<ul class="map-legend" aria-label="Map key">
    <li><span class="key key-req"></span>Requestable</li>
    <li><span class="key key-room"></span>Other space</li>
    <li><span class="key key-stairs"></span>Stairs</li>
    <li class="map-legend-note">Approximate, traced from the PAS floor plan. Plan orientation, not compass north.</li>
  </ul>`;
}
