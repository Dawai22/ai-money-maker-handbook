// 把仓库里的 Markdown 章节生成为可在线阅读的静态站点，输出到 ../docs
// 用法：node build.mjs
import fs from 'node:fs/promises';
import path from 'node:path';
import { marked } from 'marked';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'docs');
const REPO_SLUG = 'Dawai22/ai-money-maker-handbook';
const RAW = `https://raw.githubusercontent.com/${REPO_SLUG}/main/`;
const BLOB = `https://github.com/${REPO_SLUG}/blob/main/`;

const BOOKS = [
  {
    dir: '程序员的副业赚钱宝典',
    slug: 'programmer',
    title: '程序员的副业赚钱宝典',
    short: '副业宝典',
    emoji: '💻',
    unit: '个可落地的 AI 副业方案',
    desc: '每个方案都按「需求验证 → MVP 模式 → 财务测算 → 关键指标 → 避坑指南」拆开写，看完就能开工。',
    tone: 'amber',
  },
  {
    dir: '创业者早期的烦恼树洞',
    slug: 'founder',
    title: '创业者早期的烦恼树洞',
    short: '烦恼树洞',
    emoji: '🌱',
    unit: '个早期创业真实困惑',
    desc: '来自一线的提问和不绕弯子的答复：PMF、融资、股权、增长、现金流、招人。',
    tone: 'teal',
  },
];

const esc = (s = '') =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const stripTags = (s = '') => s.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

/* ---------------- 章节扫描 ---------------- */

