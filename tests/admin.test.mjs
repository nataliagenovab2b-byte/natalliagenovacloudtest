import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../admin-worker/src/index.js';
import { hashKey } from '../admin-worker/src/auth.js';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const origin = 'https://natalliagenova.com';
const superCode = 'test-super-admin-key-123456';
const inviteCode = 'test-invite-code-123456789';
async function fakeGitHub() {
  const files = new Map([
    ['admin/accounts.json', Buffer.from(JSON.stringify({ admins: [], super: await hashKey(superCode), invite: await hashKey(inviteCode) }))],
    ['figma-preview/content/overrides.json', Buffer.from('{}\n')],
    ['figma-preview/content/posts.json', Buffer.from('[]\n')],
  ]);
  const blobs = new Map(), commits = [];
  let pending;
  const sha = bytes => `sha-${bytes.length}-${bytes[0] || 0}`;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options = {}) => {
    const target = new URL(url);
    assert.equal(target.hostname, 'api.github.com');
    assert.equal(options.headers.Authorization, 'Bearer test-github-token');
    const body = options.body && JSON.parse(options.body);
    const head = `head-${commits.length}`;
    if (target.pathname.endsWith('/commits/main')) return Response.json({ sha: head, commit: { tree: { sha: `tree-${head}` } } });
    if (target.pathname.endsWith('/git/blobs')) {
      const id = `blob-${blobs.size}`;
      blobs.set(id, Buffer.from(body.content, body.encoding));
      return Response.json({ sha: id });
    }
    if (target.pathname.endsWith('/git/trees')) {
      assert.equal(body.base_tree, `tree-${head}`);
      pending = body.tree;
      return Response.json({ sha: 'new-tree' });
    }
    if (target.pathname.endsWith('/git/commits')) {
      assert.deepEqual(body.parents, [head]);
      assert.equal(body.tree, 'new-tree');
      return Response.json({ sha: 'new-commit' });
    }
    if (target.pathname.endsWith('/git/refs/heads/main')) {
      assert.equal(options.method, 'PATCH');
      assert.deepEqual(body, { sha: 'new-commit', force: false });
      for (const entry of pending) {
        if (entry.sha === null) files.delete(entry.path);
        else files.set(entry.path, entry.sha ? blobs.get(entry.sha) : Buffer.from(entry.content));
      }
      commits.push(pending); pending = null;
      return Response.json({});
    }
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
  return { files, commits, restore: () => { globalThis.fetch = originalFetch; } };
}
function environment() {
  return { GITHUB_TOKEN: 'test-github-token' };
}
async function call(env, path, method = 'GET', body, cookie, customOrigin = origin) {
  const headers = { Origin: customOrigin, 'CF-Connecting-IP': '127.0.0.2' };
  if (cookie) headers.Cookie = cookie;
  if (body && !(body instanceof FormData)) headers['Content-Type'] = 'application/json';
  const request = new Request(`${origin}${path}`, { method, headers, body: body instanceof FormData ? body : body === undefined ? undefined : JSON.stringify(body) });
  return worker.fetch(request, env);
}

