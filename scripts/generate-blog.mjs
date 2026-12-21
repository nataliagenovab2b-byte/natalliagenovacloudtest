import { readFile, readdir, mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const input = resolve(root, 'content/blog');
const source = resolve(root, 'figma-preview');
const escape = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const inline = value => escape(value)
  .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, (_, label, url) => `<a href="${url}" target="_blank" rel="noopener noreferrer">${label}</a>`)
  .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');

function markdown(value) {
  const lines = value.trim().split('\n');
  let html = '', paragraph = [], list = [];
  const flushParagraph = () => { if (paragraph.length) html += `<p>${inline(paragraph.join(' '))}</p>\n`; paragraph = []; };
  const flushList = () => { if (list.length) html += `<ul>${list.map(item => `<li>${inline(item)}</li>`).join('')}</ul>\n`; list = []; };
  for (const line of lines) {
    if (!line.trim()) { flushParagraph(); flushList(); continue; }
    const heading = /^(#{2,3})(?!#)\s*(.+)$/.exec(line.trim());
    if (heading) { flushParagraph(); flushList(); html += `<h${heading[1].length}>${inline(heading[2])}</h${heading[1].length}>\n`; continue; }
    if (line.startsWith('- ')) { flushParagraph(); list.push(line.slice(2)); continue; }
    flushList(); paragraph.push(line.trim());
  }
  flushParagraph(); flushList();
  return html;
}

const files = (await readdir(input)).filter(name => name.endsWith('.md')).sort();
const postDates = ['2026-11-15','2026-11-18','2026-11-20','2026-11-23','2026-11-25','2026-11-28','2026-11-30','2026-12-03','2026-12-06','2026-12-09','2026-12-10'];
async function readArticle(file, lang) {
  const raw = await readFile(resolve(input, file), 'utf8');
  const boundary = raw.indexOf('\n---\n');
  if (boundary < 0) throw new Error(`${file}: missing metadata separator`);
  const header = raw.slice(0, boundary).split('\n');
  const body = raw.slice(boundary + 5).trim();
  const field = name => header.find(line => line.startsWith(`${name}: `))?.slice(name.length + 2).trim();
  const slug = field('Slug'), title = field('Title'), description = field('Description');
  const keywords = field('Keywords')?.split('|').map(x => x.trim()).filter(Boolean) ?? [];
  const sources = header.filter(line => line.startsWith('- ')).map(line => {
    const [label, url] = line.slice(2).split(' | ');
    if (!label || !/^https:\/\//.test(url)) throw new Error(`${file}: invalid source`);
    return {label, url};
  });
  if (!/^[a-z0-9-]+$/.test(slug ?? '') || !title || !description) throw new Error(`${file}: incomplete metadata`);
  if (body.length < 5000) throw new Error(`${file}: article has ${body.length} characters; minimum is 5000`);
  if (sources.length < 5 || new Set(sources.map(x => x.url)).size < 5) throw new Error(`${file}: five distinct sources required`);
  if (lang === 'en' && new Set(keywords.map(x => x.toLowerCase())).size < 10) throw new Error(`${file}: ten distinct keyword phrases required`);
  return {slug,title,description,keywords,sources,body,minutes:Math.max(1,Math.ceil(body.split(/\s+/).length/200))};
}
const articles = await Promise.all(files.map(async file => {
  const article = await readArticle(file, 'en');
  const ru = await readArticle('ru/' + article.slug + '.md', 'ru');
  if (ru.slug !== article.slug || ru.sources.length !== article.sources.length ||
      ru.sources.some((source, index) => source.url !== article.sources[index].url)) {
    throw new Error(file + ': translations must share the same slug and sources');
  }
  return { ...article, ru };
}));
if (articles.length !== 11 || new Set(articles.map(x => x.slug)).size !== 11) throw new Error('Blog requires exactly eleven unique articles');
for (const directory of [source, root]) await writeFile(resolve(directory, 'blog-manifest.json'), JSON.stringify(articles.map(({ slug, title }) => ({ file: `blog/${slug}.html`, title })), null, 2));
articles.forEach((article, index) => {
  article.date = new Date(`${postDates[index]}T00:00:00Z`);
  article.dateISO = article.date.toISOString().slice(0, 10);
  article.dateLabel = new Intl.DateTimeFormat('en-US', {month:'long',day:'numeric',year:'numeric',timeZone:'UTC'}).format(article.date);
  article.ru.dateLabel = new Intl.DateTimeFormat('ru-RU', {dateStyle:'long', timeZone:'UTC'}).format(article.date);
  article.scheduled = article.dateISO > '2026-12-10';
});

const header = prefix => `<header class="site-header" id="top"><div class="header-shell"><a class="brand" href="${prefix}index.html?lang=en" aria-label="Natallia Genova — home"><img src="${prefix}assets/logo.png" alt="Natallia Genova Private Medical Guidance"></a><nav class="main-nav" aria-label="Main navigation"><a href="${prefix}index.html?lang=en#approach">My approach</a><a href="${prefix}index.html?lang=en#about">About me</a><a href="${prefix}index.html?lang=en#formats">My services</a><a href="${prefix}stories.html?lang=en">Client stories</a><a href="${prefix}blog.html?lang=en" aria-current="page">Blog</a><a href="${prefix}b2b.html?lang=en">B2B Experience</a></nav><a class="lang-switch" href="?lang=ru" lang="ru" aria-label="Переключить на русский">RU</a><button class="menu-toggle" type="button" aria-controls="mobile-nav" aria-expanded="false" aria-label="Open menu"><span></span><span></span><span></span></button></div><nav class="mobile-nav" id="mobile-nav" aria-label="Mobile navigation" hidden><a href="${prefix}index.html?lang=en#approach">My approach</a><a href="${prefix}index.html?lang=en#about">About me</a><a href="${prefix}index.html?lang=en#formats">My services</a><a href="${prefix}stories.html?lang=en">Client stories</a><a href="${prefix}blog.html?lang=en">Blog</a><a href="${prefix}b2b.html?lang=en">B2B Experience</a><a href="${prefix}index.html?lang=en#contact">Contact</a></nav></header>`;
const footer = prefix => `<footer class="site-footer"><div class="shell footer-main"><div class="footer-brand"><img src="${prefix}assets/footer-logo.png" alt="Natallia Genova"><div><strong>Natallia Genova</strong><span>Private Medical Guidance</span><p>Your trusted person in German medicine</p></div></div><nav aria-label="Site sections"><a href="${prefix}index.html?lang=en#services">Areas of support</a><a href="${prefix}index.html?lang=en#approach">My approach</a><a href="${prefix}index.html?lang=en#about">About me</a><a href="${prefix}index.html?lang=en#formats">My services</a><a href="${prefix}stories.html?lang=en">Patient stories</a><a href="${prefix}blog.html?lang=en">Blog</a></nav><nav aria-label="Contact"><a href="https://wa.me/491777868304" target="_blank" rel="noopener noreferrer">WhatsApp</a><a href="https://www.instagram.com/euro_medical/" target="_blank" rel="noopener noreferrer">Instagram</a><a href="https://www.linkedin.com/company/natallia-genova-private-medical-guidance/" target="_blank" rel="noopener noreferrer">LinkedIn</a></nav><nav aria-label="Legal"><a href="${prefix}impressum.html">Impressum</a><a href="${prefix}privacy.html">Datenschutz</a><a href="${prefix}privacy.html">Privacy policy</a></nav></div><div class="shell footer-bottom"><p>Services cover organisation and coordination only. Diagnosis and treatment decisions remain with doctors and medical institutions.</p><p>© 2009–2026 Natallia Genova · Private Medical Guidance</p></div></footer>`;
const page = (title, description, keywords, prefix, content, ru) => `<!doctype html>\n<html lang="en"><head><script async src="https://www.googletagmanager.com/gtm.js?id=GTM-P8KQRGZP"></script>\n<script>\n  window.dataLayer = window.dataLayer || [];\n  function gtag(){dataLayer.push(arguments);}\n  gtag('js', new Date());\n</script>\n<link rel="icon" type="image/png" href="${prefix}assets/favicon-nb.png"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="theme-color" content="#f5f4ef"><meta name="description" content="${escape(description)}"><meta name="keywords" content="${escape(keywords.join(', '))}"><title>${escape(title)} — Natallia Genova</title><link rel="stylesheet" href="${prefix}styles.css"><link rel="stylesheet" href="${prefix}blog.css${title === 'Blog' ? '?v=blog-heading-1' : ''}"><script src="${prefix}cms.js?v=blog-ru-1" defer></script><script src="${prefix}script.js" defer></script><script src="${prefix}published.js?v=blog-ru-1" defer></script></head><body data-page="blog">${header(prefix)}<main>${content}</main>${footer(prefix)}${russianTemplate(prefix, ru)}</body></html>\n`;
function russianTemplate(prefix, { title, description, content }) {
  const home = prefix + 'index.html?lang=ru';
  const links = `<a href="${home}#services">С чем помогаю</a><a href="${home}#approach">Подход</a><a href="${home}#about">Обо мне</a><a href="${home}#formats">Форматы</a><a href="${prefix}stories.html?lang=ru">Истории</a><a href="${prefix}b2b.html">Для клиник</a><a href="${prefix}blog.html?lang=ru" aria-current="page">Блог</a>`;
  return `<template id="blog-ru" data-title="${escape(title)} — Наталья Генова" data-description="${escape(description)}">
<header class="site-header" id="top"><div class="header-shell"><a class="brand" href="${home}" aria-label="Наталья Генова — на главную"><img src="${prefix}assets/logo.png" alt="Наталья Генова"></a>
<nav class="main-nav" aria-label="Основная навигация">${links}</nav><a class="lang-switch" href="?lang=en" lang="en" aria-label="Switch to English">EN</a><button class="menu-toggle" type="button" aria-controls="mobile-nav" aria-expanded="false" aria-label="Открыть меню"><span></span><span></span><span></span></button></div>
<nav class="mobile-nav" id="mobile-nav" aria-label="Мобильная навигация" hidden>${links}<a href="${home}#contact">Контакт</a></nav></header>
<main>${content}</main>
<footer class="site-footer"><div class="shell footer-main"><div class="footer-brand"><img src="${prefix}assets/footer-logo.png" alt="Наталья Генова"><div><strong>Наталья Генова</strong><span>Private Medical Guidance</span><p>Ваш человек в немецкой медицине</p></div></div>
<nav aria-label="Разделы сайта">${links}</nav><nav aria-label="Контакты"><a href="https://wa.me/491777868304" target="_blank" rel="noopener noreferrer">WhatsApp</a><a href="https://www.instagram.com/euro_medical/" target="_blank" rel="noopener noreferrer">Instagram</a><a href="https://www.linkedin.com/company/natallia-genova-private-medical-guidance/" target="_blank" rel="noopener noreferrer">LinkedIn</a></nav><nav aria-label="Правовая информация"><a href="${prefix}impressum.html">Impressum</a><a href="${prefix}privacy.html">Политика конфиденциальности</a></nav></div>
<div class="shell footer-bottom"><p>Услуги носят организационный и координационный характер. Медицинская диагностика, назначение лечения и медицинские решения осуществляются врачами и медицинскими учреждениями.</p><p>© 2009–2026 Наталья Генова · Private Medical Guidance</p></div></footer></template>`;
}

const russianStories = [
  ['Восстановление Анны после травмы', 'anna', 'После серьёзной травмы Анне понадобились лечение и реабилитация в Германии. Наталья помогла найти ортопеда и согласовать дальнейшие шаги.'],
  ['Две операции Алексея', 'alexey', 'Алексею нужна была помощь в организации двух операций в Германии. На каждом этапе важно было поддерживать связь и заранее согласовывать действия.'],
  ['Забота о семье Екатерины', 'ekaterina', 'Обращение по поводу профилактического обследования положило начало многолетнему сопровождению нескольких членов семьи.'],
  ['Многолетнее сопровождение Анатолия', 'anatoly', 'С 2018 года Наталья помогает Анатолию решать разные медицинские вопросы в Германии.']
];
const patientStories = [
  ['Anna’s recovery after injury', 'anna', 'After a serious injury, Anna needed treatment and rehabilitation in Germany. The story describes how Natallia helped identify an orthopaedic specialist and coordinate the next steps.'],
  ['Alexey’s two operations', 'alexey', 'Alexey sought help arranging two operations in Germany, with clear communication and agreed steps throughout.'],
  ['Ekaterina’s family care', 'ekaterina', 'A preventive care request developed into years of support for several family members.'],
  ['Anatoly’s long-term care', 'anatoly', 'Since 2018, Anatoly has sought help coordinating different medical needs in Germany.']
];
const cards = articles.map(article => `<article class="blog-card"><p class="eyebrow"><time datetime="${article.dateISO}">${article.scheduled ? 'Scheduled · ' : ''}${article.dateLabel}</time> · ${article.minutes} min read</p><h2><a href="blog/${article.slug}.html">${escape(article.title)}</a></h2><p>${escape(article.description)}</p><a class="blog-read" href="blog/${article.slug}.html">Read article →</a></article>`).join('');
const listing = `<section class="blog-intro shell"><p class="eyebrow">EVIDENCE & GUIDANCE</p><h1>Medical guidance, examined closely</h1><p>Research-informed articles for Americans considering care in Germany. Clinical decisions belong to physicians; these guides focus on questions, evidence, costs and continuity of care.</p></section><section class="blog-list shell" aria-label="Articles">${cards}</section>`;
const russianCards = articles.map(({ru, slug, dateISO}) => {
  const href = `blog/${slug}.html?lang=ru`;
  return `<article class="blog-card"><p class="eyebrow"><time datetime="${dateISO}">${ru.dateLabel}</time> · ${ru.minutes} мин на чтение</p><h2><a href="${href}">${escape(ru.title)}</a></h2><p>${escape(ru.description)}</p><a class="blog-read" href="${href}">Читать статью →</a></article>`;
}).join('');
const russianListing = {
  title: 'Блог',
  description: 'Статьи о реабилитации, неврологии, поездках на лечение и организации медицинской помощи в Германии.',
  content: `<section class="blog-intro shell"><p class="eyebrow">Исследования и практика</p><h1>Лечение в Германии в деталях</h1><p>Статьи для жителей США, которые рассматривают лечение в Германии. Опираясь на исследования, я разбираю, о чём спросить врача, как оценить расходы и продолжить лечение после возвращения домой. Медицинские решения принимают врачи.</p></section><section class="blog-list shell" aria-label="Статьи">${russianCards}</section>`,
};
const blogOutput = page('Blog', 'Evidence-based articles on rehabilitation, neurology, medical travel and care coordination in Germany.', [], '', listing, russianListing);
for (const directory of [source, root]) await writeFile(resolve(directory, 'blog.html'), blogOutput);
for (const directory of [resolve(source,'blog'), resolve(root,'blog')]) await mkdir(directory,{recursive:true});

for (const article of articles) {
  const relatedArticles = articles.filter(x => x.slug !== article.slug && (article.dateISO === '2026-12-10' || x.dateISO !== '2026-12-10'));
  const related = relatedArticles.map(x => `<li><a href="${x.slug}.html">${escape(x.title)}</a></li>`).join('');
  const storyLinks = patientStories.map(([title,id,summary]) => `<li><a href="../stories.html?lang=en#${id}">${escape(title)}</a><span>${escape(summary)}</span></li>`).join('');
  const sources = article.sources.map((x,i) => `<li id="source-${i+1}"><a href="${escape(x.url)}" target="_blank" rel="noopener noreferrer">${escape(x.label)}</a></li>`).join('');
  const content = `<article class="blog-article shell"><p class="eyebrow"><a href="../blog.html?lang=en">BLOG</a> / ${article.minutes} MIN READ</p><h1>${escape(article.title)}</h1><p class="blog-deck">${escape(article.description)}</p><p class="blog-byline">By <strong>Natallia Genova, MHBA</strong> · <time datetime="${article.dateISO}">${article.scheduled ? 'Scheduled for ' : ''}${article.dateLabel}</time> · ${article.minutes} min read</p><div class="blog-prose">${markdown(article.body)}</div><section class="blog-sources" aria-label="Open sources"><h2>Open sources</h2><ol>${sources}</ol></section><section class="blog-related" aria-label="Related articles"><h2>Related articles</h2><ul>${related}</ul></section><section class="blog-stories" aria-label="Patient stories"><h2>From the patient stories</h2><p>These are summaries of published case narratives, not direct patient quotations or evidence of a typical outcome.</p><ul>${storyLinks}</ul></section></article>`;
  const { ru } = article;
  const russianRelated = relatedArticles.map(item => `<li><a href="${item.slug}.html?lang=ru">${escape(item.ru.title)}</a></li>`).join('');
  const russianStoriesLinks = russianStories.map(([title,id,summary]) => `<li><a href="../stories.html?lang=ru#${id}">${escape(title)}</a><span>${escape(summary)}</span></li>`).join('');
  const russianSources = ru.sources.map(({url,label},index) => `<li id="source-${index+1}"><a href="${escape(url)}" target="_blank" rel="noopener noreferrer">${escape(label)}</a></li>`).join('');
  const russianContent = `<article class="blog-article shell"><p class="eyebrow"><a href="../blog.html?lang=ru">Блог</a> / ${ru.minutes} мин на чтение</p><h1>${escape(ru.title)}</h1><p class="blog-deck">${escape(ru.description)}</p><p class="blog-byline"><strong>Наталья Генова, MHBA</strong> · <time datetime="${article.dateISO}">${ru.dateLabel}</time> · ${ru.minutes} мин на чтение</p>
<div class="blog-prose">${markdown(ru.body)}</div>
<section class="blog-sources" aria-label="Открытые источники"><h2>Открытые источники</h2><ol>${russianSources}</ol></section>
<section class="blog-related" aria-label="Статьи по теме"><h2>Статьи по теме</h2><ul>${russianRelated}</ul></section>
<section class="blog-stories" aria-label="Истории пациентов"><h2>Из историй пациентов</h2><p>Здесь кратко пересказаны опубликованные истории. Это не прямые цитаты пациентов. По отдельным случаям нельзя судить о типичном результате лечения.</p><ul>${russianStoriesLinks}</ul></section></article>`;
  const output = page(article.title, article.description, article.keywords, '../', content, { ...ru, content: russianContent });
  for (const directory of [resolve(source,'blog'), resolve(root,'blog')]) await writeFile(resolve(directory,`${article.slug}.html`),output);
}
console.log(`Generated English and Russian blog: ${articles.length} articles.`);

for (const [file, title, kind] of [['article.html', 'Article', 'article'], ['story.html', 'Patient story', 'story']]) {
  const content = '<div id="published-main" class="published-main shell"></div>';
  const ru = { title: kind === 'article' ? 'Статья' : 'История пациента', description: 'Медицинское сопровождение с Натальей Геновой.', content };
  const output = page(title, 'Medical guidance by Natallia Genova.', [], '', content, ru).replace('<body data-page="blog">', `<body data-page="published" data-kind="${kind}">`);
  for (const directory of [source, root]) await writeFile(resolve(directory, file), output);
}
