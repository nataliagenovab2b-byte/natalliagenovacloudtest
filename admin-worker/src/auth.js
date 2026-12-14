const encoder = new TextEncoder();
const COOKIE = '__Host-ng_admin';
const SESSION_SECONDS = 2 * 60 * 60;
const failures = new Map();

export const ACCOUNTS_PATH = 'admin/accounts.json';
export const EMPTY_ACCOUNTS = { admins: [], invite: null };
export const reply = (status, body, headers = {}) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers } });
export const validKey = value => typeof value === 'string' && value.length >= 16 && value.length <= 128 && !/[\u0000-\u001f\u007f]/.test(value);
export const validLanguage = value => value === 'ru' || value === 'en';
export const validPage = value => typeof value === 'string' && /^[a-z0-9/_-]{1,120}$/.test(value);
export const validField = value => typeof value === 'string' && /^[a-z0-9/_:.-]{1,160}$/.test(value);
export const configured = env => !!(env.GITHUB_TOKEN && env.SUPER_ADMIN_KEY && env.INITIAL_INVITE_KEY && env.AUTH_PEPPER);
export const sameOrigin = request => request.headers.get('Origin') === new URL(request.url).origin;

export async function readJson(request, maxBytes = 256_000) {
  if (!request.headers.get('Content-Type')?.toLowerCase().startsWith('application/json')) throw new Error('content_type');
  const length = Number(request.headers.get('Content-Length'));
  if (length > maxBytes) throw new Error('too_large');
  const bytes = await request.arrayBuffer();
  if (bytes.byteLength > maxBytes) throw new Error('too_large');
  try { return JSON.parse(new TextDecoder().decode(bytes)); }
  catch { throw new Error('invalid_json'); }
}
const b64 = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = value => Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), char => char.charCodeAt(0));
const equal = (a, b) => {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let index = 0; index < a.length; index++) difference |= a[index] ^ b[index];
  return difference === 0;
};
async function hmac(value, secret) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(value)));
}
export const fingerprint = async (value, pepper) => b64(await hmac(`key:${value}`, pepper));
export const matchesSecret = async (value, secret, pepper) => !!secret && equal(unb64(await fingerprint(value, pepper)), unb64(await fingerprint(secret, pepper)));
export async function hashKey(value, salt = b64(crypto.getRandomValues(new Uint8Array(16)))) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(value), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: unb64(salt), iterations: 210_000, hash: 'SHA-256' }, key, 256);
  return { salt, hash: b64(new Uint8Array(bits)) };
}
export async function matchesHash(value, salt, expected) {
  if (!salt || !expected) return false;
  return equal(unb64((await hashKey(value, salt)).hash), unb64(expected));
}
export async function issueSession(env, role, id = null, version = null) {
  const payload = b64(encoder.encode(JSON.stringify({ role, id, version, exp: Date.now() + SESSION_SECONDS * 1000 })));
  const signature = b64(await hmac(`session:${payload}`, env.AUTH_PEPPER));
  return `${COOKIE}=${payload}.${signature}; Path=/; Max-Age=${SESSION_SECONDS}; HttpOnly; Secure; SameSite=Strict`;
}
export const clearSession = () => `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict`;
export async function session(request, env, repo) {
  const raw = request.headers.get('Cookie')?.split(';').map(part => part.trim()).find(part => part.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
  if (!raw || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(raw)) return null;
  const [payload, signature] = raw.split('.');
  try {
    if (!equal(unb64(signature), await hmac(`session:${payload}`, env.AUTH_PEPPER))) return null;
    const data = JSON.parse(new TextDecoder().decode(unb64(payload)));
    if (!data.exp || data.exp <= Date.now()) return null;
    if (data.role === 'super') {
      const version = await fingerprint(env.SUPER_ADMIN_KEY, env.AUTH_PEPPER);
      return data.version === version ? { role: 'super', name: 'Super admin' } : null;
    }
    if (data.role !== 'admin' || typeof data.id !== 'string') return null;
    const { data: accounts } = await repo.json(ACCOUNTS_PATH, EMPTY_ACCOUNTS);
    const admin = accounts.admins.find(item => item.id === data.id);
    return admin && data.version === admin.fingerprint ? { role: 'admin', id: admin.id, name: admin.name } : null;
  } catch { return null; }
}
export function limited(request) {
  const address = request.headers.get('CF-Connecting-IP') || 'unknown';
  const record = failures.get(address);
  return !!(record && record.until > Date.now() && record.count >= 8);
}
export function failAttempt(request) {
  const address = request.headers.get('CF-Connecting-IP') || 'unknown';
  const record = failures.get(address);
  const now = Date.now();
  failures.set(address, { count: record && record.until > now ? record.count + 1 : 1, until: now + 15 * 60_000 });
  if (failures.size > 10_000) failures.clear();
}
export function clearAttempts(request) { failures.delete(request.headers.get('CF-Connecting-IP') || 'unknown'); }