test('GitHub-backed admin login, role checks, edits, image uploads, articles and invite rotation', async () => {
  const github = await fakeGitHub();
  try {
    const env = environment();
    assert.equal((await call(env, '/api/admin/me')).status, 401);
    assert.equal((await call(env, '/api/admin/login', 'POST', { code: superCode }, null, 'https://other.example')).status, 403);
    assert.equal((await call(env, '/api/admin/login', 'POST', { code: 'wrong-but-long-enough-code' })).status, 401);
    const superLogin = await call(env, '/api/admin/login', 'POST', { code: superCode });
    assert.equal(superLogin.status, 200);
    const superCookie = superLogin.headers.get('Set-Cookie').split(';')[0];
    assert.match(superLogin.headers.get('Set-Cookie'), /HttpOnly; Secure; SameSite=Strict/);
    assert.equal((await call(env, '/api/admin/accounts', 'GET', undefined, superCookie)).status, 200);

    const adminKey = 'test-regular-admin-key-123456';
    assert.equal((await call(env, '/api/admin/register', 'POST', { code: adminKey, inviteCode: 'wrong-but-long-enough-code' })).status, 403);
    assert.equal((await call(env, '/api/admin/register', 'POST', { code: adminKey, inviteCode })).status, 201);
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
    assert.equal((await call(env, '/api/admin/register', 'POST', { code: 'second-admin-key-12345678', inviteCode })).status, 403);
    assert.equal((await call(env, '/api/admin/register', 'POST', { code: 'second-admin-key-12345678', inviteCode: 'another-invite-code-123456' })).status, 201);
    const accounts = JSON.parse(github.files.get('admin/accounts.json'));
    const firstId = accounts.admins[0].id;
    assert.equal((await call(env, `/api/admin/accounts/${firstId}`, 'DELETE', undefined, superCookie)).status, 200);
    assert.equal((await call(env, '/api/admin/me', 'GET', undefined, adminCookie)).status, 401);
  } finally { github.restore(); }
});

test('publication validates the right field and commits images, article and public catalog together', async () => {
  const github = await fakeGitHub();
  try {
    const env = environment();
    const login = await call(env, '/api/admin/login', 'POST', { code: superCode });
    const cookie = login.headers.get('Set-Cookie').split(';')[0];
    const save = body => call(env, '/api/admin/posts', 'PUT', body, cookie);
    const catalog = () => JSON.parse(github.files.get('figma-preview/content/posts.json'));
    const english = { title: 'Test title', body: 'Test\u000bbody', sources: 'https://example.org/data\nStudy | https://example.org/paper\n[Journal](https://example.org/journal)\nBook, 2026' };
    const article = { kind: 'article', status: 'published', images: [], localizations: { ru: { title: '  ' }, en: english } };
    for (const [input, field, reason] of [
      [{ title: ' ' }, 'title', 'required'], [{ body: ' ' }, 'body', 'required'],
      [{ summary: 'a'.repeat(1001) }, 'summary', 'length'], [{ title: 'a'.repeat(251) }, 'title', 'length'],
      [{ sources: 'https://ok.org\nBad | javascript:alert(1)' }, 'sources', 'url'],
      [{ sources: Array(31).fill('https://example.org').join('\n') }, 'sources', 'count'],
    ]) {
      const response = await save({ ...article, localizations: { en: { ...english, ...input } } });
      assert.equal(response.status, 400);
      const error = await response.json();
      assert.deepEqual([error.lang, error.field, error.reason], ['en', field, reason]);
      if (reason === 'url') assert.equal(error.line, 2);
    }
    const mixed = await save({ ...article, localizations: { en: english, ru: { title: 'Перевод' } } });
    assert.deepEqual(await mixed.json(), { error: 'invalid_content', lang: 'ru', field: 'body', reason: 'required' });
    const upload = count => {
      const form = new FormData();
      form.append('post', JSON.stringify({ ...article, images: Array(count).fill(null) }));
      for (let index = 0; index < count; index++) {
        form.append('image', new File([new Uint8Array([255, 216, 255, index, ...Array(16).fill(0)])], 'photo.jpg', { type: 'image/jpeg' }));
      }
      return form;
    };
    assert.equal((await save(upload(6))).status, 400);
    assert.equal(github.commits.length, 0);
    const saved = await save(upload(5));
    assert.equal(saved.status, 200);
    const { post } = await saved.json();
    assert.equal(github.commits.length, 1);
    assert.equal(github.commits[0].length, 7);
    assert.deepEqual(catalog(), [post]);
    assert.equal(post.localizations.ru, undefined);
    assert.equal(post.localizations.en.body, 'Test\nbody');
    assert.deepEqual(post.localizations.en.sources.map(source => source.label), ['example.org', 'Study', 'Journal', 'Book, 2026']);
    for (const [index, url] of post.images.entries()) assert.equal(github.files.get('figma-preview' + url)[3], index);
    const listing = await call(env, '/api/admin/posts?kind=article', 'GET', undefined, cookie);
    assert.deepEqual((await listing.json()).uploads, post.images);
    const story = await save({ ...article, kind: 'story', images: [post.images[1]], localizations: { ru: { title: 'История', body: 'Рассказ' } } });
    assert.equal(story.status, 200);
    assert.equal(catalog().length, 2);
    assert.equal((await save({ ...post, status: 'draft' })).status, 200);
    assert.deepEqual(catalog().map(item => item.kind), ['story']);
    assert.equal((await save({ ...post, updated_at: 1 })).status, 409);
    const storyId = (await story.json()).id;
    assert.equal((await call(env, `/api/admin/posts/${storyId}`, 'DELETE', undefined, cookie)).status, 200);
    assert.deepEqual(catalog(), []);
    assert.equal(github.files.has(`admin/posts/${storyId}.json`), false);
  } finally { github.restore(); }
});

