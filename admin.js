const $ = selector => document.querySelector(selector);
const create = (tag, value, className) => { const el = document.createElement(tag); if (value != null) el.textContent = value; if (className) el.className = className; return el; };
const state = { user: null, page: 'index.html', section: null, fields: [], values: {}, posts: [], post: null, postKind: 'article', active: 'index.html', uploads: [], postLang: 'en' };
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
  code_already_used: 'Этот ключ уже используется.', invalid_content: 'Проверьте поля публикации.',
  invalid_images: 'Проверьте фотографии: не более пяти, без повторов.', invalid_image: 'Не удалось прочитать фото. Выберите другой файл.',
  file_too_large: 'Размер каждого фото — не более 5 МБ.', invalid_image_type: 'Выберите фото в формате PNG, JPEG или WebP.',
  too_large: 'Материал слишком большой. Сократите текст или количество источников.',
  git_conflict: 'В GitHub появились изменения. Скопируйте текст и заново откройте материал перед сохранением.',
  catalog_unavailable: 'Список публикаций недоступен. Материал не сохранён.',
  github_unavailable: 'Не удалось связаться с GitHub. Повторите попытку.', server_error: 'Ошибка сервера. Повторите попытку.',
};

async function api(path, options = {}) {
  const headers = options.body && !(options.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {};
  const response = await fetch(`/api/admin/${path}`, { credentials: 'same-origin', ...options, headers: { ...headers, ...options.headers } });
  let data = {};
  try { data = await response.json(); } catch {}
  if (!response.ok) throw Object.assign(new Error(errorMessages[data.error] || data.error || `HTTP ${response.status}`), { details: data });
  return data;
}
function status(message, error = false, target = '#workspace-status') {
  const node = $(target); node.textContent = message; node.className = `status ${error ? 'error' : 'success'}`;
}
function showLogin() {
  cancelPageLoad();
  $('#login-screen').hidden = false; $('#dashboard').hidden = true; $('#logout').hidden = true;
}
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
let pageLoad = null;
function cancelPageLoad() {
  pageLoad?.abort();
  pageLoad = null;
}
function head(title, kicker, link) {
  cancelPageLoad();
  clearPostPreviews();
  $('#workspace-title').textContent = title; $('#workspace-kicker').textContent = kicker;
  const open = $('#open-page'); open.hidden = !link; if (link) open.href = link;
  $('#editor-content').replaceChildren(); status('');
}

async function loadPageFields(file, signal) {
  const page = encodeURIComponent(file.replace(/\.html$/, ''));
  const readPage = async () => {
    const response = await fetch(file, { cache: 'no-store', signal });
    if (!response.ok) throw new Error('Не удалось открыть страницу.');
    return response.text();
  };
  const readValues = async lang => {
    const data = await api(`content?page=${page}&lang=${lang}`, { signal, cache: 'no-store' });
    if (!data?.items || typeof data.items !== 'object' || Array.isArray(data.items)) {
      throw new Error('Не удалось прочитать сохранённые изменения.');
    }
    return data.items;
  };
  const [html, ru, en] = await Promise.all([readPage(), readValues('ru'), readValues('en')]);
  const source = document.implementation.createHTMLDocument('');
  source.documentElement.innerHTML = html;
  if (!source.querySelector('main') || !source.querySelector('script[src*="cms.js"]')) {
    throw new Error('Не удалось распознать страницу.');
  }
  const russian = source.getElementById('blog-ru') ? source.cloneNode(true) : source;
  if (russian !== source) applyRussianBlog(russian);
  const fields = collectCmsFields(russian);
  if (!fields.length) throw new Error('На странице не найдены поля для редактирования.');
  if (source.querySelector('script[src*="i18n.js"]')) applyEnglish(source);
  const english = new Map(collectCmsFields(source).map(field => [field.key, field.value]));
  const values = Object.fromEntries(fields.map(field => [field.key, {
    ru: ru[field.key] ?? field.value,
    en: en[field.key] ?? english.get(field.key) ?? '',
  }]));
  return { fields, values };
}
async function selectPage(file, section = null) {
  state.page = file; state.section = section; state.active = section ? `${file}:${section}` : file;
  state.fields = []; state.values = {};
  renderNav(); head(pages.find(page => page.file === file)?.title || 'Статья сайта', 'РЕДАКТИРОВАНИЕ СТРАНИЦЫ', `${file}?lang=ru`);
  const request = new AbortController();
  pageLoad = request;
  const timeout = setTimeout(() => request.abort(), 15000);
  $('#editor-content').append(create('p', 'Загружаю поля…', 'empty'));
  try {
    const { fields, values } = await loadPageFields(file, request.signal);
    if (pageLoad !== request) return;
    state.fields = fields; state.values = values;
    state.section = section || state.fields[0]?.section || 'main';
    state.active = `${file}:${state.section}`;
    renderNav(); renderGeneral();
    return true;
  } catch (error) {
    if (pageLoad !== request) return;
    if (error.details?.error === 'unauthorized') {
      state.user = null; showLogin();
      status('Сессия истекла. Войдите снова.', true, '#login-status');
      return;
    }
    const message = request.signal.aborted ? 'Сервер не ответил за 15 секунд.' :
      error instanceof TypeError ? 'Не удалось загрузить поля. Проверьте соединение.' : error.message;
    const retry = create('button', 'Повторить загрузку', 'secondary');
    retry.addEventListener('click', () => selectPage(file, section));
    status(message, true);
    $('#editor-content').replaceChildren(retry);
  } finally {
    clearTimeout(timeout);
    request.abort();
    if (pageLoad === request) pageLoad = null;
  }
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
function previewUrl(url) {
  return url?.startsWith('/assets/uploads/') ? `/api/admin/preview?file=${encodeURIComponent('figma-preview' + url)}` : url;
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
    if (field.kind === 'image') { input.src = previewUrl(values.ru || field.value); input.alt = field.label; }
    else { input.value = values.ru; input.addEventListener('input', () => { values[lang] = input.value; }); }
    card.append(languageToggle(() => lang, next => {
      lang = next;
      if (state.page === 'b2b.html') $('#open-page').href = state.page + '?lang=' + lang;
      if (field.kind === 'image') input.src = previewUrl(values[lang] || field.value);
      else input.value = values[lang] || '';
    }));
    card.append(input);
    if (field.kind === 'image') {
      const file = document.createElement('input'); file.type = 'file'; file.accept = 'image/png,image/jpeg,image/webp';
      file.addEventListener('change', async () => {
        if (!file.files[0]) return;
        try { const result = await upload(file.files[0]); values[lang] = result.url; input.src = result.previewUrl; status('Изображение сохранено в GitHub. Нажмите «Сохранить», чтобы привязать его к разделу.'); }
        catch (error) { status(error.message, true); }
      }); card.append(file);
    }
    card.append(create('small', field.key, 'hint'));
    const actions = create('div', null, 'field-actions');
    const reset = create('button', 'Сбросить', 'secondary'); reset.type = 'button';
    reset.addEventListener('click', async () => {
      try {
        await api('content', { method: 'DELETE', body: JSON.stringify({ page: state.page.replace(/\.html$/, ''), field: field.key, lang }) });
        if (card.isConnected && await selectPage(state.page, state.section)) {
          status('Сброс сохранён в GitHub. Сайт обновится после сборки Cloudflare.');
        }
      } catch (error) { if (card.isConnected) status(error.message, true); }
    });
    const save = create('button', 'Сохранить', 'primary'); save.type = 'button';
    save.addEventListener('click', async () => {
      try {
        await api('content', { method: 'PUT', body: JSON.stringify({ page: state.page.replace(/\.html$/, ''), field: field.key, lang, value: values[lang] || '' }) });
        if (card.isConnected) status('Сохранено в GitHub. Изменение появится после сборки Cloudflare.');
      } catch (error) { if (card.isConnected) status(error.message, true); }
    });
    actions.append(reset, save); card.append(actions); list.append(card);
  }
  if (!fields.length) list.append(create('p', 'В этом разделе нет редактируемых полей.', 'empty'));
}

const postPreviews = new Map();
function clearPostPreviews() {
  for (const url of postPreviews.values()) URL.revokeObjectURL(url);
  postPreviews.clear();
}
function editPost(post) {
  state.post = structuredClone(post);
  const preferred = post.kind === 'article' ? 'en' : 'ru';
  state.postLang = post.localizations[preferred] ? preferred : Object.keys(post.localizations)[0] || preferred;
  status(''); renderPosts();
}
async function selectPosts(kind) {
  if (state.postKind !== kind) state.post = null;
  state.postKind = kind; state.active = kind === 'article' ? 'articles' : 'patient-stories'; state.page = '';
  renderNav(); head(kind === 'article' ? 'Статьи блога' : 'Истории пациентов', 'ПУБЛИКАЦИИ', kind === 'article' ? 'blog.html?lang=en' : 'stories.html?lang=ru');
  try {
    const result = await api(`posts?kind=${kind}`);
    if (state.active !== (kind === 'article' ? 'articles' : 'patient-stories')) return;
    state.posts = result.posts; state.uploads = result.uploads || [];
    renderPosts();
  } catch (error) { status(error.message, true); }
}
function renderPosts() {
  clearPostPreviews();
  const container = $('#editor-content'); container.replaceChildren();
  const toolbar = create('div', null, 'toolbar');
  const newButton = create('button', state.postKind === 'article' ? 'Новая статья' : 'Новая история', 'primary');
  newButton.addEventListener('click', () => editPost({ kind: state.postKind, status: 'draft', localizations: {}, images: [] }));
  toolbar.append(newButton); container.append(toolbar);
  const list = create('div', null, 'post-list');
  for (const post of state.posts) {
    const title = post.localizations.ru?.title || post.localizations.en?.title || post.slug;
    const button = create('button', `${post.status === 'published' ? '●' : '○'} ${title}`);
    button.classList.toggle('active', state.post?.id === post.id);
    button.addEventListener('click', () => editPost(post)); list.append(button);
  }
  container.append(list);
  if (!state.post) { container.append(create('p', 'Выберите материал или создайте новый. После публикации материал появится на сайте, когда Cloudflare завершит сборку. Репозиторий открыт: черновики также видны в GitHub.', 'empty')); return; }
  renderPostForm(container);
}
const postLabels = { title: 'Заголовок', summary: 'Краткое описание', body: 'Текст материала', sources: 'Источники' };
function postError({ lang, field, reason, line }) {
  const prefix = `${lang ? lang.toUpperCase() + ' · ' : ''}${postLabels[field]}${line ? `, строка ${line}` : ''}`;
  const messages = {
    empty: 'Введите заголовок и текст на одном языке.', required: 'заполните это поле или очистите незавершённый перевод.',
    length: `не более ${{ title: 250, summary: 1000, body: 200000 }[field]} символов.`,
    url: 'укажите полную ссылку https:// или оставьте только название источника.',
    label: 'укажите название до 1 000 символов.', count: 'можно указать до 30 источников.',
    invalid: 'проверьте текст на недопустимые символы.',
  };
  return reason === 'empty' ? messages.empty : `${prefix}: ${messages[reason] || messages.invalid}`;
}

function renderPostImages(form, post, feedback) {
  const images = create('div', null, 'post-field');
  const preview = create('div', null, 'image-list');
  const uploadInput = document.createElement('input');
  uploadInput.type = 'file'; uploadInput.accept = 'image/png,image/jpeg,image/webp'; uploadInput.multiple = true;
  uploadInput.id = 'post-images';
  const label = create('label', 'Фотографии — до 5'); label.htmlFor = uploadInput.id;
  images.append(label, preview, uploadInput, create('small', 'PNG, JPEG или WebP, до 5 МБ каждое. Первое фото станет обложкой. Фотографии сохранятся вместе с материалом.', 'hint'));
  const library = create('details');
  const options = create('div', null, 'image-list');
  library.append(create('summary', 'Выбрать из загруженных фото'), options);
  if (state.uploads.length) images.append(library);
  const refreshImages = () => {
    preview.replaceChildren();
    for (const [index, image] of post.images.entries()) {
      const item = create('div', null, 'image-item'), img = document.createElement('img');
      if (image instanceof File && !postPreviews.has(image)) postPreviews.set(image, URL.createObjectURL(image));
      img.src = postPreviews.get(image) || previewUrl(image); img.alt = index ? `Фото ${index + 1}` : 'Обложка'; item.append(img);
      const remove = create('button', 'Удалить фото', 'secondary');
      remove.addEventListener('click', () => {
        if (postPreviews.has(image)) { URL.revokeObjectURL(postPreviews.get(image)); postPreviews.delete(image); }
        post.images.splice(index, 1); refreshImages(); feedback('');
      });
      item.append(remove); preview.append(item);
    }
    uploadInput.disabled = post.images.length >= 5;
    for (const button of options.children) button.disabled = uploadInput.disabled || post.images.includes(button.value);
  };
  library.addEventListener('toggle', () => {
    if (!library.open || options.childElementCount) return;
    for (const url of state.uploads) {
      const item = create('div', null, 'image-item');
      const image = create('img'); image.loading = 'lazy'; image.alt = 'Загруженное фото'; image.src = previewUrl(url);
      const button = create('button', null, 'secondary'); button.value = url;
      button.addEventListener('click', () => { post.images.push(url); refreshImages(); library.open = false; feedback(''); });
      item.append(image, create('span', 'Добавить')); button.append(item); options.append(button);
    }
    refreshImages();
  });
  uploadInput.addEventListener('change', () => {
    const files = Array.from(uploadInput.files); uploadInput.value = '';
    if (post.images.length + files.length > 5) return feedback(errorMessages.invalid_images, true);
    if (files.some(file => file.size > 5_000_000)) return feedback(errorMessages.file_too_large, true);
    if (files.some(file => !file.size || !['image/png', 'image/jpeg', 'image/webp'].includes(file.type))) return feedback(errorMessages.invalid_image_type, true);
    post.images.push(...files); refreshImages(); feedback('');
  });
  refreshImages(); form.append(images);
}

function renderPostForm(container) {
  const post = state.post;
  const form = create('div', null, 'panel post-form');
  form.append(create('h2', post.id ? 'Редактирование публикации' : 'Новая публикация'));
  form.append(create('small', 'Язык переключается для всех полей. Достаточно заголовка и текста на одном языке.'));
  if (post.kind === 'article') form.append(create('small', 'Статья появится только в тех версиях блога, для которых заполнены заголовок и текст.'));
  const note = create('p', '', 'status'); note.setAttribute('role', 'status');
  const feedback = (message, error = false) => {
    note.textContent = message; note.className = `status ${error ? 'error' : 'success'}`;
    if (error) note.scrollIntoView({ block: 'nearest' });
  };
  const fields = {};
  const locale = () => post.localizations[state.postLang] ||= { title: '', summary: '', body: '', sources: [] };
  const switchLang = next => {
    state.postLang = next;
    if (post.kind === 'article') $('#open-page').href = 'blog.html?lang=' + next;
    for (const [key, editor] of Object.entries(fields)) {
      const value = locale()[key];
      editor.value = Array.isArray(value) ? value.map(source => source.url ? `${source.label} | ${source.url}` : source.label).join('\n') : value || '';
      editor.lang = next; editor.removeAttribute('aria-invalid');
      for (const button of editor.parentNode.querySelectorAll('.language-switch button')) {
        button.classList.toggle('active', button.textContent === next.toUpperCase());
      }
    }
    feedback('');
  };
  for (const [key, name] of Object.entries(postLabels)) {
    const box = create('div', null, 'post-field');
    const editor = create(key === 'title' ? 'input' : 'textarea'); fields[key] = editor;
    editor.id = `post-${key}`;
    const label = create('label', name); label.htmlFor = editor.id;
    if (key === 'body' || key === 'sources') editor.className = `${key}-editor`;
    editor.addEventListener('input', () => {
      locale()[key] = editor.value;
      editor.removeAttribute('aria-invalid'); feedback('');
    });
    box.append(label, languageToggle(() => state.postLang, switchLang), editor);
    if (key === 'sources') box.append(create('small', 'По одному источнику на строку: ссылка https://…, название | https://… или текст без ссылки. До 30 источников.', 'hint'));
    if (key === 'body') box.append(create('small', 'Абзацы разделяйте пустой строкой. Заголовки начинайте с ##, списки — с -.', 'hint'));
    form.append(box);
  }
  switchLang(state.postLang);
  renderPostImages(form, post, feedback);
  const actions = create('div', null, 'toolbar');
  const draftLabel = post.status === 'published' ? 'Снять с публикации' : 'Сохранить черновик';
  for (const [label, mode] of [[draftLabel, 'draft'], ['Опубликовать', 'published']]) {
    const button = create('button', label, mode === 'published' ? 'primary' : 'secondary');
    button.addEventListener('click', async () => {
      if (form.inert) return;
      const data = { id: post.id, updated_at: post.updated_at, kind: post.kind, status: mode, localizations: post.localizations, images: post.images.map(image => image instanceof File ? null : image) };
      const files = post.images.filter(image => image instanceof File);
      let body = JSON.stringify(data);
      if (files.length) {
        const payload = new FormData(); payload.append('post', body);
        for (const file of files) payload.append('image', file);
        body = payload;
      }
      form.inert = true; status(''); feedback('Сохраняю материал и фотографии…');
      try {
        const { post: saved } = await api('posts', { method: 'PUT', body });
        if (!form.isConnected) return;
        state.posts = [saved, ...state.posts.filter(item => item.id !== saved.id)];
        state.uploads = [...new Set([...saved.images, ...state.uploads])];
        state.post = structuredClone(saved); renderPosts();
        status(mode === 'published' ? 'Материал сохранён в GitHub. На сайте он появится после завершения сборки Cloudflare.' : 'Черновик сохранён в GitHub. Его нет в списке на сайте.');
        $('#workspace-status').scrollIntoView({ block: 'nearest' });
      } catch (error) {
        if (!form.isConnected) return;
        form.inert = false;
        const details = error.details;
        if (details?.error === 'invalid_content' && fields[details.field]) {
          switchLang(details.lang || state.postLang);
          const field = fields[details.field]; field.setAttribute('aria-invalid', 'true');
          field.after(note); feedback(postError(details), true); field.focus();
        } else { actions.before(note); feedback(error.message, true); }
      }
    }); actions.append(button);
  }
  if (post.id) {
    const remove = create('button', 'Удалить публикацию', 'danger');
    remove.addEventListener('click', async () => {
      if (!confirm('Удалить эту публикацию?')) return;
      form.inert = true;
      try {
        await api(`posts/${post.id}`, { method: 'DELETE' });
        if (!form.isConnected) return;
        state.post = null; state.posts = state.posts.filter(item => item.id !== post.id); renderPosts(); status('Публикация удалена.');
      } catch (error) { form.inert = false; feedback(error.message, true); }
    }); actions.append(remove);
  }
  form.append(note, actions); container.append(form);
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
