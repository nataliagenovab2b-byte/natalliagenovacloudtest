const publishedLang = cmsLang;
const isRussianPost = publishedLang === 'ru';
const readingTime = body => Math.max(1, Math.ceil(body.trim().split(/\s+/).length / 200)) + (isRussianPost ? ' мин на чтение' : ' min read');
const publishedFormat = timestamp => new Intl.DateTimeFormat(publishedLang === 'ru' ? 'ru-RU' : 'en-US', { year: 'numeric', month: 'long', day: 'numeric' }).format(new Date(timestamp));
const publishedText = (tag, value, className) => {
  const element = document.createElement(tag);
  element.textContent = value;
  if (className) element.className = className;
  return element;
};
const publishedUrl = post => `${post.kind === 'article' ? 'article' : 'story'}.html?slug=${encodeURIComponent(post.slug)}&lang=${publishedLang}`;

function renderBody(container, body) {
  let block = null;
  for (const rawLine of body.split(/\r\n?|\n/)) {
    const line = rawLine.trim();
    if (!line) { block = null; continue; }
    const heading = /^(#{2,3})(?!#)\s*(.+)$/.exec(line);
    if (heading) {
      container.append(publishedText('h' + heading[1].length, heading[2]));
      block = null;
      continue;
    }
    const tag = line.startsWith('- ') ? 'ul' : 'p';
    if (block?.localName !== tag) {
      block = document.createElement(tag);
      container.append(block);
    }
    if (tag === 'ul') block.append(publishedText('li', line.slice(2)));
    else block.append(block.hasChildNodes() ? '\n' + line : line);
  }
}

async function getPosts(kind, slug) {
  const response = await fetch(`${cmsRoot}/content/posts.json`, { cache: 'no-store' });
  if (!response.ok) throw new Error('Catalog unavailable');
  const all = await response.json();
  const posts = all.filter(item => item.kind === kind && item.status === 'published' && (!slug || item.slug === slug)).map(item => {
    const locale = item.localizations[publishedLang] || (kind === 'story' && (item.localizations.en || item.localizations.ru));
    const images = item.images.map(path => cmsRoot + path);
    return locale ? { ...item, ...locale, images, publishedAt: item.published_at } : null;
  }).filter(Boolean);
  return slug ? { post: posts[0] || null } : { posts };
}

async function listArticles() {
  const list = document.querySelector('.blog-list');
  if (!list) return;
  const result = await getPosts('article');
  for (const post of result.posts.reverse()) {
    if (document.querySelector(`.blog-list a[href*="${CSS.escape(post.slug)}"]`)) continue;
    const card = document.createElement('article');
    card.className = 'blog-card';
    card.append(publishedText('p', `${publishedFormat(post.publishedAt)} · ${readingTime(post.body)}`, 'eyebrow'));
    if (post.images[0]) { const img = document.createElement('img'); img.src = post.images[0]; img.alt = post.title; img.loading = 'lazy'; card.append(img); }
    const heading = document.createElement('h2'), link = document.createElement('a');
    link.href = publishedUrl(post); link.textContent = post.title; heading.append(link); card.append(heading);
    card.append(publishedText('p', post.summary));
    const read = document.createElement('a'); read.className = 'blog-read'; read.href = link.href; read.textContent = publishedLang === 'ru' ? 'Читать статью →' : 'Read article →'; card.append(read);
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
      const preview = document.createElement('div');
      preview.className = 'story-preview';
      const visual = document.createElement('div');
      visual.className = 'story-visual';
      const photo = article.querySelector('img');
      if (photo) visual.append(photo.cloneNode());
      const homeLink = publishedText('a', publishedLang === 'ru' ? 'Читать историю' : 'Read the story');
      homeLink.href = publishedUrl(post);
      preview.append(publishedText('span', publishedLang === 'ru' ? 'История пациента' : 'Patient story', 'story-person'),
        publishedText('h3', post.title), publishedText('p', post.summary), homeLink, visual);
      card.append(preview);
      homeGrid.append(card);
    }
  }
}

async function detail() {
  const target = document.getElementById('published-main');
  if (!target) return;
  const kind = document.body.dataset.kind;
  const slug = new URLSearchParams(location.search).get('slug');
  const otherLang = isRussianPost ? 'en' : 'ru';
  const languageLink = document.querySelector('.lang-switch');
  const blogLink = () => {
    const link = publishedText('a', isRussianPost ? 'Блог' : 'Blog');
    link.href = 'blog.html?lang=' + publishedLang;
    return link;
  };
  if (languageLink) languageLink.href = (kind === 'article' ? 'blog' : 'stories') + '.html?lang=' + otherLang;
  const post = slug ? (await getPosts(kind, slug)).post : null;
  if (!post) {
    target.append(publishedText('p', isRussianPost ? 'Материал не найден.' : 'Article not found.'));
    if (kind === 'article') target.append(blogLink());
    return;
  }
  if (languageLink && post.localizations[otherLang]) {
    languageLink.href = (kind === 'article' ? 'article' : 'story') + '.html?slug=' + encodeURIComponent(post.slug) + '&lang=' + otherLang;
  }
  document.title = post.title + (isRussianPost ? ' — Наталья Генова' : ' — Natallia Genova');
  document.querySelector('meta[name="description"]').content = post.summary;
  const article = document.createElement('article'); article.className = 'blog-article shell';
  const label = publishedText('p', '', 'eyebrow');
  label.append(kind === 'article' ? blogLink() : (isRussianPost ? 'История пациента' : 'PATIENT STORY'));
  article.append(label);
  article.append(publishedText('h1', post.title));
  article.append(publishedText('p', post.summary, 'blog-deck'));
  const author = isRussianPost ? 'Наталья Генова' : 'By Natallia Genova';
  const byline = publishedText('p', `${author}, MHBA · ${publishedFormat(post.publishedAt)} · ${readingTime(post.body)}`, 'blog-byline');
  article.append(byline);
  if (post.images.length) {
    const gallery = document.createElement('div'); gallery.className = 'published-gallery';
    for (const [index, src] of post.images.entries()) { const image = document.createElement('img'); image.src = src; image.alt = `${post.title}, ${isRussianPost ? 'фото' : 'image'} ${index + 1}`; image.loading = 'lazy'; gallery.append(image); }
    article.append(gallery);
  }
  const prose = document.createElement('div'); prose.className = 'blog-prose'; renderBody(prose, post.body); article.append(prose);
  if (post.sources.length) {
    const section = document.createElement('section'); section.className = 'blog-sources';
    section.append(publishedText('h2', publishedLang === 'ru' ? 'Источники' : 'Sources'));
    const list = document.createElement('ol');
    for (const source of post.sources) {
      const item = document.createElement('li');
      if (/^https:\/\//i.test(source.url)) {
        const link = publishedText('a', source.label);
        link.href = source.url; link.target = '_blank'; link.rel = 'noopener noreferrer'; item.append(link);
      } else item.textContent = source.label;
      list.append(item);
    }
    section.append(list); article.append(section);
  }
  target.replaceChildren(article);
}

if (document.getElementById('published-main')) detail().catch(() => {
  document.getElementById('published-main').textContent = publishedLang === 'ru' ? 'Не удалось загрузить материал. Обновите страницу.' : 'Could not load this article. Please refresh the page.';
});
else {
  if (document.querySelector('.blog-list')) listArticles().catch(() => {});
  if (document.querySelector('.stories-page .future-articles, .story-grid')) listStories().catch(() => {});
}
