const $ = selector => document.querySelector(selector);
const create = (tag, value, className) => { const el = document.createElement(tag); if (value != null) el.textContent = value; if (className) el.className = className; return el; };
const state = { user: null, page: 'index.html', section: null, fields: [], values: {}, posts: [], post: null, postKind: 'article', active: 'index.html', previews: {} };
const pages = [
  { file: 'index.html', title: 'Главная' },
  { file: 'stories.html', title: 'Истории на сайте' },
  { file: 'b2b.html', title: 'Для клиник' },
  { file: 'blog.html', title: 'Страница блога' },
  { file: 'impressum.html', title: 'Impressum' },
  { file: 'privacy.html', title: 'Политика конфиденциальности' },
];
fetch('blog-manifest.json').then(response => response.json()).then(items => {
  for (const item of items) if (/^blog\/[a-z0-9-]+\.html$/.test(item.file)) pages.push({ file: item.file, title: item.title });
  if (state.user) renderNav();
}).catch(() => {});
const errorMessages = {
  admin_not_configured: 'Админка ещё не подключена к Cloudflare. Проверьте Worker и его секреты.',
  invalid_code: 'Ключ не совпадает.', invalid_registration: 'Неверный ключ или код добавления.',
  too_many_attempts: 'Слишком много попыток. Попробуйте позже.', unauthorized: 'Войдите снова.',
  code_already_used: 'Этот ключ уже используется.', invalid_content: 'Заполните заголовок и текст хотя бы на одном языке.',
  invalid_images: 'Можно добавить до пяти загруженных изображений.', server_error: 'Ошибка сервера. Повторите попытку.',
};

