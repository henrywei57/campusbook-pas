// Tiny HTML templating. Every interpolated value is escaped unless it is
// already the result of html`` or raw(). This matters: request purposes are
// typed by users and shown to reviewers.

class Raw {
  constructor(s) {
    this.s = s;
  }
  toString() {
    return this.s;
  }
}

export const raw = (s) => new Raw(String(s));

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ESC[c]);

function str(v) {
  if (v == null || v === false || v === true) return '';
  if (v instanceof Raw) return v.s;
  if (Array.isArray(v)) return v.map(str).join('');
  return esc(v);
}

export function html(strings, ...vals) {
  let out = strings[0];
  for (let i = 0; i < vals.length; i++) out += str(vals[i]) + strings[i + 1];
  return new Raw(out);
}

/** Replace an element's content, keeping keyboard focus where it was. */
export function mount(el, view) {
  const active = document.activeElement;
  const focusId = active && active.id && el.contains(active) ? active.id : null;
  el.innerHTML = str(view);
  if (focusId) {
    const next = document.getElementById(focusId);
    if (next) next.focus({ preventScroll: true });
  }
}