if (process.env.QA_MODULES) test('page editor loads both languages without embedded pages and recovers from stalled requests', async () => {
  const require = createRequire(resolve(process.env.QA_MODULES, '__qa__.cjs'));
  const { chromium } = require('playwright');
  const browser = await chromium.launch({ executablePath: process.env.QA_BROWSER });
  try {
    const page = await browser.newPage({ serviceWorkers: 'block' });
    page.setDefaultTimeout(5000);
    const errors = [], external = [];
    page.on('pageerror', error => errors.push(error.message));
    const paragraphs = ['Первый абзац', 'Второй абзац', 'Третий абзац'];
    const saved = Object.fromEntries(paragraphs.map((value, index) => ['text:approach:p:' + (index + 1), value]));
    let stalled = false;
    await page.clock.install();
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) { external.push(url.hostname); return route.abort(); }
      if (url.pathname === '/api/admin/me') return route.fulfill({ json: { name: 'Editor', role: 'admin' } });
      if (url.pathname === '/api/admin/content') {
        const file = url.searchParams.get('page'), lang = url.searchParams.get('lang');
        if (file === 'stories' && lang === 'en' && stalled) return;
        return route.fulfill({ json: { items: file === 'index' && lang === 'ru' ? saved : {} } });
      }
      return route.fulfill({ path: resolve('dist', url.pathname.slice(1)) });
    });
    const press = name => page.getByRole('button', { name, exact: true }).click();
    await page.goto(origin + '/admin.html');
    await press('approach');
    const cards = page.locator('.field-card').filter({ hasText: /text:approach:p:[123]/ });
    assert.deepEqual(await cards.locator('textarea').evaluateAll(inputs => inputs.map(input => input.value)), paragraphs);
    await cards.first().getByRole('button', { name: 'EN' }).click();
    assert.match(await cards.first().locator('textarea').inputValue(), /Independent Guidance/);
    await cards.first().getByRole('button', { name: 'RU' }).click();
    assert.equal(await cards.first().locator('textarea').inputValue(), paragraphs[0]);
    const manifest = JSON.parse(await readFile('dist/blog-manifest.json', 'utf8'));
    for (const [name, englishTitle] of [['Страница блога', 'Medical guidance, examined closely'], [manifest[0].title, manifest[0].title]]) {
      await press(name);
      const heading = page.locator('.field-card').filter({ hasText: 'text:main:h1:0' });
      const title = heading.locator('textarea');
      const russianTitle = await title.inputValue();
      assert.match(russianTitle, /[А-Яа-яЁё]/);
      await heading.getByRole('button', { name: 'EN' }).click();
      assert.equal(await title.inputValue(), englishTitle);
      await heading.getByRole('button', { name: 'RU' }).click();
      assert.equal(await title.inputValue(), russianTitle);
    }
    stalled = true;
    const openStories = async () => {
      const pending = page.waitForRequest(request => request.url().includes('content?page=stories&lang=en'));
      await press('Истории на сайте');
      await pending;
    };
    await openStories();
    await press('Главная');
    await press('approach');
    await page.clock.fastForward(16000);
    assert.equal(await cards.count(), 3);
    await openStories();
    await page.clock.fastForward(16000);
    await page.getByText('Сервер не ответил за 15 секунд.').waitFor();
    stalled = false;
    await press('Повторить загрузку');
    await press('anna');
    await page.locator('.field-card textarea').first().waitFor();
    assert.equal(page.frames().length, 1);
    assert.deepEqual(external, []);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