async function api(path, options = {}) {
  const headers = options.body && !(options.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {};
  const response = await fetch(`/api/admin/${path}`, { credentials: 'same-origin', ...options, headers: { ...headers, ...options.headers } });
  let data = {};
  try { data = await response.json(); } catch {}
  if (!response.ok) throw new Error(errorMessages[data.error] || data.error || `HTTP ${response.status}`);
  return data;
}
function status(message, error = false, target = '#workspace-status') {
  const node = $(target); node.textContent = message; node.className = `status ${error ? 'error' : 'success'}`;
}
function showLogin() { $('#login-screen').hidden = false; $('#dashboard').hidden = true; $('#logout').hidden = true; }
function showDashboard() {
  $('#login-screen').hidden = true; $('#dashboard').hidden = false; $('#logout').hidden = false;
  $('#admin-name').textContent = state.user.name;
  renderNav(); selectPage('index.html');
}

$('#login-form').addEventListener('submit', async event => {
  event.preventDefault();
  try {
    await api('login', { method: 'POST', body: JSON.stringify({ code: $('#login-code').value }) });
    $('#login-code').value = '';
    state.user = await api('me'); showDashboard();
  } catch (error) { status(error.message, true, '#login-status'); }
});
$('#logout').addEventListener('click', async () => { try { await api('logout', { method: 'POST' }); } catch {} state.user = null; showLogin(); });
$('#show-register').addEventListener('click', () => $('#register-dialog').showModal());
$('#close-register').addEventListener('click', () => $('#register-dialog').close());
$('#register-form').addEventListener('submit', async event => {
  event.preventDefault();
  try {
    await api('register', { method: 'POST', body: JSON.stringify({ code: $('#new-admin-code').value, inviteCode: $('#invite-code').value }) });
    $('#new-admin-code').value = ''; $('#invite-code').value = '';
    $('#register-dialog').close(); status('Администратор создан. Теперь можно войти по новому ключу.', false, '#login-status');
  } catch (error) { status(error.message, true, '#register-status'); }
});

function navButton(label, id, action, child = false) {
  const button = create('button', label, child ? 'child' : '');
  button.type = 'button'; button.classList.toggle('active', state.active === id); button.addEventListener('click', action);
  return button;
}
function renderNav() {
  const nav = $('#editor-nav'); nav.replaceChildren();
  for (const page of pages) {
    nav.append(navButton(page.title, page.file, () => selectPage(page.file)));
    if (state.page === page.file) for (const section of [...new Set(state.fields.map(field => field.section))]) {
      nav.append(navButton(section === 'main' ? 'Общее' : section, `${page.file}:${section}`, () => { state.section = section; state.active = `${page.file}:${section}`; renderNav(); renderGeneral(); }, true));
    }
  }
  nav.append(navButton('Статьи блога', 'articles', () => selectPosts('article')));
  nav.append(navButton('Истории пациентов', 'patient-stories', () => selectPosts('story')));
  if (state.user?.role === 'super') nav.append(navButton('Администраторы', 'accounts', selectAccounts));
}
function head(title, kicker, link) {
  $('#workspace-title').textContent = title; $('#workspace-kicker').textContent = kicker;
  const open = $('#open-page'); open.hidden = !link; if (link) open.href = link;
  $('#editor-content').replaceChildren(); status('');
}

async function loadPageFields(file, lang) {
  return new Promise((resolve, reject) => {
    const frame = document.createElement('iframe');
    frame.hidden = true; frame.setAttribute('aria-hidden', 'true');
    frame.onload = async () => {
      try {
        await frame.contentWindow.__cmsReady;
        const fields = frame.contentWindow.__cmsFields;
        if (!fields) throw new Error('Поля страницы не загрузились.');
        resolve(fields.map(field => ({ ...field })));
      } catch (error) { reject(error); }
      finally { frame.remove(); }
    };
    frame.onerror = () => { frame.remove(); reject(new Error('Не удалось открыть страницу.')); };
    frame.src = `${file}?lang=${lang}&cms-editor=1`;
    document.body.append(frame);
  });
}
async function selectPage(file, section = null) {
  state.page = file; state.section = section; state.active = section ? `${file}:${section}` : file;
  renderNav(); head(pages.find(page => page.file === file)?.title || 'Статья сайта', 'РЕДАКТИРОВАНИЕ СТРАНИЦЫ', `${file}?lang=ru`);
  $('#editor-content').append(create('p', 'Загружаю поля…', 'empty'));
  try {
    const [ru, en] = await Promise.all([loadPageFields(file, 'ru'), loadPageFields(file, 'en')]);
    if (state.page !== file) return;
    state.fields = ru.length ? ru : en;
    state.values = Object.fromEntries(state.fields.map(field => [field.key, {
      ru: ru.find(item => item.key === field.key)?.value || '',
      en: en.find(item => item.key === field.key)?.value || '',
    }]));
    state.section = section || state.fields[0]?.section || 'main';
    state.active = `${file}:${state.section}`;
    renderNav(); renderGeneral();
  } catch (error) { status(error.message, true); $('#editor-content').replaceChildren(create('p', error.message, 'empty')); }
}

function languageToggle(getLang, setLang) {
  const group = create('div', null, 'language-switch');
  for (const language of ['ru', 'en']) {
    const button = create('button', language.toUpperCase()); button.type = 'button';
    button.classList.toggle('active', getLang() === language);
    button.addEventListener('click', () => { setLang(language); for (const item of group.children) item.classList.toggle('active', item === button); });
    group.append(button);
  }
  return group;
}
async function upload(file) {
  const form = new FormData(); form.append('image', file);
  return api('upload', { method: 'POST', body: form });
}
function renderGeneral() {
  const container = $('#editor-content'); container.replaceChildren();
  const fields = state.fields.filter(field => field.section === state.section);
  container.append(create('p', `Раздел «${state.section}». Выберите язык у каждого поля и сохраните изменение.`, 'section-intro'));
  const list = create('div', null, 'field-list'); container.append(list);
  for (const field of fields) {
    const card = create('div', null, 'field-card');
    card.append(create('label', field.label || (field.kind === 'image' ? 'Фотография' : 'Текст')));
    let lang = 'ru';
    const values = state.values[field.key] || { ru: '', en: '' };
    const input = field.kind === 'image' ? create('img') : field.kind === 'url' ? document.createElement('input') : document.createElement('textarea');
    if (field.kind === 'url') input.type = 'url';
    if (field.kind === 'image') { input.src = state.previews[values.ru] || values.ru || field.value; input.alt = field.label; }
    else { input.value = values.ru; input.addEventListener('input', () => { values[lang] = input.value; }); }
    card.append(languageToggle(() => lang, next => { lang = next; if (field.kind === 'image') input.src = state.previews[values[lang]] || values[lang] || field.value; else input.value = values[lang] || ''; }));
    card.append(input);
    if (field.kind === 'image') {
      const file = document.createElement('input'); file.type = 'file'; file.accept = 'image/png,image/jpeg,image/webp';
      file.addEventListener('change', async () => {
        if (!file.files[0]) return;
        try { const result = await upload(file.files[0]); values[lang] = result.url; state.previews[result.url] = result.previewUrl; input.src = result.previewUrl; status('Изображение сохранено в GitHub. Нажмите «Сохранить», чтобы привязать его к разделу.'); }
        catch (error) { status(error.message, true); }
      }); card.append(file);
    }
    card.append(create('small', field.key, 'hint'));
    const actions = create('div', null, 'field-actions');
    const reset = create('button', 'Сбросить', 'secondary'); reset.type = 'button';
    reset.addEventListener('click', async () => {
      try { await api('content', { method: 'DELETE', body: JSON.stringify({ page: state.page.replace(/\.html$/, ''), field: field.key, lang }) }); await selectPage(state.page, state.section); status('Сброс сохранён в GitHub. Сайт обновится после сборки Cloudflare.'); }
      catch (error) { status(error.message, true); }
    });
    const save = create('button', 'Сохранить', 'primary'); save.type = 'button';
    save.addEventListener('click', async () => {
      try { await api('content', { method: 'PUT', body: JSON.stringify({ page: state.page.replace(/\.html$/, ''), field: field.key, lang, value: values[lang] || '' }) }); status('Сохранено в GitHub. Изменение появится после сборки Cloudflare.'); }
      catch (error) { status(error.message, true); }
    });
    actions.append(reset, save); card.append(actions); list.append(card);
  }
  if (!fields.length) list.append(create('p', 'В этом разделе нет редактируемых полей.', 'empty'));
}

const blankPost = kind => ({ kind, status: 'draft', localizations: { ru: { title: '', summary: '', body: '', sources: [] }, en: { title: '', summary: '', body: '', sources: [] } }, images: [] });
async function selectPosts(kind) {
  state.postKind = kind; state.active = kind === 'article' ? 'articles' : 'patient-stories'; state.page = '';
  renderNav(); head(kind === 'article' ? 'Статьи блога' : 'Истории пациентов', 'ПУБЛИКАЦИИ', kind === 'article' ? 'blog.html?lang=en' : 'stories.html?lang=ru');
  try {
    state.posts = (await api(`posts?kind=${kind}`)).posts;
    renderPosts();
  } catch (error) { status(error.message, true); }
}
function renderPosts() {
  const container = $('#editor-content'); container.replaceChildren();
  const toolbar = create('div', null, 'toolbar');
  const newButton = create('button', state.postKind === 'article' ? 'Новая статья' : 'Новая история', 'primary');
  newButton.addEventListener('click', () => { state.post = blankPost(state.postKind); renderPosts(); });
  toolbar.append(newButton); container.append(toolbar);
  const list = create('div', null, 'post-list');
  for (const post of state.posts) {
    const title = post.localizations.ru?.title || post.localizations.en?.title || post.slug;
    const button = create('button', `${post.status === 'published' ? '●' : '○'} ${title}`);
    button.classList.toggle('active', state.post?.id === post.id);
    button.addEventListener('click', () => { state.post = structuredClone(post); renderPosts(); }); list.append(button);
  }
  container.append(list);
  if (!state.post) { container.append(create('p', 'Выберите материал или создайте новый. После публикации материал появится на сайте, когда Cloudflare завершит сборку. Репозиторий открыт: черновики также видны в GitHub.', 'empty')); return; }
  renderPostForm(container);
}
function localizedPostField(form, key, label, long = false) {
  const box = create('div', null, 'post-field'); box.append(create('label', label));
  let lang = 'ru';
  const editor = key === 'title' ? document.createElement('input') : document.createElement('textarea');
  editor.className = key === 'body' ? 'body-editor' : key === 'sources' ? 'sources-editor' : '';
  const locale = language => state.post.localizations[language] ||= { title: '', summary: '', body: '', sources: [] };
  const valueFor = language => key === 'sources' ? locale(language).sources.map(source => `${source.label} | ${source.url}`).join('\n') : locale(language)[key] || '';
  editor.value = valueFor(lang);
  editor.addEventListener('input', () => { if (key === 'sources') locale(lang).sources = editor.value.split('\n').map(line => line.trim()).filter(Boolean).map(line => { const [label, ...url] = line.split('|'); return { label: label.trim(), url: url.join('|').trim() }; }); else locale(lang)[key] = editor.value; });
  box.append(languageToggle(() => lang, next => { lang = next; editor.value = valueFor(lang); }));
  box.append(editor);
  if (key === 'sources') box.append(create('small', 'Один источник на строку: название | https://адрес', 'hint'));
  if (key === 'body') box.append(create('small', 'Абзацы разделяйте пустой строкой. Заголовки начинайте с ##, списки — с -.', 'hint'));
  form.append(box);
}
function renderPostForm(container) {
  const form = create('div', null, 'panel post-form');
  form.append(create('h2', state.post.id ? 'Редактирование публикации' : 'Новая публикация'));
  localizedPostField(form, 'title', 'Заголовок');
  localizedPostField(form, 'summary', 'Краткое описание');
  localizedPostField(form, 'body', 'Текст материала', true);
  localizedPostField(form, 'sources', 'Источники');
  const images = create('div', null, 'post-field'); images.append(create('label', 'Фотографии — до 5'));
  const preview = create('div', null, 'image-list');
  const refreshImages = () => {
    preview.replaceChildren();
    for (const url of state.post.images) {
      const item = create('div', null, 'image-item'), img = document.createElement('img');
      img.src = state.previews[url] || url; img.alt = 'Фото публикации'; item.append(img);
      const remove = create('button', 'Удалить фото', 'secondary'); remove.addEventListener('click', () => { state.post.images = state.post.images.filter(value => value !== url); refreshImages(); }); item.append(remove); preview.append(item);
    }
  };
  refreshImages(); images.append(preview);
  const uploadInput = document.createElement('input'); uploadInput.type = 'file'; uploadInput.accept = 'image/png,image/jpeg,image/webp'; uploadInput.multiple = true;
  uploadInput.addEventListener('change', async () => {
    if (state.post.images.length + uploadInput.files.length > 5) { status('Можно добавить не более пяти изображений.', true); uploadInput.value = ''; return; }
    for (const file of uploadInput.files) {
      try { const result = await upload(file); state.previews[result.url] = result.previewUrl; state.post.images.push(result.url); refreshImages(); status('Изображение сохранено в GitHub. Сохраните публикацию.'); }
      catch (error) { status(error.message, true); break; }
    }
    uploadInput.value = '';
  }); images.append(uploadInput); form.append(images);
  const actions = create('div', null, 'toolbar');
  for (const [label, mode] of [['Сохранить черновик', 'draft'], ['Опубликовать', 'published']]) {
    const button = create('button', label, mode === 'published' ? 'primary' : 'secondary');
    button.addEventListener('click', async () => {
      try {
        const localizations = Object.fromEntries(Object.entries(state.post.localizations).filter(([, locale]) => locale.title.trim() && locale.body.trim()));
        const result = await api('posts', { method: 'PUT', body: JSON.stringify({ id: state.post.id, kind: state.postKind, status: mode, localizations, images: state.post.images }) });
        status(mode === 'published' ? 'Опубликовано в GitHub. Материал появится после сборки Cloudflare.' : 'Черновик сохранён в GitHub.');
        state.posts = (await api(`posts?kind=${state.postKind}`)).posts;
        state.post = structuredClone(state.posts.find(post => post.id === result.id));
        renderPosts();
      } catch (error) { status(error.message, true); }
    }); actions.append(button);
  }
  if (state.post.id) {
    const remove = create('button', 'Удалить публикацию', 'danger');
    remove.addEventListener('click', async () => {
      if (!confirm('Удалить эту публикацию?')) return;
      try { await api(`posts/${state.post.id}`, { method: 'DELETE' }); state.post = null; state.posts = (await api(`posts?kind=${state.postKind}`)).posts; renderPosts(); status('Публикация удалена.'); }
      catch (error) { status(error.message, true); }
    }); actions.append(remove);
  }
  form.append(actions); container.append(form);
}

async function selectAccounts() {
  if (state.user?.role !== 'super') return;
  state.active = 'accounts'; state.page = ''; renderNav(); head('Администраторы', 'СУПЕР-АДМИН', null);
  try { const accounts = (await api('accounts')).accounts; renderAccounts(accounts); }
  catch (error) { status(error.message, true); }
}
function renderAccounts(accounts) {
  const container = $('#editor-content'); container.replaceChildren();
  const panel = create('section', null, 'panel'); panel.append(create('h2', 'Аккаунты'));
  for (const account of accounts) {
    const row = create('div', null, 'account-row'); row.append(create('strong', account.name), create('small', new Date(account.created_at).toLocaleDateString('ru-RU')));
    const rename = create('button', 'Имя', 'secondary'); rename.addEventListener('click', async () => {
      const name = prompt('Новое имя администратора', account.name); if (!name) return;
      try { await api(`accounts/${account.id}`, { method: 'PATCH', body: JSON.stringify({ name }) }); selectAccounts(); } catch (error) { status(error.message, true); }
    });
    const reset = create('button', 'Новый ключ', 'secondary'); reset.addEventListener('click', () => {
      if (row.querySelector('input')) return;
      const input = document.createElement('input'); input.type = 'password'; input.minLength = 16; input.placeholder = 'Новый ключ доступа'; input.autocomplete = 'new-password';
      const saveKey = create('button', 'Сохранить ключ', 'primary'); saveKey.addEventListener('click', async () => {
        try { await api(`accounts/${account.id}`, { method: 'PATCH', body: JSON.stringify({ code: input.value }) }); input.value = ''; row.removeChild(input); row.removeChild(saveKey); status('Ключ изменён. Старые сессии завершены.'); }
        catch (error) { status(error.message, true); }
      }); row.append(input, saveKey); input.focus();
    });
    const remove = create('button', 'Удалить', 'danger'); remove.addEventListener('click', async () => {
      if (!confirm(`Удалить ${account.name}?`)) return;
      try { await api(`accounts/${account.id}`, { method: 'DELETE' }); selectAccounts(); } catch (error) { status(error.message, true); }
    }); row.append(rename, reset, remove); panel.append(row);
  }
  const add = create('div', null, 'field-card'); add.append(create('label', 'Создать администратора'));
  const key = document.createElement('input'); key.type = 'password'; key.minLength = 16; key.placeholder = 'Новый ключ доступа'; add.append(key);
  const button = create('button', 'Добавить', 'primary'); button.addEventListener('click', async () => {
    try { await api('accounts', { method: 'POST', body: JSON.stringify({ code: key.value }) }); key.value = ''; selectAccounts(); }
    catch (error) { status(error.message, true); }
  }); add.append(button); panel.append(add); container.append(panel);
  const invite = create('section', null, 'panel'); invite.append(create('h2', 'Код добавления администраторов'));
  invite.append(create('p', 'Новый код заменит прежний. Используйте длинный уникальный ключ.'));
  const input = document.createElement('input'); input.type = 'password'; input.minLength = 16; input.placeholder = 'Новый код добавления'; invite.append(input);
  const save = create('button', 'Изменить код', 'primary'); save.addEventListener('click', async () => {
    try { await api('invite', { method: 'PUT', body: JSON.stringify({ code: input.value }) }); input.value = ''; status('Код добавления изменён. Прежний больше не действует.'); }
    catch (error) { status(error.message, true); }
  }); invite.append(save); container.append(invite);
}

api('me').then(user => { state.user = user; showDashboard(); }).catch(() => showLogin());
