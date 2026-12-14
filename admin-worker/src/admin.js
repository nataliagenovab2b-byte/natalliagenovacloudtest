import { GitHubRepo, GitHubError } from './github.js';
import {
  ACCOUNTS_PATH, EMPTY_ACCOUNTS, reply, readJson, sameOrigin, validLanguage, validPage,
  validField, validKey, configured, session, issueSession, clearSession, limited,
  failAttempt, clearAttempts, fingerprint, hashKey, matchesHash, matchesSecret,
} from './auth.js';

const CONTENT_PATH = 'figma-preview/content/overrides.json';
const POST_PREFIX = 'admin/posts/';
const IMAGE_PREFIX = 'figma-preview/assets/uploads/';
const bad = (code = 'invalid_request', status = 400) => reply(status, { error: code });
const validText = (value, max) => typeof value === 'string' && value.trim().length > 0 && value.length <= max && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value);
const postPath = id => `${POST_PREFIX}${id}.json`;
const imagePath = url => `${IMAGE_PREFIX}${url.split('/').at(-1)}`;
const validImage = value => typeof value === 'string' && /^\/assets\/uploads\/[0-9a-f-]{36}\.(png|jpg|webp)$/.test(value);

class ApiError extends Error {
  constructor(code, status = 400) { super(code); this.code = code; this.status = status; }
}
const reject = (code, status) => { throw new ApiError(code, status); };

async function accounts(repo) { return (await repo.json(ACCOUNTS_PATH, EMPTY_ACCOUNTS)).data; }
async function inviteMatches(value, env, data) {
  return data.invite ? matchesHash(value, data.invite.salt, data.invite.hash) : matchesSecret(value, env.INITIAL_INVITE_KEY, env.AUTH_PEPPER);
}
function validateLocalization(locales) {
  if (!locales || typeof locales !== 'object' || Array.isArray(locales)) return null;
  const result = {};
  for (const lang of ['ru', 'en']) {
    const item = locales[lang];
    if (!item) continue;
    if (!validText(item.title, 250) || !validText(item.body, 200_000) || typeof item.summary !== 'string' || item.summary.length > 1000) return null;
    if (!Array.isArray(item.sources) || item.sources.length > 30) return null;
    const sources = [];
    for (const source of item.sources) {
      if (!source || !validText(source.label, 200) || typeof source.url !== 'string' || source.url.length > 2000 || !/^https:\/\/[^\s]+$/i.test(source.url)) return null;
      sources.push({ label: source.label.trim(), url: source.url.trim() });
    }
    result[lang] = { title: item.title.trim(), summary: item.summary.trim(), body: item.body.trim(), sources };
  }
  return Object.keys(result).length ? result : null;
}

async function handle({ request, env }, path) {
  if (!configured(env)) return bad('admin_not_configured', 503);
  if (request.method !== 'GET' && !sameOrigin(request)) return bad('forbidden_origin', 403);
  const repo = new GitHubRepo(env.GITHUB_TOKEN);
  const method = request.method;

  if (path === 'login' && method === 'POST') {
    if (limited(request)) return bad('too_many_attempts', 429);
    const body = await readJson(request, 2048);
    if (!validKey(body?.code)) { failAttempt(request); return bad('invalid_code', 401); }
    let role = null, id = null, version = null;
    if (await matchesSecret(body.code, env.SUPER_ADMIN_KEY, env.AUTH_PEPPER)) {
      role = 'super'; version = await fingerprint(env.SUPER_ADMIN_KEY, env.AUTH_PEPPER);
    } else {
      const fp = await fingerprint(body.code, env.AUTH_PEPPER);
      const data = await accounts(repo);
      const admin = data.admins.find(item => item.fingerprint === fp);
      if (admin && await matchesHash(body.code, admin.salt, admin.key_hash)) {
        role = 'admin'; id = admin.id; version = admin.fingerprint;
      }
    }
    if (!role) { failAttempt(request); return bad('invalid_code', 401); }
    clearAttempts(request);
    return reply(200, { role }, { 'Set-Cookie': await issueSession(env, role, id, version) });
  }

  if (path === 'register' && method === 'POST') {
    if (limited(request)) return bad('too_many_attempts', 429);
    const body = await readJson(request, 4096);
    const data = await accounts(repo);
    if (!validKey(body?.code) || !validKey(body?.inviteCode) ||
      !await inviteMatches(body.inviteCode, env, data) ||
      await matchesSecret(body.code, env.SUPER_ADMIN_KEY, env.AUTH_PEPPER) ||
      await inviteMatches(body.code, env, data)) {
      failAttempt(request); return bad('invalid_registration', 403);
    }
    const id = crypto.randomUUID(), fp = await fingerprint(body.code, env.AUTH_PEPPER);
    const { salt, hash } = await hashKey(body.code);
    const result = await repo.mutateJson(ACCOUNTS_PATH, EMPTY_ACCOUNTS, current => {
      if (current.admins.some(item => item.fingerprint === fp)) return reject('code_already_used', 409);
      current.admins.push({ id, name: `Admin ${current.admins.length + 1}`, fingerprint: fp, salt, key_hash: hash, created_at: Date.now() });
      return { id, name: current.admins.at(-1).name };
    }, 'Add website administrator');
    clearAttempts(request);
    return reply(201, result);
  }

  const user = await session(request, env, repo);
  if (!user) return bad('unauthorized', 401);
  if (path === 'me' && method === 'GET') return reply(200, { role: user.role, name: user.name });
  if (path === 'logout' && method === 'POST') return reply(200, { ok: true }, { 'Set-Cookie': clearSession() });

  if (path === 'accounts' || path.startsWith('accounts/')) {
    if (user.role !== 'super') return bad('forbidden', 403);
    const id = path.startsWith('accounts/') ? path.slice('accounts/'.length) : null;
    if (id && !/^[0-9a-f-]{36}$/.test(id)) return bad();
    if (!id && method === 'GET') {
      const data = await accounts(repo);
      return reply(200, { accounts: data.admins.map(({ id, name, created_at }) => ({ id, name, created_at })) });
    }
    if (!id && method === 'POST') {
      const body = await readJson(request, 4096);
      if (!validKey(body?.code) || await matchesSecret(body.code, env.SUPER_ADMIN_KEY, env.AUTH_PEPPER)) return bad('invalid_code');
      const fp = await fingerprint(body.code, env.AUTH_PEPPER), { salt, hash } = await hashKey(body.code), newId = crypto.randomUUID();
      const result = await repo.mutateJson(ACCOUNTS_PATH, EMPTY_ACCOUNTS, data => {
        if (data.admins.some(item => item.fingerprint === fp)) return reject('code_already_used', 409);
        data.admins.push({ id: newId, name: `Admin ${data.admins.length + 1}`, fingerprint: fp, salt, key_hash: hash, created_at: Date.now() });
        return { id: newId, name: data.admins.at(-1).name };
      }, 'Add website administrator');
      return reply(201, { account: result });
    }
    if (id && method === 'PATCH') {
      const body = await readJson(request, 4096);
      if (body.name === undefined && body.code === undefined) return bad();
      if (body.name !== undefined && !validText(body.name, 80)) return bad('invalid_name');
      if (body.code !== undefined && (!validKey(body.code) || await matchesSecret(body.code, env.SUPER_ADMIN_KEY, env.AUTH_PEPPER))) return bad('invalid_code');
      const fp = body.code === undefined ? null : await fingerprint(body.code, env.AUTH_PEPPER);
      const credential = body.code === undefined ? null : await hashKey(body.code);
      await repo.mutateJson(ACCOUNTS_PATH, EMPTY_ACCOUNTS, data => {
        const admin = data.admins.find(item => item.id === id);
        if (!admin) return reject('not_found', 404);
        if (fp && data.admins.some(item => item.id !== id && item.fingerprint === fp)) return reject('code_already_used', 409);
        if (body.name !== undefined) admin.name = body.name.trim();
        if (fp) { admin.fingerprint = fp; admin.salt = credential.salt; admin.key_hash = credential.hash; }
        return true;
      }, 'Update website administrator');
      return reply(200, { ok: true });
    }
    if (id && method === 'DELETE') {
      await repo.mutateJson(ACCOUNTS_PATH, EMPTY_ACCOUNTS, data => {
        if (!data.admins.some(item => item.id === id)) return reject('not_found', 404);
        data.admins = data.admins.filter(item => item.id !== id); return true;
      }, 'Remove website administrator');
      return reply(200, { ok: true });
    }
  }

  if (path === 'invite' && method === 'PUT') {
    if (user.role !== 'super') return bad('forbidden', 403);
    const body = await readJson(request, 4096);
    if (!validKey(body?.code) || await matchesSecret(body.code, env.SUPER_ADMIN_KEY, env.AUTH_PEPPER)) return bad('invalid_code');
    const credential = await hashKey(body.code);
    await repo.mutateJson(ACCOUNTS_PATH, EMPTY_ACCOUNTS, data => { data.invite = credential; return true; }, 'Rotate website administrator invitation code');
    return reply(200, { ok: true });
  }

  if (path === 'content' && method === 'GET') {
    const url = new URL(request.url), page = url.searchParams.get('page'), lang = url.searchParams.get('lang');
    if (!validPage(page) || !validLanguage(lang)) return bad();
    const { data } = await repo.json(CONTENT_PATH, {});
    return reply(200, { items: data[page]?.[lang] || {} });
  }
  if (path === 'content' && (method === 'PUT' || method === 'DELETE')) {
    const body = await readJson(request, 24_000);
    if (!validPage(body?.page) || !validField(body?.field) || !validLanguage(body?.lang)) return bad();
    if (method === 'PUT') {
      if (typeof body.value !== 'string' || body.value.length > 20_000) return bad('invalid_value');
      if (body.field.startsWith('image:') && (!validImage(body.value) || !await repo.exists(imagePath(body.value)))) return bad('invalid_image');
      if (body.field.startsWith('url:') && !/^https:\/\/[^\s]+$/i.test(body.value)) return bad('invalid_url');
    }
    await repo.mutateJson(CONTENT_PATH, {}, data => {
      data[body.page] ||= {}; data[body.page][body.lang] ||= {};
      if (method === 'DELETE') delete data[body.page][body.lang][body.field];
      else data[body.page][body.lang][body.field] = body.value;
      return true;
    }, `${method === 'DELETE' ? 'Reset' : 'Update'} website content`);
    return reply(200, { ok: true, deployment: 'pending' });
  }

  if (path === 'posts' && method === 'GET') {
    const kind = new URL(request.url).searchParams.get('kind');
    if (kind && !['article', 'story'].includes(kind)) return bad();
    const paths = (await repo.list(POST_PREFIX)).filter(item => /^[0-9a-f-]{36}\.json$/.test(item.slice(POST_PREFIX.length)));
    const posts = (await Promise.all(paths.map(async item => (await repo.json(item, null)).data))).filter(item => item && (!kind || item.kind === kind));
    posts.sort((a, b) => b.updated_at - a.updated_at);
    return reply(200, { posts });
  }
  if (path === 'posts' && method === 'PUT') {
    const body = await readJson(request);
    if (!['article', 'story'].includes(body?.kind) || !['draft', 'published'].includes(body?.status)) return bad();
    const locales = validateLocalization(body.localizations);
    if (!locales) return bad('invalid_content');
    if (!Array.isArray(body.images) || body.images.length > 5 || new Set(body.images).size !== body.images.length || body.images.some(image => !validImage(image))) return bad('invalid_images');
    for (const image of body.images) if (!await repo.exists(imagePath(image))) return bad('invalid_images');
    const id = body.id || crypto.randomUUID();
    if (!/^[0-9a-f-]{36}$/.test(id)) return bad('invalid_id');
    const pathToPost = postPath(id);
    const { data: old, sha } = await repo.json(pathToPost, null);
    if (old && old.kind !== body.kind) return bad('invalid_kind');
    const post = {
      id, slug: old?.slug || `${body.kind}-${id}`, kind: body.kind, status: body.status,
      published_at: body.status === 'published' ? old?.published_at || Date.now() : null,
      updated_at: Date.now(), localizations: locales, images: body.images,
    };
    await repo.putJson(pathToPost, post, `${old ? 'Update' : 'Add'} ${body.kind}`, sha);
    return reply(200, { id, slug: post.slug, status: post.status, deployment: 'pending' });
  }
  if (path.startsWith('posts/') && method === 'DELETE') {
    const id = path.slice('posts/'.length);
    if (!/^[0-9a-f-]{36}$/.test(id)) return bad();
    const existing = await repo.file(postPath(id));
    if (!existing) return bad('not_found', 404);
    await repo.delete(postPath(id), 'Remove website publication', existing.sha);
    return reply(200, { ok: true, deployment: 'pending' });
  }

  if (path === 'preview' && method === 'GET') {
    const file = new URL(request.url).searchParams.get('file');
    if (!file || !new RegExp(`^${IMAGE_PREFIX}[0-9a-f-]{36}\\.(png|jpg|webp)$`).test(file)) return bad();
    const image = await repo.raw(file);
    if (!image) return bad('not_found', 404);
    const contentType = file.endsWith('.png') ? 'image/png' : file.endsWith('.jpg') ? 'image/jpeg' : 'image/webp';
    return new Response(image, { headers: { 'Content-Type': contentType, 'Cache-Control': 'private, max-age=60', 'X-Content-Type-Options': 'nosniff' } });
  }
  if (path === 'upload' && method === 'POST') {
    if (Number(request.headers.get('Content-Length')) > 5_500_000) return bad('file_too_large', 413);
    const uploadBytes = await request.arrayBuffer();
    if (uploadBytes.byteLength > 5_500_000) return bad('file_too_large', 413);
    const form = await new Request(request.url, { method: 'POST', headers: { 'Content-Type': request.headers.get('Content-Type') || '' }, body: uploadBytes }).formData();
    const file = form.get('image');
    if (!(file instanceof File) || file.size > 5_000_000 || file.size < 16) return bad('invalid_image');
    const bytes = new Uint8Array(await file.arrayBuffer());
    const png = [0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a].every((value, index) => bytes[index] === value);
    const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    const webp = bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP';
    const ext = png ? 'png' : jpeg ? 'jpg' : webp ? 'webp' : null;
    if (!ext) return bad('invalid_image_type');
    const name = `${crypto.randomUUID()}.${ext}`;
    const pathToImage = `${IMAGE_PREFIX}${name}`;
    await repo.put(pathToImage, bytes, 'Upload website image');
    return reply(201, { url: `/assets/uploads/${name}`, previewUrl: `/api/admin/preview?file=${encodeURIComponent(pathToImage)}`, deployment: 'pending' });
  }

  return bad('not_found', 404);
}

export async function onRequest(context, path) {
  try { return await handle(context, path); }
  catch (error) {
    if (error instanceof ApiError || error instanceof GitHubError) return bad(error.code, error.status);
    if (['content_type', 'too_large', 'invalid_json'].includes(error.message)) return bad(error.message, error.message === 'too_large' ? 413 : 400);
    console.error('Admin API error:', error?.name || 'unknown');
    return bad('server_error', 500);
  }
}
