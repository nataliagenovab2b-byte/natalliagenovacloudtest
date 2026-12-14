import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
await import('./generate-blog.mjs');

const root = resolve(import.meta.dirname, '..');
const source = resolve(root, 'figma-preview');
const output = resolve(root, 'dist');
const pages = ['index.html', 'stories.html', 'impressum.html', 'privacy.html', 'b2b.html', 'blog.html', 'article.html', 'story.html', 'admin.html'];
const required = [...pages, 'styles.css', 'blog.css', 'b2b.css', 'admin.css', 'script.js', 'b2b.js', 'i18n.js', 'legal.js', 'legal-data.json', 'admin.js', 'cms.js', 'published.js', 'blog-manifest.json'];

for (const file of required) {
  const content = await readFile(resolve(source, file));
  if (!content.length) throw new Error(`Empty source file: ${file}`);
  if (/https:\/\/www\.figma\.com\/api\/mcp\/asset/.test(content.toString())) {
    throw new Error(`Temporary Figma asset URL in ${file}`);
  }
}

await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
for (const file of required) await cp(resolve(source, file), resolve(output, file));
await cp(resolve(source, 'assets'), resolve(output, 'assets'), { recursive: true });
await cp(resolve(source, 'blog'), resolve(output, 'blog'), { recursive: true });
await cp(resolve(source, 'content'), resolve(output, 'content'), { recursive: true });
const postDirectory = resolve(root, 'admin/posts');
const postFiles = (await readdir(postDirectory)).filter(name => /^[0-9a-f-]{36}\.json$/.test(name));
const publishedPosts = [];
for (const file of postFiles) {
  const post = JSON.parse(await readFile(resolve(postDirectory, file), 'utf8'));
  if (post.status === 'published') publishedPosts.push(post);
}
publishedPosts.sort((a, b) => b.published_at - a.published_at);
await writeFile(resolve(output, 'content/posts.json'), JSON.stringify(publishedPosts));
await writeFile(resolve(output, '_headers'), '/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: strict-origin-when-cross-origin\n/admin.html\n  Cache-Control: no-store\n  X-Robots-Tag: noindex, nofollow\n/admin.js\n  Cache-Control: no-store\n/content/*\n  Cache-Control: no-store\n');
console.log('Built dist/ from figma-preview/: site pages, admin editor, blog articles, styles, scripts, legal text and local assets.');
