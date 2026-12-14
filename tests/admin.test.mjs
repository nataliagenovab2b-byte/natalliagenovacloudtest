import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../admin-worker/src/index.js';

const origin = 'https://natalliagenova.com';
function fakeGitHub() {
  const files = new Map([
    ['admin/accounts.json', Buffer.from('{"admins":[],"invite":null}\n')],
    ['figma-preview/content/overrides.json', Buffer.from('{}\n')],
  ]);
  const sha = bytes => `sha-${bytes.length}-${bytes[0] || 0}`;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options = {}) => {
    const target = new URL(url);
    assert.equal(target.hostname, 'api.github.com');
    assert.equal(options.headers.Authorization, 'Bearer test-github-token');
    if (target.pathname.endsWith('/git/trees/main')) {
      return Response.json({ truncated: false, tree: [...files.keys()].map(path => ({ path, type: 'blob' })) });
    }
    const path = decodeURIComponent(target.pathname.split('/contents/')[1] || '');
    if (!path) return Response.json({ message: 'Not Found' }, { status: 404 });
    const current = files.get(path);
    if (!options.method || options.method === 'GET') {
      if (!current) return Response.json({ message: 'Not Found' }, { status: 404 });
      if (options.headers.Accept.includes('raw')) return new Response(current);
      return Response.json({ type: 'file', sha: sha(current), encoding: 'base64', content: current.toString('base64') });
    }
    const body = JSON.parse(options.body);
    if (options.method === 'PUT') {
      if ((current && body.sha !== sha(current)) || (!current && body.sha)) return Response.json({ message: 'Conflict' }, { status: 409 });
      files.set(path, Buffer.from(body.content, 'base64'));
      return Response.json({ content: { path, sha: sha(files.get(path)) } });
    }
    if (options.method === 'DELETE') {
      if (!current || body.sha !== sha(current)) return Response.json({ message: 'Conflict' }, { status: 409 });
      files.delete(path);
      return Response.json({ content: null });
    }
    return Response.json({ message: 'Not Found' }, { status: 404 });
  };
  return { files, restore: () => { globalThis.fetch = originalFetch; } };
}
function environment() {
  return {
    GITHUB_TOKEN: 'test-github-token', SUPER_ADMIN_KEY: 'test-super-admin-key-123456',
    INITIAL_INVITE_KEY: 'test-invite-code-123456789', AUTH_PEPPER: 'test-pepper-secret-12345678901234567890',
  };
}
async function call(env, path, method = 'GET', body, cookie, customOrigin = origin) {
  const headers = { Origin: customOrigin, 'CF-Connecting-IP': '127.0.0.2' };
  if (cookie) headers.Cookie = cookie;
  if (body && !(body instanceof FormData)) headers['Content-Type'] = 'application/json';
  const request = new Request(`${origin}${path}`, { method, headers, body: body instanceof FormData ? body : body === undefined ? undefined : JSON.stringify(body) });
  return worker.fetch(request, env);
}

