import { type ContentData, type SiteConfig, createContentLoader } from 'vitepress'
import { Feed } from 'feed'
import { parse } from 'node-html-parser'
import path from 'node:path'
import { writeFile } from 'node:fs/promises'

// 在 transformHtml 中收集构建产物 html，供 buildEnd 生成 RSS 时把正文图片重写为绝对地址
const htmlMap: Record<string, string> = {}

export function collectHtml(code: string, id: string): void {
  if (!/[\\/]404\.html$/.test(id)) {
    htmlMap[id] = code
  }
}

function getAbsPath(outDir: string, rel: string): string {
  if (rel.endsWith('.html')) {
    return path.join(outDir, rel)
  }
  if (rel.endsWith('/')) {
    return path.join(outDir, rel, 'index.html')
  }
  return rel
}

async function cleanHtml(html: string, baseUrl: string): Promise<string | undefined> {
  const dom = parse(html).querySelector('main > .vp-doc > div')
  for (const img of dom?.querySelectorAll('img') ?? []) {
    const src = img.getAttribute('src')
    if (src) {
      img.setAttribute('src', new URL(src, baseUrl).toString())
    }
  }
  return dom?.innerHTML
}

/** 章节 md 无 frontmatter.title，与 mark-magic 一致地从第一个 h1 提取标题 */
function findTitle(html: string): string | undefined {
  const h1 = parse(html).querySelector('h1')
  return h1?.textContent.replace(/\u200b/g, '').trim()
}

function compareUrl(left: ContentData, right: ContentData): number {
  if (left.url < right.url) {
    return -1
  }
  if (left.url > right.url) {
    return 1
  }
  return 0
}

/** 单条 RSS 内容：正文去掉零宽字符，图片重写为绝对地址 */
async function rssItemHtml(siteConfig: SiteConfig, it: ContentData, hostname: string): Promise<string | undefined> {
  let html = it.html?.replaceAll('&ZeroWidthSpace;', '')
  if (it.html?.includes('<img')) {
    const raw = htmlMap[getAbsPath(siteConfig.outDir, it.url)]
    if (raw) {
      html = await cleanHtml(raw, path.posix.join(hostname, siteConfig.site.base))
      it.html = html
    }
  }
  return html
}

export async function generateRss(siteConfig: SiteConfig, hostname: string): Promise<void> {
  const feed = new Feed({
    id: hostname,
    title: siteConfig.site.title,
    description: siteConfig.site.description ?? '',
    copyright: 'Copyright © 2023 Hieronym, Inc. Built with feed.',
    link: hostname,
  })
  // RSS 仅收录中文译文（books/），英文原文 original/ 天然不在 glob 范围内
  const posts = await createContentLoader('books/**/*.md', {
    excerpt: true,
    render: true,
    globOptions: {
      ignore: ['**/99/**'],
    },
  }).load()
  // 排序副本而非原地排序：toSorted 依赖 ES2023 lib，oxlint 的类型检查不认 tsconfig 的 ESNext lib
  const latest = [...posts].sort(compareUrl).slice(posts.length - 10)
  for (const it of latest) {
    const html = await rssItemHtml(siteConfig, it, hostname)
    feed.addItem({
      title: it.frontmatter.title ?? findTitle(it.html ?? ''),
      id: `${hostname}${it.url}`,
      link: `${hostname}${it.url}`,
      content: html,
      date: it.frontmatter.date,
    })
  }
  await writeFile(path.join(siteConfig.outDir, 'rss.xml'), feed.rss2())
}
