// One error type for every backend, so screens can react the same way.
//   kind: 'network'  – we could not reach the shared system (or lost the reply)
//         'rule'     – the server refused the request (bad time, limit, ...)
//         'conflict' – the time clashes with a confirmed booking
//         'auth'     – not signed in / not allowed
//         'unknown'
export class ApiError extends Error {
  constructor(kind, message, code = '') {
    super(message);
    this.kind = kind;
    this.code = code;
  }
}

const CONFLICT_CODES = new Set(['CB_CONFLICT', 'CB_TAKEN']);
const AUTH_CODES = new Set(['CB_AUTH', 'CB_FORBIDDEN']);

/** Server errors look like "CB_CODE|Human readable message". */
export function fromServerMessage(msg) {
  const [code, ...rest] = String(msg).split('|');
  const text = rest.join('|') || msg;
  const kind = CONFLICT_CODES.has(code) ? 'conflict' : AUTH_CODES.has(code) ? 'auth' : 'rule';
  return new ApiError(kind, text, code);
}