test('GitHub-backed admin login, role checks, edits, image uploads, articles and invite rotation', async () => {
  const github = fakeGitHub();
  try {
    const env = environment();
    assert.equal((await call(env, '/api/admin/me')).status, 401);
    assert.equal((await call(env, '/api/admin/login', 'POST', { code: env.SUPER_ADMIN_KEY }, null, 'https://other.example')).status, 403);
    assert.equal((await call(env, '/api/admin/login', 'POST', { code: 'wrong-but-long-enough-code' })).status, 401);
    const superLogin = await call(env, '/api/admin/login', 'POST', { code: env.SUPER_ADMIN_KEY });
    assert.equal(superLogin.status, 200);
    const superCookie = superLogin.headers.get('Set-Cookie').split(';')[0];
    assert.match(superLogin.headers.get('Set-Cookie'), /HttpOnly; Secure; SameSite=Strict/);
    assert.equal((await call(env, '/api/admin/accounts', 'GET', undefined, superCookie)).status, 200);

    const adminKey = 'test-regular-admin-key-123456';
    assert.equal((await call(env, '/api/admin/register', 'POST', { code: adminKey, inviteCode: 'wrong-but-long-enough-code' })).status, 403);
    assert.equal((await call(env, '/api/admin/register', 'POST', { code: adminKey, inviteCode: env.INITIAL_INVITE_KEY })).status, 201);
    assert.doesNotMatch(github.files.get('admin/accounts.json').toString(), /test-regular-admin-key/);
    const adminLogin = await call(env, '/api/admin/login', 'POST', { code: adminKey });
    assert.equal(adminLogin.status, 200);
    const adminCookie = adminLogin.headers.get('Set-Cookie').split(';')[0];
    assert.equal((await call(env, '/api/admin/accounts', 'GET', undefined, adminCookie)).status, 403);
    assert.equal((await call(env, '/api/admin/invite', 'PUT', { code: 'another-invite-code-123456' }, adminCookie)).status, 403);

    const override = { page: 'index', field: 'text:home:h1:0', lang: 'en', value: 'A new heading' };
    assert.equal((await call(env, '/api/admin/content', 'PUT', override, adminCookie)).status, 200);
    assert.equal(JSON.parse(github.files.get('figma-preview/content/overrides.json')).index.en[override.field], 'A new heading');
    const content = await call(env, '/api/admin/content?page=index&lang=en', 'GET', undefined, adminCookie);
    assert.equal((await content.json()).items[override.field], 'A new heading');
    assert.equal((await call(env, '/api/admin/content', 'PUT', { ...override, field: 'url:main:a:0', value: 'javascript:alert(1)' }, adminCookie)).status, 400);

    const form = new FormData();
    form.append('image', new File([new Uint8Array([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,...new Array(20).fill(0)])], 'photo.png', { type: 'image/png' }));
    const imageResponse = await call(env, '/api/admin/upload', 'POST', form, adminCookie);
    assert.equal(imageResponse.status, 201);
    const image = await imageResponse.json();
    assert.match(image.url, /^\/assets\/uploads\//);
    assert.equal((await call(env, image.previewUrl, 'GET', undefined, adminCookie)).status, 200);

    const publication = { kind: 'article', status: 'published', images: [image.url], localizations: { en: { title: 'Test article', summary: 'Summary', body: 'A paragraph about care.', sources: [{ label: 'Source', url: 'https://example.org/source' }] } } };
    const saved = await call(env, '/api/admin/posts', 'PUT', publication, adminCookie);
    assert.equal(saved.status, 200);
    const { id } = await saved.json();
    assert.equal(JSON.parse(github.files.get(`admin/posts/${id}.json`)).localizations.en.title, 'Test article');
    const listing = await call(env, '/api/admin/posts?kind=article', 'GET', undefined, adminCookie);
    assert.equal((await listing.json()).posts[0].localizations.en.title, 'Test article');

    assert.equal((await call(env, '/api/admin/invite', 'PUT', { code: 'another-invite-code-123456' }, superCookie)).status, 200);
    assert.equal((await call(env, '/api/admin/register', 'POST', { code: 'second-admin-key-12345678', inviteCode: env.INITIAL_INVITE_KEY })).status, 403);
    assert.equal((await call(env, '/api/admin/register', 'POST', { code: 'second-admin-key-12345678', inviteCode: 'another-invite-code-123456' })).status, 201);
    const accounts = JSON.parse(github.files.get('admin/accounts.json'));
    const firstId = accounts.admins[0].id;
    assert.equal((await call(env, `/api/admin/accounts/${firstId}`, 'DELETE', undefined, superCookie)).status, 200);
    assert.equal((await call(env, '/api/admin/me', 'GET', undefined, adminCookie)).status, 401);
  } finally { github.restore(); }
});
