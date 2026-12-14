const publishedLang = new URLSearchParams(location.search).get('lang') === 'ru' ? 'ru' : 'en';
const publishedFormat = timestamp => new Intl.DateTimeFormat(publishedLang === 'ru' ? 'ru-RU' : 'en-US', { year: 'numeric', month: 'long', day: 'numeric' }).format(new Date(timestamp));
const publishedText = (tag, value, className) => {
  const element = document.createElement(tag);
  element.textContent = value;
  if (className) element.className = className;
  return element;
};
const publishedUrl = post => `${post.kind === 'article' ? 'article' : 'story'}.html?slug=${encodeURIComponent(post.slug)}&lang=${publishedLang}`;

function renderBody(container, body) {
  for (const block of body.split(/\n\s*\n/).map(item => item.trim()).filter(Boolean)) {
    if (block.startsWith('## ')) container.append(publishedText('h2', block.slice(3)));
    else if (block.startsWith('### ')) container.append(publishedText('h3', block.slice(4)));
    else if (block.startsWith('- ')) {
      const list = document.createElement('ul');
      for (const line of block.split('\n')) list.append(publishedText('li', line.replace(/^-\s*/, '')));
      container.append(list);
    } else container.append(publishedText('p', block));
  }
}

const postsRequest = fetch('/content/posts.json', { cache: 'no-store' }).then(response => response.ok ? response.json() : []).catch(() => []);
async function getPosts(kind, slug) {
  const all = await postsRequest;
  const posts = all.filter(item => item.kind === kind && item.status === 'published' && (!slug || item.slug === slug)).map(item => {
    const locale = item.localizations[publishedLang] || item.localizations.en || item.localizations.ru;
    return locale ? { ...item, ...locale, publishedAt: item.published_at } : null;
  }).filter(Boolean);
  return slug ? { post: posts[0] || null } : { posts };
}

async function listArticles() {
  const list = document.querySelector('.blog-list');
  if (!list) return;
  const result = await getPosts('article');
  for (const post of result?.posts || []) {
    if (document.querySelector(`.blog-list a[href*="${CSS.escape(post.slug)}"]`)) continue;
    const card = document.createElement('article');
    card.className = 'blog-card';
    const minutes = Math.max(1, Math.ceil(post.body.trim().split(/\s+/).length / 200));
    card.append(publishedText('p', `${publishedFormat(post.publishedAt)} · ${minutes} min read`, 'eyebrow'));
    if (post.images[0]) { const img = document.createElement('img'); img.src = post.images[0]; img.alt = post.title; img.loading = 'lazy'; card.append(img); }
    const heading = document.createElement('h2'), link = document.createElement('a');
    link.href = publishedUrl(post); link.textContent = post.title; heading.append(link); card.append(heading);
    card.append(publishedText('p', post.summary));
    const read = document.createElement('a'); read.className = 'blog-read'; read.href = link.href; read.textContent = publishedLang === 'ru' ? 'Читать →' : 'Read article →'; card.append(read);
    list.prepend(card);
  }
}

async function listStories() {
  const result = await getPosts('story');
  for (const post of result?.posts || []) {
    const article = document.createElement('article');
    article.className = 'story-detail story-with-image published-story';
    const copy = document.createElement('div');
    copy.append(publishedText('p', publishedLang === 'ru' ? 'История пациента' : 'Patient story', 'eyebrow'));
    copy.append(publishedText('h2', post.title), publishedText('p', post.summary));
    const link = document.createElement('a'); link.href = publishedUrl(post); link.textContent = publishedLang === 'ru' ? 'Читать историю →' : 'Read the story →'; copy.append(link);
    article.append(copy);
    if (post.images[0]) { const image = document.createElement('img'); image.src = post.images[0]; image.alt = post.title; image.loading = 'lazy'; article.append(image); }
    const slot = document.querySelector('.stories-page .future-articles');
    if (slot) slot.before(article);
    const homeGrid = document.querySelector('.story-grid');
    if (homeGrid) {
      const card = document.createElement('article');
      card.append(publishedText('p', publishedLang === 'ru' ? 'История пациента' : 'Patient story', 'story-person'));
      card.append(publishedText('h3', post.title), publishedText('p', post.summary));
      const homeLink = document.createElement('a'); homeLink.href = publishedUrl(post); homeLink.textContent = publishedLang === 'ru' ? 'Читать историю' : 'Read the story'; card.append(homeLink);
      homeGrid.append(card);
    }
  }
}

async function detail() {
  const target = document.getElementById('published-main');
  if (!target) return;
  const kind = document.body.dataset.kind;
  const slug = new URLSearchParams(location.search).get('slug');
  if (!slug) { target.append(publishedText('p', 'Article not found.')); return; }
  const result = await getPosts(kind, slug);
  const post = result?.post;
  if (!post) { target.append(publishedText('p', publishedLang === 'ru' ? 'Материал не найден.' : 'Article not found.')); return; }
  document.title = `${post.title} — Natallia Genova`;
  const article = document.createElement('article'); article.className = 'blog-article shell';
  article.append(publishedText('p', kind === 'article' ? 'BLOG' : 'PATIENT STORY', 'eyebrow'));
  article.append(publishedText('h1', post.title));
  article.append(publishedText('p', post.summary, 'blog-deck'));
  const byline = publishedText('p', `By Natallia Genova, MHBA · ${publishedFormat(post.publishedAt)} · ${Math.max(1, Math.ceil(post.body.trim().split(/\s+/).length / 200))} min read`, 'blog-byline');
  article.append(byline);
  const prose = document.createElement('div'); prose.className = 'blog-prose'; renderBody(prose, post.body); article.append(prose);
  if (post.images.length) {
    const gallery = document.createElement('div'); gallery.className = 'published-gallery';
    for (const [index, src] of post.images.entries()) { const image = document.createElement('img'); image.src = src; image.alt = `${post.title}, image ${index + 1}`; image.loading = 'lazy'; gallery.append(image); }
    article.append(gallery);
  }
  if (post.sources.length) {
    const section = document.createElement('section'); section.className = 'blog-sources';
    section.append(publishedText('h2', publishedLang === 'ru' ? 'Источники' : 'Sources'));
    const list = document.createElement('ol');
    for (const source of post.sources) { const item = document.createElement('li'), link = document.createElement('a'); link.href = source.url; link.textContent = source.label; link.target = '_blank'; link.rel = 'noopener noreferrer'; item.append(link); list.append(item); }
    section.append(list); article.append(section);
  }
  target.replaceChildren(article);
}

if (document.getElementById('published-main')) detail().catch(() => {});
else {
  if (document.querySelector('.blog-list')) listArticles().catch(() => {});
  if (document.querySelector('.stories-page .future-articles, .story-grid')) listStories().catch(() => {});
}
