// Stable field IDs are derived from the page, section and element type. Only authenticated
// requests can save changes; this public script reads published overrides as plain text.
const cmsRoot = new URL('.', document.currentScript.src).pathname.replace(/\/$/, '');
const cmsPath = location.pathname.replace(/^.*?\/figma-preview\//, '/').replace(/^\//, '') || 'index.html';
const cmsPage = cmsPath.replace(/\.html$/, '').replace(/[^a-z0-9/_-]/g, '-');
const requestedLanguage = new URLSearchParams(location.search).get('lang');
const cmsLang = requestedLanguage === 'ru' || requestedLanguage === 'en' ? requestedLanguage : (document.documentElement.lang === 'ru' ? 'ru' : 'en');
function applyRussianBlog(root) {
  const template = root.getElementById('blog-ru');
  if (!template) return;
  root.documentElement.lang = 'ru';
  root.title = template.dataset.title;
  root.querySelector('meta[name="description"]').content = template.dataset.description;
  root.querySelector('meta[name="keywords"]')?.remove();
  root.body.replaceChildren(template.content.cloneNode(true));
}

if (cmsLang === 'ru') applyRussianBlog(document);

function collectCmsFields(root) {
  const cmsFields = [];
  const cmsCounters = new Map();

  const editable = root.querySelectorAll('main h1, main h2, main h3, main p, main summary, main li, main .story-person, main img, main .blog-sources a, section.contact h2, section.contact p, section.contact img, .site-footer strong, .site-footer span, .site-footer p, ' +
    'body[data-page="b2b"] :is(main, #partnerDialog) :is(a[data-en], button[data-en], span.eyebrow, .b2b-tags span, .field > label, .choice span, label span[data-en]), ' +
    '#partnerDialog h3, #partnerDialog .eyebrow');
  for (const element of editable) {
    if (element.closest('.blog-related, .blog-stories')) continue;
    if (element.closest('.blog-sources') && !element.matches('.blog-sources a')) continue;
    if (element.matches('li') && element.querySelector('p,li,h1,h2,h3')) continue;
    const kind = element.tagName === 'IMG' ? 'image' : 'text';
    const section = element.closest('main section[id], main article[id], section.contact[id]');
    const group = section?.id || (element.closest('#partnerDialog') ? 'partner' : element.closest('.site-footer') ? 'footer' : 'main');
    const tag = kind === 'image' ? 'image' : element.tagName.toLowerCase();
    const counter = `${group}:${tag}`;
    const index = cmsCounters.get(counter) || 0;
    cmsCounters.set(counter, index + 1);
    const key = `${kind}:${group}:${tag}:${index}`;
    const text = element.matches('#b2b-top h1')
      ? Array.from(element.querySelectorAll('.b2b-headline-line'), line => line.textContent.trim()).join('\n')
      : element.textContent.trim();
    const label = kind === 'image' ? (element.alt || `Image ${index + 1}`) : text.slice(0, 100);
    element.dataset.cmsKey = key;
    cmsFields.push({ key, kind, section: group, label, value: kind === 'image' ? element.getAttribute('src') : text });
    if (element.matches('.blog-sources a')) {
      const urlKey = `url:${group}:a:${index}`;
      element.dataset.cmsUrlKey = urlKey;
      cmsFields.push({ key: urlKey, kind: 'url', section: group, label: `Ссылка: ${label}`, value: element.href });
    }
  }
  return cmsFields;
}

const cmsFields = document.currentScript.hasAttribute('data-editor') ? [] : collectCmsFields(document);
window.__cmsFields = cmsFields;
window.__cmsPage = cmsPage;
window.__cmsReady = (async () => {
  if (!cmsFields.length) return;
  try {
    const editing = new URLSearchParams(location.search).has('cms-editor');
    const url = editing ? `/api/admin/content?page=${encodeURIComponent(cmsPage)}&lang=${cmsLang}` : `${cmsRoot}/content/overrides.json`;
    const response = await fetch(url, { credentials: 'same-origin', cache: 'no-store' });
    if (!response.ok) return;
    const result = await response.json();
    const items = editing ? result.items : result[cmsPage]?.[cmsLang] || {};
    for (const field of cmsFields) {
      if (!Object.prototype.hasOwnProperty.call(items, field.key)) continue;
      const element = document.querySelector(field.kind === 'url' ? `[data-cms-url-key="${CSS.escape(field.key)}"]` : `[data-cms-key="${CSS.escape(field.key)}"]`);
      if (!element) continue;
      if (field.kind === 'url') {
        if (/^https:\/\/[^\s]+$/i.test(items[field.key])) element.href = items[field.key];
      } else if (field.kind === 'image') {
        if (/^\/assets\/uploads\/[0-9a-f-]{36}\.(png|jpg|webp)$/.test(items[field.key])) element.src = cmsRoot + items[field.key];
      } else if (element.matches('#b2b-top h1')) {
        const lines = items[field.key].split(/\r?\n/).map(value => value.trim()).filter(Boolean);
        element.replaceChildren(...lines.map(value => {
          const line = document.createElement('span');
          line.className = 'b2b-headline-line';
          line.textContent = value;
          return line;
        }));
      } else {
        const link = element.matches('.blog-card h2, .blog-article > .eyebrow') ? element.querySelector('a') : null;
        if (link) element.replaceChildren(link);
        (link || element).textContent = items[field.key];
      }
      field.value = items[field.key];
    }
  } catch { /* Static previews have no content API. */ }
})();