if (process.env.QA_MODULES) test('editor → Worker → public blog, gallery and bilingual clinic page', async context => {
  const require = createRequire(resolve(process.env.QA_MODULES, '__qa__.cjs'));
  const { chromium } = require('playwright');
  const browser = await chromium.launch({ executablePath: process.env.QA_BROWSER });
  const github = await fakeGitHub();
  try {
    const env = environment();
    const login = await call(env, '/api/admin/login', 'POST', { code: superCode });
    const cookie = login.headers.get('Set-Cookie').split(';')[0];
    const photo = await readFile('figma-preview/assets/favicon-nb.png');
    const previous = `figma-preview/assets/uploads/${crypto.randomUUID()}.png`;
    github.files.set(previous, photo);
    github.files.set('figma-preview/content/overrides.json', Buffer.from(JSON.stringify({
      index: { ru: { 'text:home:h1:0': 'Проверка заголовка', 'image:home:image:0': previous.slice('figma-preview'.length) } },
    })));
    const page = await browser.newPage({ serviceWorkers: 'block' });
    page.setDefaultTimeout(6000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    let dist = false;
    await page.route('**/*', async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname.startsWith('/api/admin/')) {
        const headers = { ...request.headers(), cookie, origin };
        const result = await worker.fetch(new Request(url, { headers, method: request.method(), body: request.postDataBuffer() }), env);
        return route.fulfill({ status: result.status, headers: Object.fromEntries(result.headers), body: Buffer.from(await result.arrayBuffer()) });
      }
      const path = url.pathname.slice(1);
      const content = github.files.get(dist ? `figma-preview/${path}` : path);
      if (content) return route.fulfill({ body: content, contentType: path.endsWith('.png') ? 'image/png' : 'application/json' });
      try { await route.fulfill({ path: resolve(dist ? 'dist' : '.', path) }); }
      catch { errors.push(path); await route.fulfill({ status: 404 }); }
    });
    await page.goto(`${origin}/admin.html`);
    const press = name => page.getByRole('button', { name, exact: true }).click();
    await press('approach');
    const lastParagraph = page.locator('.field-card').filter({ hasText: 'text:approach:p:3' });
    await lastParagraph.locator('textarea').fill('Третий абзац раздела');
    await lastParagraph.getByRole('button', { name: 'Сохранить', exact: true }).click();
    await page.getByText(/Сохранено в GitHub/).waitFor();
    await press('Истории на сайте');
    await press('anna');
    await press('Главная');
    await press('approach');
    assert.equal(await lastParagraph.locator('textarea').inputValue(), 'Третий абзац раздела');
    await press('Статьи блога'); await press('Новая статья');
    await page.getByLabel('Заголовок', { exact: true }).fill('Browser example');
    const articleBody = '##1. First heading\nArticle body\n###Details\n- Item\n## Second heading\nText with ## inside';
    await page.getByLabel('Текст материала').fill(articleBody);
    await page.getByLabel('Источники').fill('https://example.org\nStudy | bad');
    await page.getByText('Выбрать из загруженных фото').click();
    await page.locator('.post-form details button').click();
    await page.locator('#post-images').setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: photo });
    assert.equal(github.commits.length, 0);
    await press('Опубликовать');
    await page.getByText(/EN · Источники, строка 2/).waitFor();
    assert.equal(github.commits.length, 0);
    assert.equal(await page.locator('#post-body').inputValue(), articleBody);
    await page.locator('#post-sources').fill('https://example.org\nStudy | https://example.org/study');
    await page.locator('.post-form').getByRole('button', { name: 'RU' }).first().click();
    await page.locator('#post-title').fill('Статья');
    await page.locator('#post-body').fill('Текст статьи');
    await press('Сохранить черновик');
    await page.getByText(/Черновик сохранён в GitHub/).waitFor();
    assert.deepEqual(JSON.parse(github.files.get('figma-preview/content/posts.json')), []);
    await press('Опубликовать');
    await page.getByText(/Материал сохранён в GitHub/).waitFor();
    assert.equal(github.commits.length, 2);
    const catalog = () => JSON.parse(github.files.get('figma-preview/content/posts.json'));
    const bilingual = catalog()[0];
    await page.locator('#post-body').fill('## Глава\nТекст статьи');
    await page.locator('#post-sources').fill('Источник | https://example.org/ru');
    await press('Опубликовать');
    await page.getByText(/Материал сохранён в GitHub/).waitFor();
    assert.deepEqual(catalog()[0].localizations.en, bilingual.localizations.en);
    for (const [lang, title, body] of [['ru', 'Только на русском', 'Отдельная публикация'], ['en', 'English only', 'Separate post']]) {
      await press('Новая статья');
      await page.locator('.post-form').getByRole('button', { name: lang.toUpperCase() }).first().click();
      assert.equal(await page.locator('#open-page').getAttribute('href'), 'blog.html?lang=' + lang);
      await page.locator('#post-title').fill(title);
      await page.locator('#post-body').fill(body);
      await press('Опубликовать');
      await page.getByText(/Материал сохранён в GitHub/).waitFor();
      assert.deepEqual(Object.keys(catalog().find(post => post.localizations[lang]?.title === title).localizations), [lang]);
    }
    for (const layout of ['root', 'figma-preview', 'dist']) {
      dist = layout === 'dist';
      const base = layout === 'figma-preview' ? '/figma-preview/' : '/';
      const expectedImage = '/' + (dist ? previous.slice('figma-preview/'.length) : previous);
      await page.goto(`${origin}${base}index.html?lang=ru`);
      await page.getByRole('heading', { name: 'Проверка заголовка' }).waitFor();
      const hero = page.locator('#home img');
      assert.equal(await hero.getAttribute('src'), expectedImage);
      await hero.evaluate(image => image.decode());
      await page.goto(`${origin}${base}blog.html?lang=en`);
      await page.getByRole('link', { name: 'Browser example' }).waitFor();
      assert.equal(await page.getByRole('link', { name: 'English only' }).count(), 1);
      assert.equal(await page.getByRole('link', { name: 'Только на русском' }).count(), 0);
      const cover = page.locator('.blog-card > img').first();
      await cover.scrollIntoViewIfNeeded();
      await cover.evaluate(image => image.decode());
      assert.equal(await cover.getAttribute('src'), expectedImage);
      await page.getByRole('link', { name: 'Browser example' }).click();
      await page.getByText('Article body', { exact: true }).waitFor();
      assert.deepEqual(await page.locator('.blog-prose h2').allTextContents(), ['1. First heading', 'Second heading']);
      assert.deepEqual(await page.locator('.blog-prose h3').allTextContents(), ['Details']);
      assert.deepEqual(await page.locator('.blog-prose li').allTextContents(), ['Item']);
      assert.deepEqual(await page.locator('.blog-prose p').allTextContents(), ['Article body', 'Text with ## inside']);
      const photos = page.locator('.published-gallery img');
      assert.equal(await photos.count(), 2);
      for (const image of await photos.all()) { await image.scrollIntoViewIfNeeded(); await image.evaluate(item => item.decode()); }
      assert.equal(await page.locator('.blog-sources a').count(), 2);
      await page.locator('.lang-switch').click();
      await page.getByText('Текст статьи', { exact: true }).waitFor();
      assert.equal(await page.locator('.blog-prose h2').textContent(), 'Глава');
      assert.equal(await page.locator('.blog-sources a').textContent(), 'Источник');
      await page.locator('.blog-article .eyebrow a').click();
      const russianPost = page.getByRole('link', { name: 'Только на русском' });
      await russianPost.waitFor();
      assert.equal(await page.getByRole('link', { name: 'English only' }).count(), 0);
      assert.equal(await page.getByRole('link', { name: 'Статья', exact: true }).count(), 1);
      await russianPost.click();
      await page.getByText('Отдельная публикация', { exact: true }).waitFor();
      assert.equal(await page.locator('html').getAttribute('lang'), 'ru');
      assert.match(await page.locator('.blog-byline').textContent(), /мин на чтение/);
      assert.equal(await page.locator('.lang-switch').getAttribute('href'), 'blog.html?lang=en');
    }
    await context.test('clinic edits persist independently in Russian and English', async () => {
      dist = true;
      const openClinics = async () => {
        await page.goto(origin + '/admin.html');
        await press('Для клиник');
        await page.getByRole('button', { name: 'b2b-top', exact: true }).waitFor();
      };
      const field = key => page.locator('.field-card').filter({ has: page.getByText(key, { exact: true }) });
      const choose = (card, name) => card.getByRole('button', { name, exact: true }).click();
      const save = async (card, lang, value) => {
        await choose(card, lang.toUpperCase());
        assert.equal(await page.locator('#open-page').getAttribute('href'), 'b2b.html?lang=' + lang);
        await card.locator('textarea').fill(value);
        const response = page.waitForResponse(result => result.url().endsWith('/api/admin/content') && result.request().method() === 'PUT');
        await choose(card, 'Сохранить');
        assert.equal((await response).status(), 200);
      };
      const title = field('text:b2b-top:h1:0');
      const titles = { ru: 'Первый заголовок.\nВторая строка.', en: 'First heading.\nSecond line.' };
      await openClinics();
      assert.match(await title.locator('textarea').inputValue(), /^Ваш международный отдел\.\nС нуля/);
      await save(title, 'ru', titles.ru);
      await choose(title, 'EN');
      assert.match(await title.locator('textarea').inputValue(), /^Your international office\.\nFrom setup/);
      await save(title, 'en', titles.en);
      await save(field('text:b2b-top:p:1'), 'ru', 'Описание для клиники');
      await press('assessment');
      await save(field('text:assessment:button:0'), 'en', 'Send assessment');
      await press('partner');
      await save(field('text:partner:h3:0'), 'ru', 'Запрос партнёра');
      await openClinics();
      for (const lang of ['ru', 'en']) {
        await choose(title, lang.toUpperCase());
        assert.equal(await title.locator('textarea').inputValue(), titles[lang]);
      }
      for (const lang of ['ru', 'en']) {
        await page.goto(origin + '/b2b.html?lang=' + lang);
        await page.evaluate(() => window.__cmsReady);
        assert.deepEqual(await page.locator('h1 .b2b-headline-line').allTextContents(), titles[lang].split('\n'));
        assert.match(await page.locator('.b2b-lead').textContent(), lang === 'ru' ? /Описание для клиники/ : /We help clinics/);
        assert.equal((await page.locator('#submit').textContent()).trim(), lang === 'ru' ? 'Отправить заявку' : 'Send assessment');
        await page.click('#partnerLink');
        assert.equal((await page.locator('#partnerDialog h3').textContent()).trim(), lang === 'ru' ? 'Запрос партнёра' : 'Discuss adding a service');
        assert.equal(await page.locator('[data-cms-key] :is(input,select,textarea)').count(), 0);
      }
    });
    assert.deepEqual(errors, []);
  } finally { github.restore(); await browser.close(); }
});
