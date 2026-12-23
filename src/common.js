export class Refuse extends Error { constructor(status, code) { super(code); this.status = status; } }
export const json = (o, status = 200, headers = {}) =>
  Response.json(o, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers } });
