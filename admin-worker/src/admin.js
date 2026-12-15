import { GitHubRepo, GitHubError } from './github.js';
import {
  ACCOUNTS_PATH, EMPTY_ACCOUNTS, reply, readJson, sameOrigin, validLanguage, validPage,
  validField, validKey, configured, session, issueSession, clearSession, limited,
  failAttempt, clearAttempts, hashKey, matchesHash,
} from './auth.js';

const CONTENT_PATH = 'figma-preview/content/overrides.json';
const POST_PREFIX = 'admin/posts/';
const PUBLIC_POSTS = 'figma-preview/content/posts.json';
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
async function inviteMatches(value, data) { return !!data.invite && matchesHash(value, data.invite.salt, data.invite.hash); }
async function codeInUse(value, data, exceptId = null) {
  if (data.super && await matchesHash(value, data.super.salt, data.super.hash)) return true;
  if (await inviteMatches(value, data)) return true;
  for (const admin of data.admins) {
    if (admin.id !== exceptId && await matchesHash(value, admin.salt, admin.key_hash)) return true;
  }
  return false;
}
function fieldError(lang, field, reason, line) {
  const error = new ApiError('invalid_content');
  error.details = { lang, field, reason, line };
  throw error;
}

function parseSources(input, lang) {
  const lines = typeof input === 'string' ? input.split(/\r?\n/) : input ?? [];
  if (!Array.isArray(lines)) fieldError(lang, 'sources', 'invalid');
  const sources = [];
  for (const [index, source] of lines.entries()) {
    let label = source?.label, url = source?.url;
    if (typeof source === 'string' || (typeof label === 'string' && url === '')) {
      const line = (typeof source === 'string' ? source : label).trim().replace(/^(?:[-*•]|\d+[.)])\s+/, '');
      if (!line) continue;
      if (line.length > 3100) fieldError(lang, 'sources', 'label', index + 1);
      const markdown = line.match(/^\[(.+)\]\((https:\/\/\S+)\)$/i);
      const named = line.match(/^(.*?)\s*\|\s*(.*)$/);
      const link = line.match(/^(?:(.*?)\s+)?(https:\/\/\S+)$/i);
      const match = markdown || named || link;
      if (match) {
        label = (match[1] || '').trim().replace(/\s+[-—–]$/, '');
        url = match[2];
      } else {
        if (/https?:|^[a-z]+:\/\//i.test(line)) fieldError(lang, 'sources', 'url', index + 1);
        label = line; url = '';
      }
      if (named && !url) fieldError(lang, 'sources', 'url', index + 1);
    }
    if (sources.length >= 30) fieldError(lang, 'sources', 'count', index + 1);
    if (typeof url !== 'string') fieldError(lang, 'sources', 'url', index + 1);
    url = url.trim();
    if (url) {
      if (!/^https:\/\/[^\s\\]+$/i.test(url) || url.length > 2000) fieldError(lang, 'sources', 'url', index + 1);
      let parsed;
      try { parsed = new URL(url); } catch { fieldError(lang, 'sources', 'url', index + 1); }
      if (parsed.username || parsed.password) fieldError(lang, 'sources', 'url', index + 1);
      if (!label || label === url) label = parsed.hostname;
    }
    if (!validText(label, 1000)) fieldError(lang, 'sources', 'label', index + 1);
    sources.push({ label: label.trim(), url });
  }
  return sources;
}

function validateLocalization(locales) {
  if (!locales || typeof locales !== 'object' || Array.isArray(locales)) fieldError(null, 'title', 'empty');
  const result = {};
  for (const lang of ['ru', 'en']) {
    const item = locales[lang];
    if (item == null) continue;
    const fields = {};
    for (const [key, limit] of Object.entries({ title: 250, summary: 1000, body: 200_000 })) {
      const input = item[key] ?? '';
      if (typeof input !== 'string') fieldError(lang, key, 'invalid');
      const value = input.replace(/\r\n?|[\u000b\u000c]/g, '\n').trim();
      if (value.length > limit) fieldError(lang, key, 'length');
      if (value && !validText(value, limit)) fieldError(lang, key, 'invalid');
      fields[key] = value;
    }
    const sources = parseSources(item.sources, lang);
    if (!fields.title && !fields.body && !fields.summary && !sources.length) continue;
    if (!fields.title) fieldError(lang, 'title', 'required');
    if (!fields.body) fieldError(lang, 'body', 'required');
    result[lang] = { ...fields, sources };
  }
  if (!Object.keys(result).length) fieldError(null, 'title', 'empty');
  return result;
}

async function imageData(file) {
  if (!(file instanceof File) || file.size < 16) reject('invalid_image');
  if (file.size > 5_000_000) reject('file_too_large', 413);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const png = [0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a].every((value, index) => bytes[index] === value);
  const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const webp = String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP';
  const ext = png ? 'png' : jpeg ? 'jpg' : webp ? 'webp' : null;
  if (!ext) reject('invalid_image_type');
  return { bytes, name: `${crypto.randomUUID()}.${ext}` };
}

async function readPost(request) {
  const limit = 900_000;
  if (!request.headers.get('Content-Type')?.toLowerCase().startsWith('multipart/form-data')) {
    return { body: await readJson(request, limit), files: [] };
  }
  if (Number(request.headers.get('Content-Length')) > 26_000_000) reject('too_large', 413);
  let form;
  try { form = await request.formData(); } catch { reject('invalid_request'); }
  const json = form.get('post');
  if (typeof json !== 'string') reject('invalid_request');
  if (new TextEncoder().encode(json).length > limit) reject('too_large', 413);
  try { return { body: JSON.parse(json), files: form.getAll('image') }; } catch { reject('invalid_json'); }
}

async function savePublication(repo, head, id, post, entries, message) {
  const catalog = await repo.raw(PUBLIC_POSTS, head.sha);
  if (!catalog) reject('catalog_unavailable', 503);
  const current = JSON.parse(new TextDecoder().decode(catalog));
  const published = current.filter(item => item.id !== id && item.status === 'published');
  if (post?.status === 'published') published.push(post);
  published.sort((first, second) => second.published_at - first.published_at);
  entries.push(post ? { path: postPath(id), content: JSON.stringify(post) + '\n' } : { path: postPath(id), sha: null });
  entries.push({ path: PUBLIC_POSTS, content: JSON.stringify(published) + '\n' });
  await repo.commitFiles(head, entries, message);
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
    const data = await accounts(repo);
    if (data.super && await matchesHash(body.code, data.super.salt, data.super.hash)) {
      role = 'super'; version = data.super.hash;
    } else {
      for (const admin of data.admins) {
        if (await matchesHash(body.code, admin.salt, admin.key_hash)) {
          role = 'admin'; id = admin.id; version = admin.key_hash; break;
        }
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
      !await inviteMatches(body.inviteCode, data) || await codeInUse(body.code, data)) {
      failAttempt(request); return bad('invalid_registration', 403);
    }
    const id = crypto.randomUUID();
    const { salt, hash } = await hashKey(body.code);
    const result = await repo.mutateJson(ACCOUNTS_PATH, EMPTY_ACCOUNTS, async current => {
      if (await codeInUse(body.code, current)) return reject('code_already_used', 409);
      current.admins.push({ id, name: `Admin ${current.admins.length + 1}`, salt, key_hash: hash, created_at: Date.now() });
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
      if (!validKey(body?.code)) return bad('invalid_code');
      const { salt, hash } = await hashKey(body.code), newId = crypto.randomUUID();
      const result = await repo.mutateJson(ACCOUNTS_PATH, EMPTY_ACCOUNTS, async data => {
        if (await codeInUse(body.code, data)) return reject('code_already_used', 409);
        data.admins.push({ id: newId, name: `Admin ${data.admins.length + 1}`, salt, key_hash: hash, created_at: Date.now() });
        return { id: newId, name: data.admins.at(-1).name };
      }, 'Add website administrator');
      return reply(201, { account: result });
    }
    if (id && method === 'PATCH') {
      const body = await readJson(request, 4096);
      if (body.name === undefined && body.code === undefined) return bad();
      if (body.name !== undefined && !validText(body.name, 80)) return bad('invalid_name');
      if (body.code !== undefined && !validKey(body.code)) return bad('invalid_code');
      const credential = body.code === undefined ? null : await hashKey(body.code);
      await repo.mutateJson(ACCOUNTS_PATH, EMPTY_ACCOUNTS, async data => {
        const admin = data.admins.find(item => item.id === id);
        if (!admin) return reject('not_found', 404);
        if (credential && await codeInUse(body.code, data, id)) return reject('code_already_used', 409);
        if (body.name !== undefined) admin.name = body.name.trim();
        if (credential) { admin.salt = credential.salt; admin.key_hash = credential.hash; }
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
    const data = await accounts(repo);
    if (!validKey(body?.code) || (data.super && await matchesHash(body.code, data.super.salt, data.super.hash))) return bad('invalid_code');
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
    const files = await repo.list('');
    const paths = files.filter(item => item.startsWith(POST_PREFIX) && /^[0-9a-f-]{36}\.json$/.test(item.slice(POST_PREFIX.length)));
    const uploads = files.filter(item => item.startsWith(IMAGE_PREFIX)).map(item => item.slice('figma-preview'.length)).filter(validImage);
    const posts = (await Promise.all(paths.map(async item => (await repo.json(item, null)).data))).filter(item => item && (!kind || item.kind === kind));
    posts.sort((a, b) => b.updated_at - a.updated_at);
    return reply(200, { posts, uploads });
  }
  if (path === 'posts' && method === 'PUT') {
    const { body, files } = await readPost(request);
    if (!['article', 'story'].includes(body?.kind) || !['draft', 'published'].includes(body?.status)) return bad();
    const locales = validateLocalization(body.localizations);
    if (!Array.isArray(body.images) || body.images.length > 5) return bad('invalid_images');
    const existing = body.images.filter(image => image !== null);
    if (existing.length + files.length !== body.images.length || new Set(existing).size !== existing.length || !existing.every(validImage)) return bad('invalid_images');
    const id = body.id || crypto.randomUUID();
    if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/.test(id)) return bad('invalid_id');
    const head = await repo.head();
    const { data: old } = await repo.json(postPath(id), null, head.sha);
    if (body.id && !old) return bad('not_found', 404);
    if (old && old.kind !== body.kind) return bad('invalid_kind');
    if (old && body.updated_at != null && body.updated_at !== old.updated_at) return bad('git_conflict', 409);
    for (const image of existing) if (!await repo.exists(imagePath(image), head.sha)) return bad('invalid_images');
    const entries = [];
    const images = [];
    for (const image of body.images) {
      if (image !== null) { images.push(image); continue; }
      const { bytes, name } = await imageData(files.shift());
      entries.push({ path: `${IMAGE_PREFIX}${name}`, sha: await repo.blob(bytes) });
      images.push(`/assets/uploads/${name}`);
    }
    const post = {
      id, slug: old?.slug || `${body.kind}-${id}`, kind: body.kind, status: body.status,
      published_at: body.status === 'published' ? old?.published_at || Date.now() : null,
      updated_at: Date.now(), localizations: locales, images,
    };
    if (new TextEncoder().encode(JSON.stringify(post)).length > 950_000) return bad('too_large', 413);
    await savePublication(repo, head, id, post, entries, `${old ? 'Update' : 'Add'} ${body.kind}`);
    return reply(200, { id, slug: post.slug, status: post.status, post, deployment: 'pending' });
  }
  if (path.startsWith('posts/') && method === 'DELETE') {
    const id = path.slice('posts/'.length);
    if (!/^[0-9a-f-]{36}$/.test(id)) return bad();
    const head = await repo.head();
    const existing = await repo.file(postPath(id), head.sha);
    if (!existing) return bad('not_found', 404);
    await savePublication(repo, head, id, null, [], 'Remove website publication');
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
    const { bytes, name } = await imageData(form.get('image'));
    const pathToImage = `${IMAGE_PREFIX}${name}`;
    await repo.put(pathToImage, bytes, 'Upload website image');
    return reply(201, { url: `/assets/uploads/${name}`, previewUrl: `/api/admin/preview?file=${encodeURIComponent(pathToImage)}`, deployment: 'pending' });
  }

  return bad('not_found', 404);
}

export async function onRequest(context, path) {
  try { return await handle(context, path); }
  catch (error) {
    if (error instanceof ApiError && error.details) return reply(error.status, { error: error.code, ...error.details });
    if (error instanceof ApiError || error instanceof GitHubError) return bad(error.code, error.status);
    if (['content_type', 'too_large', 'invalid_json'].includes(error.message)) return bad(error.message, error.message === 'too_large' ? 413 : 400);
    console.error('Admin API error:', error?.name || 'unknown');
    return bad('server_error', 500);
  }
}