function parseTitle(md, fallbackNum) {
  const lines = md.split(/\r?\n/);
  // 在前若干行内找第一个 H1（有的章节正文前还有一行裸标题）
  for (let i = 0; i < Math.min(lines.length, 15); i++) {
    const h = lines[i].match(/^#\s+(.+?)\s*$/);
    if (h) return h[1].trim();
  }
  // 没有 H1 时，取第一行正文当标题
  for (let i = 0; i < Math.min(lines.length, 15); i++) {
    const t = lines[i].trim();
    if (!t || /^标题[:：]\s*$/.test(t)) continue;
    return t.replace(/^标题[:：]\s*/, '').slice(0, 60);
  }
  return fallbackNum ? `第${fallbackNum}章` : '未命名章节';
}

function splitNumTitle(title, num) {
  const m = title.match(/^第\s*(\d+)\s*章\s*[：:、.．]?\s*(.*)$/);
  if (m) return { num: String(parseInt(m[1], 10)), text: m[2] || `第${m[1]}章` };
  const n = parseInt(num, 10);
  return { num: Number.isFinite(n) ? String(n) : String(num ?? ''), text: title };
}

// 章节原文里的排版约定处理：去掉重复的「标题：」块、把独立短标签变成小标题
function preprocess(md) {
  const lines = md.split(/\r?\n/);
  const out = [];
  let strippedTitle = false;
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    if (!strippedTitle && /^标题[:：]/.test(t)) {
      strippedTitle = true;
      if (!t.replace(/^标题[:：]\s*/, '')) {
        while (i + 1 < lines.length && !lines[i + 1].trim()) i++;
        if (i + 1 < lines.length) i++;
      }
      continue;
    }
    const label = t.match(/^([^#>*\-\d\s][^：:]{0,7})[:：]$/);
    if (label && !/^(https?|www)/i.test(t)) {
      out.push(`**${label[1]}**`, '');
      continue;
    }
    out.push(lines[i]);
  }
  return out.join('\n');
}

/* ---------------- 链接改写 ---------------- */

let CURRENT_DIR = ''; // 当前 md 所在目录（相对仓库根，posix）
let CURRENT_PAGE_DIR = ''; // 当前生成页所在目录（相对 docs，posix）
const PAGE_MAP = new Map(); // 仓库内 md 路径 -> docs 内页面路径

function pageHref(targetPage) {
  const r = path.posix.relative(CURRENT_PAGE_DIR || '.', targetPage);
  return r || 'index.html';
}

function rewriteLink(href) {
  if (!href) return href;
  if (/^(https?:|mailto:|tel:|#|\/\/|data:)/i.test(href)) return href;
  const [rawPath, hash = ''] = href.split('#');
  if (!rawPath) return href;
  let p;
  try {
    p = decodeURIComponent(rawPath);
  } catch {
    p = rawPath;
  }
  const abs = path.posix.normalize(path.posix.join(CURRENT_DIR || '.', p)).replace(/^\.\//, '');
  if (PAGE_MAP.has(abs)) return pageHref(PAGE_MAP.get(abs)) + (hash ? `#${hash}` : '');
  if (/^(\.\/)?README(_en|_jp|_kr)?\.md$/i.test(p)) return 'https://github.com/' + REPO_SLUG;
  return BLOB + encodeURI(abs) + (hash ? `#${hash}` : '');
}

/* ---------------- Markdown 渲染 ---------------- */

marked.use({
  gfm: true,
  breaks: false,
  renderer: {
    link({ href, title, tokens }) {
      const text = this.parser.parseInline(tokens);
      const h = rewriteLink(href);
      return `<a href="${esc(h)}"${title ? ` title="${esc(title)}"` : ''}>${text}</a>`;
    },
    image({ href, title, text }) {
      const isRemote = /^(https?:|data:)/i.test(href);
      const src = isRemote
        ? href
        : RAW + encodeURI(path.posix.normalize(path.posix.join(CURRENT_DIR || '.', href)));
      return `<img src="${esc(src)}" alt="${esc(text || '')}"${title ? ` title="${esc(title)}"` : ''} loading="lazy">`;
    },
  },
});

function renderMarkdown(md, dir, pageDir) {
  CURRENT_DIR = dir;
  CURRENT_PAGE_DIR = pageDir;
  let body = preprocess(md);
  // 去掉首个 H1（标题单独展示）
  body = body.replace(/^#\s+.+(?:\r?\n|$)/m, '');
  let html = marked.parse(body);
  const heads = [];
  html = html.replace(/<h([23])>(.*?)<\/h\1>/gs, (_, lv, inner) => {
    const id = `s${heads.length + 1}`;
    heads.push({ lv: +lv, id, text: stripTags(inner) });
    return `<h${lv} id="${id}">${inner}</h${lv}>`;
  });
  return { html, heads };
}

/* ---------------- 页面骨架 ---------------- */

const FAVICON =
  "data:image/svg+xml," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" rx="22" fill="#b26a1b"/><text x="50" y="72" font-size="58" text-anchor="middle" fill="#fff" font-family="sans-serif" font-weight="700">¥</text></svg>`
  );

const THEME_INIT = `(function(){try{var t=localStorage.getItem('ammh-theme');if(!t){t=window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';}document.documentElement.setAttribute('data-theme',t);var f=localStorage.getItem('ammh-fs');if(f){document.documentElement.style.setProperty('--fs',f);}}catch(e){}})();`;

function layout({ title, depth = 0, bodyClass = '', content, bookName = '', drawer = false }) {
  const P = depth ? '../' : '';
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="AI 副业赚钱手册在线阅读版：${esc(bookName || '程序员的副业赚钱宝典、创业者早期的烦恼树洞')}">
<link rel="icon" href="${FAVICON}">
<link rel="stylesheet" href="${P}assets/style.css">
<script>${THEME_INIT}</script>
</head>
<body class="${bodyClass}" data-slug="${bodyClass.includes('is-home') ? '' : (bodyClass.match(/book-(\w+)/) || [, ''])[1] || ''}">
<div class="progress" id="progress"></div>
${content}
<script src="${P}assets/app.js" defer></script>
</body>
</html>`;
}

function topbar({ depth = 0, crumbs = [], showDrawer = false }) {
  const P = depth ? '../' : '';
  return `<header class="topbar">
  <div class="topbar-in">
    ${showDrawer ? '<button class="icon-btn only-mobile" id="drawerBtn" aria-label="目录">☰</button>' : ''}
    <a class="brand" href="${P}index.html"><span class="brand-mark">¥</span><span>AI 副业赚钱手册</span></a>
    <nav class="crumbs">${crumbs
      .map((c) => (c.href ? `<a href="${c.href}">${esc(c.label)}</a>` : `<span>${esc(c.label)}</span>`))
      .join('<em>/</em>')}</nav>
    <div class="tools">
      <button class="icon-btn" id="fsDown" aria-label="缩小字号">A−</button>
      <button class="icon-btn" id="fsUp" aria-label="放大字号">A+</button>
      <button class="icon-btn" id="themeBtn" aria-label="切换主题">◐</button>
    </div>
  </div>
</header>`;
}

function drawer(book) {
  return `<div class="scrim" id="scrim"></div>
<aside class="side" id="side">
  <div class="side-head">
    <a class="side-book" href="index.html"><span>${book.emoji}</span> ${esc(book.title)}</a>
    <input class="toc-filter" id="tocFilter" type="search" placeholder="筛选章节标题…" autocomplete="off">
  </div>
  <ol class="toc" id="toc"></ol>
</aside>`;
}

/* ---------------- 首页 ---------------- */

function homePage(books, totalChapters, stars) {
  const cards = books
    .map(
      (b) => `<a class="card tone-${b.tone}" href="${b.slug}/index.html">
      <div class="card-emoji">${b.emoji}</div>
      <div class="card-body">
        <h3>${esc(b.title)}</h3>
        <p>${esc(b.desc)}</p>
        <div class="card-meta"><span class="pill">${b.chapters.length} ${esc(b.unit)}</span><span class="go">开始阅读 →</span></div>
      </div>
    </a>`
    )
    .join('\n');

  const notes = [
    ['不是清单，是打法', '每章都写清了客户是谁、怎么验证、成本多少、多久回本、哪里会踩坑。'],
    ['按能力找方向', '会写代码的有 SaaS 与工具，会做内容的有一整套自媒体流水线。'],
    ['可搜索', `共 ${totalChapters} 章，支持按标题实时搜索，读到哪都有上下文。`],
  ]
    .map(([h, p]) => `<div class="note"><h4>${esc(h)}</h4><p>${esc(p)}</p></div>`)
    .join('\n');

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>AI 副业赚钱手册 · 在线阅读</title>
<meta name="description" content="AI 副业赚钱手册在线阅读版：程序员的 446 个 AI 副业方案 + 创业者 71 个早期困惑答疑。">
<link rel="icon" href="${FAVICON}">
<link rel="stylesheet" href="assets/style.css">
<script>${THEME_INIT}</script>
</head>
<body class="is-home">
<div class="progress" id="progress"></div>
${topbar({ depth: 0, crumbs: [] })}
<main class="home">
  <section class="hero">
    <div class="hero-kicker">AI 副业 · 实战手册</div>
    <h1>用 AI 赚到第一笔<br><em>可以重复</em>的钱</h1>
    <p class="hero-sub">不是“AI 能干什么”的科普，而是一份可以照着干的作战地图：${totalChapters} 个已经被人跑通过的副业方向，写清了需求、成本、收益和坑。</p>
    <div class="search-wrap">
      <input id="searchInput" class="search-input" type="search" placeholder="搜索章节，例如：小红书、SaaS、虚拟人、出海…" autocomplete="off">
      <div class="search-results" id="searchResults"></div>
    </div>
    <div class="stats">
      <div><b>${totalChapters}</b><span>章实战内容</span></div>
      <div><b>2</b><span>本独立手册</span></div>
      <div><b>${stars}</b><span>GitHub Stars</span></div>
      <div><b>Apache-2.0</b><span>开源协议</span></div>
    </div>
    <div class="continue" id="continue" hidden></div>
  </section>

  <section class="cards">
    ${cards}
  </section>

  <section class="notes">
    ${notes}
  </section>

  <footer class="foot">
    <p>内容整理自开源项目 <a href="https://github.com/XiaomingX/ai-money-maker-handbook" target="_blank" rel="noopener">XiaomingX/ai-money-maker-handbook</a>，遵循 Apache-2.0 协议。</p>
    <p>本站为其在线阅读版，由 <a href="https://github.com/${REPO_SLUG}" target="_blank" rel="noopener">${REPO_SLUG}</a> 自动构建。</p>
  </footer>
</main>
<script src="assets/app.js" defer></script>
</body>
</html>`;
}

/* ---------------- 目录页 ---------------- */

function bookIndexPage(book, allBooks) {
  const items = book.chapters
    .map(
      (c) => `<li><a href="${c.file}"><span class="num">${esc(c.num)}</span><span class="ttl">${esc(c.text)}</span></a></li>`
    )
    .join('\n');

  const others = allBooks
    .filter((b) => b.slug !== book.slug)
    .map((b) => `<a class="mini" href="../${b.slug}/index.html">${b.emoji} ${esc(b.title)} · ${b.chapters.length} 章</a>`)
    .join('');

  const content = `${topbar({ depth: 1, crumbs: [{ label: book.title }] })}
<div class="book-hero tone-${book.tone}">
  <div class="book-hero-in">
    <div class="card-emoji">${book.emoji}</div>
    <div>
      <h1>${esc(book.title)}</h1>
      <p>${esc(book.desc)}</p>
      <div class="book-meta"><span class="pill">${book.chapters.length} ${esc(book.unit)}</span>${others}</div>
    </div>
  </div>
</div>
<main class="index-main">
  <div class="index-tools">
    <input id="listFilter" class="search-input small" type="search" placeholder="筛选 ${book.chapters.length} 个章节…" autocomplete="off">
    <span class="hint" id="listCount"></span>
  </div>
  <ol class="chapter-list" id="chapterList">
    ${items}
  </ol>
  <p class="empty" id="listEmpty" hidden>没有匹配的章节，换个关键词试试。</p>
</main>
<footer class="foot narrow">
  <p>内容来自 <a href="https://github.com/XiaomingX/ai-money-maker-handbook" target="_blank" rel="noopener">XiaomingX/ai-money-maker-handbook</a> · Apache-2.0</p>
</footer>`;

  return layout({ title: `${book.title} · AI 副业赚钱手册`, depth: 1, bodyClass: `is-index book-${book.slug}`, content, bookName: book.title });
}

/* ---------------- 章节页 ---------------- */

function chapterPage(book, idx, allBooks) {
  const c = book.chapters[idx];
  const prev = idx > 0 ? book.chapters[idx - 1] : null;
  const next = idx < book.chapters.length - 1 ? book.chapters[idx + 1] : null;

  const toc =
    c.heads.length >= 3
      ? `<details class="toc-inline"><summary>本文目录 · ${c.heads.length} 节</summary><ul>${c.heads
          .map((h) => `<li class="lv${h.lv}"><a href="#${h.id}">${esc(h.text)}</a></li>`)
          .join('')}</ul></details>`
      : '';

  const pager = `<nav class="pager">
  ${
    prev
      ? `<a class="pg prev" href="${prev.file}"><span>上一章</span><b>${esc(prev.text)}</b></a>`
      : '<span class="pg disabled"></span>'
  }
  ${
    next
      ? `<a class="pg next" href="${next.file}"><span>下一章</span><b>${esc(next.text)}</b></a>`
      : '<span class="pg disabled"></span>'
  }
</nav>`;

  const content = `${topbar({
    depth: 1,
    crumbs: [{ href: 'index.html', label: book.short }, { label: `第${c.num}章` }],
    showDrawer: true,
  })}
<div class="shell">
  ${drawer(book)}
  <main class="content">
    <article class="prose">
      <div class="ch-head">
        <div class="ch-num">第 ${esc(c.num)} 章</div>
        <h1>${esc(c.text)}</h1>
      </div>
      ${toc}
      ${c.html}
    </article>
    ${pager}
    <p class="src">本页内容来自开源项目 <a href="${BLOB}${encodeURI(book.dir + '/' + c.src)}" target="_blank" rel="noopener">${esc(book.dir)}/${esc(c.src)}</a> · Apache-2.0</p>
  </main>
</div>`;

  return layout({
    title: `${c.text} · ${book.title}`,
    depth: 1,
    bodyClass: `is-chapter book-${book.slug}`,
    content,
    bookName: book.title,
  });
}

/* ---------------- 主流程 ---------------- */

async function main() {
  await fs.rm(OUT, { recursive: true, force: true });
  await fs.mkdir(path.join(OUT, 'assets'), { recursive: true });
  await fs.mkdir(path.join(OUT, 'data'), { recursive: true });

  const books = [];
  for (const b of BOOKS) {
    const dirAbs = path.join(ROOT, b.dir);
    const files = (await fs.readdir(dirAbs)).filter((f) => /^ch\d+.*\.md$/i.test(f));
    files.sort((x, y) => parseInt(x.match(/\d+/)[0], 10) - parseInt(y.match(/\d+/)[0], 10));

    const chapters = [];
    for (const file of files) {
      const md = await fs.readFile(path.join(dirAbs, file), 'utf8');
      const rawNum = file.match(/\d+/)[0];
      const rawTitle = parseTitle(md, rawNum);
      const { num, text } = splitNumTitle(rawTitle, rawNum);
      const htmlFile = file.replace(/\.md$/i, '.html');
      PAGE_MAP.set(`${b.dir}/${file}`, `${b.slug}/${htmlFile}`);
      chapters.push({ src: file, file: htmlFile, num, text, md, heads: [] });
    }
    books.push({ ...b, chapters });
  }
  // README 也映射到首页，方便章节内跳转
  PAGE_MAP.set('README.md', 'index.html');

  // 正文渲染（需在所有页面映射建立后进行）
  for (const b of books) {
    for (const c of b.chapters) {
      const { html, heads } = renderMarkdown(c.md, b.dir, b.slug);
      c.html = html;
      c.heads = heads;
    }
  }

  const total = books.reduce((s, b) => s + b.chapters.length, 0);
  const stars = '8.1k';

  await fs.writeFile(path.join(OUT, 'index.html'), homePage(books, total, stars));
  await fs.writeFile(path.join(OUT, '.nojekyll'), '');

  const searchItems = [];
  for (const b of books) {
    await fs.mkdir(path.join(OUT, b.slug), { recursive: true });
    await fs.writeFile(path.join(OUT, b.slug, 'index.html'), bookIndexPage(b, books));
    await fs.writeFile(
      path.join(OUT, b.slug, 'list.json'),
      JSON.stringify({ book: b.title, slug: b.slug, items: b.chapters.map((c) => [c.num, c.text, c.file]) })
    );
    for (let i = 0; i < b.chapters.length; i++) {
      await fs.writeFile(path.join(OUT, b.slug, b.chapters[i].file), chapterPage(b, i, books));
      searchItems.push({ s: b.slug, n: b.chapters[i].num, t: b.chapters[i].text, f: b.chapters[i].file });
    }
  }

  await fs.writeFile(
    path.join(OUT, 'data', 'search.json'),
    JSON.stringify({
      books: books.map((b) => ({ slug: b.slug, title: b.title, emoji: b.emoji })),
      items: searchItems,
    })
  );

  // 静态资源
  await fs.writeFile(path.join(OUT, 'assets', 'style.css'), CSS);
  await fs.writeFile(path.join(OUT, 'assets', 'app.js'), JS);

  console.log(`✓ 生成完成：${total} 章 / ${books.length} 本 → ${path.relative(ROOT, OUT)}`);
}

/* ---------------- CSS ---------------- */

const CSS = `*{box-sizing:border-box}
:root{
  --fs:17px;
  --bg:#faf7f2; --bg-2:#f3eee5; --fg:#211f1c; --fg-2:#4a453d; --muted:#7a7266;
  --line:#e6dfd2; --card:#fffefb; --accent:#b26a1b; --accent-2:#8d5113; --soft:#f6ecdd;
  --teal:#2f7a5c; --teal-soft:#e6f2ec;
  --radius:16px; --shadow:0 1px 2px rgba(60,45,25,.05),0 8px 24px -12px rgba(60,45,25,.18);
  --topbar:56px;
}
[data-theme="dark"]{
  --bg:#131412; --bg-2:#191a17; --fg:#eae7e0; --fg-2:#c9c4ba; --muted:#948e83;
  --line:#2a2c27; --card:#1a1c18; --accent:#e0a45e; --accent-2:#f0b876; --soft:#2a2318;
  --teal:#5fb894; --teal-soft:#1b2a24;
  --shadow:0 1px 2px rgba(0,0,0,.3),0 10px 30px -16px rgba(0,0,0,.7);
}
html{-webkit-text-size-adjust:100%;scroll-behavior:smooth}
body{margin:0;background:var(--bg);color:var(--fg);font-size:var(--fs);
  font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Hiragino Sans GB","Microsoft YaHei",system-ui,sans-serif;
  line-height:1.75;-webkit-font-smoothing:antialiased}
a{color:inherit;text-decoration:none}
img{max-width:100%;height:auto;border-radius:10px}
::selection{background:var(--soft);color:var(--accent-2)}
.progress{position:fixed;top:0;left:0;height:2px;width:100%;transform:scaleX(0);transform-origin:0 50%;
  background:linear-gradient(90deg,var(--accent),var(--teal));z-index:60;transition:transform .1s linear}

/* 顶栏 */
.topbar{position:sticky;top:0;z-index:50;background:color-mix(in srgb,var(--bg) 82%,transparent);
  backdrop-filter:blur(14px) saturate(1.4);border-bottom:1px solid var(--line)}
.topbar-in{max-width:1400px;margin:0 auto;height:var(--topbar);display:flex;align-items:center;gap:14px;padding:0 18px}
.brand{display:flex;align-items:center;gap:9px;font-weight:700;letter-spacing:-.01em;font-size:15px;white-space:nowrap}
.brand-mark{width:22px;height:22px;border-radius:6px;background:var(--accent);color:#fff;display:grid;place-items:center;
  font-size:14px;font-weight:800;line-height:1}
.crumbs{display:flex;align-items:center;gap:6px;font-size:13px;color:var(--muted);min-width:0;overflow:hidden;white-space:nowrap}
.crumbs em{font-style:normal;color:var(--line)}
.crumbs a{color:var(--muted)}.crumbs a:hover{color:var(--accent)}
.crumbs span:last-child{overflow:hidden;text-overflow:ellipsis}
.tools{margin-left:auto;display:flex;gap:4px}
.icon-btn{border:1px solid var(--line);background:var(--card);color:var(--fg-2);border-radius:9px;min-width:34px;height:32px;
  padding:0 8px;font-size:13px;cursor:pointer;display:inline-grid;place-items:center;transition:.15s}
.icon-btn:hover{border-color:var(--accent);color:var(--accent)}
.only-mobile{display:none}

/* 阅读布局 */
.shell{max-width:1320px;margin:0 auto;display:grid;grid-template-columns:286px minmax(0,1fr)}
.side{position:sticky;top:var(--topbar);height:calc(100vh - var(--topbar));overflow:auto;border-right:1px solid var(--line);
  padding:16px 12px 40px;background:linear-gradient(180deg,var(--bg) 0%,var(--bg) 100%)}
.side-head{position:sticky;top:-16px;padding:8px 6px 12px;background:var(--bg);z-index:2}
.side-book{display:flex;gap:8px;align-items:center;font-size:13.5px;font-weight:700;color:var(--fg);padding:0 4px 10px}
.toc-filter{width:100%;box-sizing:border-box;padding:7px 10px;border:1px solid var(--line);border-radius:9px;background:var(--card);
  color:var(--fg);font-size:13px;outline:none}
.toc-filter:focus{border-color:var(--accent)}
.toc{list-style:none;margin:6px 0 0;padding:0}
.toc a{display:flex;gap:8px;padding:6px 8px;border-radius:8px;font-size:13px;color:var(--fg-2);line-height:1.45}
.toc a:hover{background:var(--bg-2);color:var(--fg)}
.toc .n{flex:0 0 34px;text-align:right;color:var(--muted);font-variant-numeric:tabular-nums;font-size:12px;padding-top:1px}
.toc li.on a{background:var(--soft);color:var(--accent-2);font-weight:600}
.toc li.on .n{color:var(--accent)}
.scrim{display:none}

.content{padding:34px 46px 80px;min-width:0}
.prose{max-width:760px;margin:0 auto}
.ch-head{margin-bottom:26px;padding-bottom:18px;border-bottom:1px solid var(--line)}
.ch-num{font-size:12.5px;font-weight:700;letter-spacing:.12em;color:var(--accent);text-transform:uppercase}
.prose h1{font-size:1.92em;line-height:1.32;margin:.28em 0 0;letter-spacing:-.015em;font-weight:800}
.prose h2{font-size:1.32em;margin:1.9em 0 .6em;padding-top:.2em;letter-spacing:-.01em}
.prose h3{font-size:1.12em;margin:1.7em 0 .5em;color:var(--fg)}
.prose h2::after{content:"";display:block;width:34px;height:2px;background:var(--accent);opacity:.5;margin-top:9px;border-radius:2px}
.prose p{margin:.85em 0;color:var(--fg-2)}
.prose strong{color:var(--fg);font-weight:700}
.prose p:has(>strong:only-child){margin:1.7em 0 .3em;color:var(--accent);font-size:.86em;letter-spacing:.1em;font-weight:700}
.prose ul,.prose ol{margin:.8em 0;padding-left:1.35em;color:var(--fg-2)}
.prose li{margin:.34em 0}
.prose li>ul,.prose li>ol{margin:.3em 0}
.prose blockquote{margin:1.2em 0;padding:.7em 1.1em;border-left:3px solid var(--accent);background:var(--soft);
  border-radius:0 10px 10px 0;color:var(--fg-2)}
.prose blockquote p{margin:.3em 0}
.prose code{background:var(--bg-2);padding:.14em .42em;border-radius:5px;font-size:.88em;
  font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:var(--accent-2)}
.prose pre{background:var(--bg-2);padding:14px 16px;border-radius:12px;overflow:auto;border:1px solid var(--line)}
.prose pre code{background:none;padding:0;color:var(--fg-2)}
.prose hr{border:none;border-top:1px solid var(--line);margin:2em 0}
.prose a{color:var(--accent-2);border-bottom:1px solid color-mix(in srgb,var(--accent) 35%,transparent)}
.prose a:hover{border-bottom-color:var(--accent)}
.prose table{width:100%;border-collapse:collapse;margin:1.2em 0;font-size:.94em;display:block;overflow-x:auto}
.prose th,.prose td{border:1px solid var(--line);padding:8px 12px;text-align:left}
.prose th{background:var(--bg-2);font-weight:600}
.toc-inline{margin:0 0 26px;border:1px solid var(--line);border-radius:12px;background:var(--card);padding:10px 14px}
.toc-inline summary{cursor:pointer;font-size:13.5px;color:var(--muted);font-weight:600;list-style:none}
.toc-inline summary::-webkit-details-marker{display:none}
.toc-inline summary::before{content:"▸ ";color:var(--accent)}
.toc-inline[open] summary::before{content:"▾ "}
.toc-inline ul{list-style:none;margin:8px 0 4px;padding:0;font-size:13.5px}
.toc-inline li{margin:.2em 0}
.toc-inline li.lv3{padding-left:14px;color:var(--muted)}
.toc-inline a{color:var(--fg-2)}

.pager{max-width:760px;margin:56px auto 0;display:grid;grid-template-columns:1fr 1fr;gap:14px}
.pg{border:1px solid var(--line);border-radius:14px;padding:14px 16px;background:var(--card);transition:.18s;min-height:70px}
.pg span{display:block;font-size:12px;color:var(--muted);margin-bottom:4px}
.pg b{font-size:14px;font-weight:600;line-height:1.45;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.pg:hover{border-color:var(--accent);transform:translateY(-1px);box-shadow:var(--shadow)}
.pg.disabled{border:1px dashed var(--line);background:none;box-shadow:none}
.pg.next{text-align:right}
.src{max-width:760px;margin:28px auto 0;font-size:12.5px;color:var(--muted)}
.src a{color:var(--muted);border-bottom:1px solid var(--line)}

/* 首页 */
.home{max-width:1040px;margin:0 auto;padding:0 22px 90px}
.hero{padding:76px 0 34px;text-align:left}
.hero-kicker{display:inline-block;font-size:12.5px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;
  color:var(--accent);background:var(--soft);padding:5px 12px;border-radius:99px}
.hero h1{font-size:clamp(2.1rem,5vw,3.4rem);line-height:1.15;margin:.5em 0 .35em;letter-spacing:-.03em;font-weight:800}
.hero h1 em{font-style:normal;color:var(--accent);box-shadow:inset 0 -.26em 0 var(--soft)}
.hero-sub{font-size:1.05em;color:var(--muted);max-width:640px;margin:0 0 30px;line-height:1.8}
.search-wrap{position:relative;max-width:640px}
.search-input{width:100%;padding:15px 18px;border-radius:14px;border:1px solid var(--line);background:var(--card);
  color:var(--fg);font-size:15px;outline:none;box-shadow:var(--shadow);font-family:inherit}
.search-input:focus{border-color:var(--accent)}
.search-input.small{padding:11px 14px;font-size:14px;box-shadow:none;max-width:520px}
.search-results{position:absolute;left:0;right:0;top:calc(100% + 8px);background:var(--card);border:1px solid var(--line);
  border-radius:14px;box-shadow:var(--shadow);overflow:hidden;display:none;max-height:60vh;overflow-y:auto;z-index:30}
.search-results.show{display:block}
.sr-item{display:flex;gap:10px;padding:11px 16px;border-bottom:1px solid var(--line);font-size:14px;align-items:baseline}
.sr-item:last-child{border-bottom:none}
.sr-item:hover{background:var(--bg-2)}
.sr-item .b{font-size:11px;color:var(--muted);flex:0 0 auto;background:var(--bg-2);padding:1px 7px;border-radius:5px}
.sr-item .t{flex:1;color:var(--fg-2)}
.sr-empty{padding:14px 16px;font-size:13.5px;color:var(--muted)}
.stats{display:flex;flex-wrap:wrap;gap:34px;margin:38px 0 8px;padding:22px 0;border-top:1px solid var(--line);border-bottom:1px solid var(--line)}
.stats div{display:flex;flex-direction:column}
.stats b{font-size:1.5rem;font-weight:800;letter-spacing:-.02em;font-variant-numeric:tabular-nums}
.stats span{font-size:12.5px;color:var(--muted)}
.continue{margin-top:22px}
.continue a{display:inline-flex;align-items:center;gap:10px;padding:11px 16px;border-radius:12px;background:var(--card);
  border:1px solid var(--line);font-size:14px;box-shadow:var(--shadow)}
.continue a:hover{border-color:var(--accent)}
.continue small{color:var(--muted)}

.cards{display:grid;grid-template-columns:1fr 1fr;gap:18px;margin:44px 0 0}
.card{display:flex;gap:16px;padding:24px;border:1px solid var(--line);border-radius:var(--radius);background:var(--card);
  transition:.2s;box-shadow:var(--shadow)}
.card:hover{transform:translateY(-3px);border-color:var(--accent)}
.card-emoji{font-size:30px;line-height:1;flex:0 0 auto}
.card-body h3{margin:0 0 8px;font-size:1.12em;letter-spacing:-.01em}
.card-body p{margin:0 0 16px;font-size:14px;color:var(--muted);line-height:1.7}
.card-meta{display:flex;align-items:center;justify-content:space-between;gap:10px}
.pill{font-size:12px;color:var(--accent-2);background:var(--soft);padding:3px 9px;border-radius:99px;font-weight:600;white-space:nowrap}
.tone-teal .pill{color:var(--teal);background:var(--teal-soft)}
.go{font-size:13px;font-weight:600;color:var(--accent)}
.tone-teal .go{color:var(--teal)}

.notes{display:grid;grid-template-columns:repeat(3,1fr);gap:18px;margin:44px 0 0;padding-top:34px;border-top:1px solid var(--line)}
.note h4{margin:0 0 6px;font-size:14.5px}
.note p{margin:0;font-size:13.5px;color:var(--muted);line-height:1.7}
.foot{margin-top:60px;padding-top:24px;border-top:1px solid var(--line);font-size:13px;color:var(--muted)}
.foot.narrow{max-width:860px;margin:60px auto 0}
.foot a{color:var(--fg-2);border-bottom:1px solid var(--line)}

/* 目录页 */
.book-hero{background:linear-gradient(160deg,var(--soft),transparent 70%);border-bottom:1px solid var(--line)}
.tone-teal.book-hero{background:linear-gradient(160deg,var(--teal-soft),transparent 70%)}
.book-hero-in{max-width:980px;margin:0 auto;padding:52px 22px 38px;display:flex;gap:22px;align-items:flex-start}
.book-hero-in .card-emoji{font-size:40px}
.book-hero h1{margin:0 0 10px;font-size:clamp(1.7rem,3.4vw,2.3rem);letter-spacing:-.02em}
.book-hero p{margin:0 0 18px;color:var(--muted);font-size:15px;max-width:600px;line-height:1.75}
.book-meta{display:flex;flex-wrap:wrap;gap:10px;align-items:center}
.mini{font-size:12.5px;color:var(--muted);border:1px solid var(--line);padding:4px 10px;border-radius:99px;background:var(--card)}
.mini:hover{color:var(--accent);border-color:var(--accent)}
.index-main{max-width:980px;margin:0 auto;padding:26px 22px 40px}
.index-tools{display:flex;gap:14px;align-items:center;margin-bottom:8px}
.hint{font-size:12.5px;color:var(--muted)}
.chapter-list{list-style:none;margin:10px 0 0;padding:0;border-top:1px solid var(--line)}
.chapter-list a{display:flex;gap:16px;padding:12px 10px;border-bottom:1px solid var(--line);align-items:baseline;transition:.14s}
.chapter-list a:hover{background:var(--bg-2);padding-left:16px}
.chapter-list .num{flex:0 0 46px;text-align:right;font-size:12.5px;color:var(--muted);font-variant-numeric:tabular-nums}
.chapter-list .ttl{font-size:14.5px;color:var(--fg-2);line-height:1.55}
.chapter-list a:hover .ttl{color:var(--accent-2)}
.empty{font-size:14px;color:var(--muted);text-align:center;padding:40px 0}

@media (max-width:1024px){
  .shell{grid-template-columns:1fr}
  .side{position:fixed;top:0;left:0;bottom:0;width:86vw;max-width:330px;height:100vh;z-index:70;
    transform:translateX(-102%);transition:transform .25s ease;box-shadow:0 0 40px rgba(0,0,0,.25);padding-top:18px}
  body.drawer-open .side{transform:none}
  body.drawer-open .scrim{display:block;position:fixed;inset:0;background:rgba(0,0,0,.35);z-index:65}
  .only-mobile{display:inline-grid}
  .crumbs{display:none}
  .content{padding:24px 20px 60px}
  .cards,.notes{grid-template-columns:1fr}
  .pager{grid-template-columns:1fr}
  .hero{padding:44px 0 20px}
}
@media (max-width:560px){
  .stats{gap:22px}
  .stats b{font-size:1.25rem}
  .pg.next{text-align:left}
}
`;

/* ---------------- 前端脚本 ---------------- */

const JS = `(function(){
  var root=document.documentElement;
  var store={get:function(k){try{return localStorage.getItem(k)}catch(e){return null}},
             set:function(k,v){try{localStorage.setItem(k,v)}catch(e){}}};

  // 主题
  var tb=document.getElementById('themeBtn');
  if(tb){tb.addEventListener('click',function(){
    var next=root.getAttribute('data-theme')==='dark'?'light':'dark';
    root.setAttribute('data-theme',next);store.set('ammh-theme',next);
  });}

  // 字号
  var sizes=[15,16,17,18,19,20];
  function setFs(v){v=Math.min(20,Math.max(15,v));root.style.setProperty('--fs',v+'px');store.set('ammh-fs',v+'px');
    document.dispatchEvent(new CustomEvent('fschange',{detail:v}));}
  function curFs(){return parseInt(store.get('ammh-fs')||'17',10)||17;}
  var d=document.getElementById('fsDown'),u=document.getElementById('fsUp');
  if(d)d.addEventListener('click',function(){setFs(curFs()-1)});
  if(u)u.addEventListener('click',function(){setFs(curFs()+1)});

  // 阅读进度
  var bar=document.getElementById('progress');
  if(bar){
    var tick=function(){
      var h=document.documentElement.scrollHeight-window.innerHeight;
      var p=h>0?Math.min(1,window.scrollY/h):0;
      bar.style.transform='scaleX('+p+')';
    };
    window.addEventListener('scroll',tick,{passive:true});window.addEventListener('resize',tick);tick();
  }

  // 抽屉
  var db=document.getElementById('drawerBtn'),scrim=document.getElementById('scrim');
  if(db)db.addEventListener('click',function(){document.body.classList.toggle('drawer-open')});
  if(scrim)scrim.addEventListener('click',function(){document.body.classList.remove('drawer-open')});
  document.addEventListener('keydown',function(e){if(e.key==='Escape')document.body.classList.remove('drawer-open')});

  // 侧边目录
  var toc=document.getElementById('toc');
  var slug=document.body.getAttribute('data-slug');
  if(toc&&slug){
    var current=location.pathname.split('/').pop()||'';
    fetch('list.json').then(function(r){return r.json()}).then(function(data){
      var frag=document.createDocumentFragment();
      data.items.forEach(function(it){
        var li=document.createElement('li');
        if(it[2]===current)li.className='on';
        var a=document.createElement('a');
        a.href=it[2];
        var n=document.createElement('span');n.className='n';n.textContent=it[0];
        var t=document.createElement('span');t.textContent=it[1];
        a.appendChild(n);a.appendChild(t);li.appendChild(a);frag.appendChild(li);
      });
      toc.appendChild(frag);
      var on=toc.querySelector('li.on');
      if(on)on.scrollIntoView({block:'center'});
      var f=document.getElementById('tocFilter');
      if(f)f.addEventListener('input',function(){
        var q=f.value.trim().toLowerCase();
        Array.prototype.forEach.call(toc.children,function(li){
          li.style.display=!q||li.textContent.toLowerCase().indexOf(q)>-1?'':'none';
        });
      });
    }).catch(function(){});
  }

  // 目录页筛选
  var lf=document.getElementById('listFilter');
  if(lf){
    var list=document.getElementById('chapterList'),empty=document.getElementById('listEmpty'),count=document.getElementById('listCount');
    var total=list.children.length;
    if(count)count.textContent=total+' 章';
    lf.addEventListener('input',function(){
      var q=lf.value.trim().toLowerCase(),shown=0;
      Array.prototype.forEach.call(list.children,function(li){
        var hit=!q||li.textContent.toLowerCase().indexOf(q)>-1;
        li.style.display=hit?'':'none';if(hit)shown++;
      });
      if(empty)empty.hidden=shown>0;
      if(count)count.textContent=shown+' / '+total;
    });
  }

  // 首页搜索 + 继续阅读
  var si=document.getElementById('searchInput');
  if(si){
    var box=document.getElementById('searchResults'),data=null,loading=false;
    var load=function(){
      if(data||loading)return;
      loading=true;
      fetch('data/search.json').then(function(r){return r.json()}).then(function(d){data=d;render(si.value)});
    };
    var labels={};
    var render=function(q){
      if(!data)return;
      q=(q||'').trim().toLowerCase();
      if(!q){box.classList.remove('show');box.innerHTML='';return;}
      data.items.forEach(function(it){if(!labels[it.s])labels[it.s]=(data.books.find(function(b){return b.slug===it.s})||{}).title||''});
      var hits=data.items.filter(function(it){return (it.t+' '+it.n).toLowerCase().indexOf(q)>-1}).slice(0,24);
      box.innerHTML=hits.length?hits.map(function(it){
        return '<a class="sr-item" href="'+it.s+'/'+it.f+'"><span class="b">'+labels[it.s]+'</span><span class="t">'+it.t+'</span></a>';
      }).join(''):'<div class="sr-empty">没有匹配的章节</div>';
      box.classList.add('show');
    };
    si.addEventListener('focus',load);
    si.addEventListener('input',function(){if(data)render(si.value);else{load();}});
    document.addEventListener('click',function(e){if(!box.contains(e.target)&&e.target!==si)box.classList.remove('show')});
    document.addEventListener('keydown',function(e){if(e.key==='Escape')box.classList.remove('show')});
  }

  var cont=document.getElementById('continue');
  if(cont){
    var last=store.get('ammh-last');
    if(last){
      try{
        var o=JSON.parse(last);
        cont.hidden=false;
        cont.innerHTML='<a href="'+o.u+'"><span>继续上次阅读</span><small>'+o.t+'</small><span>→</span></a>';
      }catch(e){}
    }
  }
  // 记录最后阅读章节
  if(document.body.classList.contains('is-chapter')){
    var h1=document.querySelector('.ch-head h1');
    if(h1){store.set('ammh-last',JSON.stringify({u:location.pathname.split('/').slice(-2).join('/'),t:h1.textContent.trim()}));}
  }
})();
`;

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
