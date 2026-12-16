import type { Element, ElementContent, Root, RootContent } from 'hast'
import { fromHtml } from 'hast-util-from-html'
import { gfmStrikethroughToMarkdown } from 'mdast-util-gfm-strikethrough'
import { gfmTableToMarkdown } from 'mdast-util-gfm-table'
import { toMarkdown } from 'mdast-util-to-markdown'
import { toMdast } from 'hast-util-to-mdast'

/** 首页固定为 readme.md，作为目录入口 */
export const README_TITLE = 'Main Page'

// 仅用于站点交互的节点：编辑链接、引用回跳、页内目录
const DROP_CLASSES = ['mw-editsection', 'mw-empty-elt', 'mw-cite-backlink', 'toc']
const DROP_TAGS = new Set(['input', 'script', 'style'])
const HEADING_TAGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6'])

function absolutize(url: string, baseUrl: string): string {
  return url.startsWith('//') ? `https:${url}` : new URL(url, baseUrl).href
}

function hasClass(node: RootContent, name: string): boolean {
  if (node.type !== 'element') {
    return false
  }
  const { className } = node.properties
  return Array.isArray(className) && className.some((it) => it === name)
}

/** 节点首尾的空文本或 <br> */
function isEdgeJunk(it: ElementContent | undefined): boolean {
  return (
    it !== undefined &&
    ((it.type === 'element' && it.tagName === 'br') || (it.type === 'text' && it.value.trim() === ''))
  )
}

/** 去除节点首尾空白文本与 <br>，避免链接文本尾空格与表格内多余空格 */
export function trimEdges(node: Element): void {
  while (node.children.length > 0 && isEdgeJunk(node.children.at(0))) {
    node.children.shift()
  }
  while (node.children.length > 0 && isEdgeJunk(node.children.at(-1))) {
    node.children.pop()
  }
  const first = node.children.at(0)
  if (first?.type === 'text') {
    first.value = first.value.replace(/^\s+/, '')
  }
  const last = node.children.at(-1)
  if (last?.type === 'text') {
    last.value = last.value.replace(/\s+$/, '')
  }
}

/** 清洗 hast：删除 UI 节点，红链与页内锚点去链接，补全资源地址 */
export function cleanNode(node: RootContent, baseUrl: string): RootContent[] {
  if (node.type === 'comment' || node.type === 'doctype') {
    return [] // 丢弃注释
  }
  if (node.type !== 'element') {
    return [node]
  }
  if (DROP_TAGS.has(node.tagName) || DROP_CLASSES.some((it) => hasClass(node, it))) {
    return []
  }
  // 过滤展开子节点中的 doctype，满足 Element 子节点类型
  node.children = node.children
    .flatMap((it) => cleanNode(it, baseUrl))
    .filter((it): it is ElementContent => it.type !== 'doctype')
  const { properties } = node
  delete properties.title // title 属性会序列化为链接标题，移除
  if (typeof properties.src === 'string') {
    properties.src = absolutize(properties.src, baseUrl)
  }
  if (node.tagName === 'a') {
    const href = typeof properties.href === 'string' ? properties.href : undefined
    // 以下链接保留文本：自链接、页内锚点、红链、File: 图片链接
    if (
      href === undefined ||
      href.startsWith('#') ||
      hasClass(node, 'new') ||
      hasClass(node, 'mw-selflink') ||
      hasClass(node, 'mw-file-description')
    ) {
      return node.children
    }
    properties.href = absolutize(href, baseUrl)
  }
  // 清理表格单元格与链接文本边缘空白
  if (node.tagName === 'td' || node.tagName === 'th' || node.tagName === 'a') {
    trimEdges(node)
  }
  return [node]
}

/** 将页面最外层小节调整为 h2：含 h1 时下沉，否则整体上提；避免与文件标题冲突及标题跨级 */
export function headingShift(tree: Root): number {
  let min = 7
  const walk = (node: Root | Element): void => {
    if (node.type === 'element' && HEADING_TAGS.has(node.tagName)) {
      min = Math.min(min, Number(node.tagName.slice(1)))
    }
    for (const child of node.children) {
      if (child.type === 'element') {
        walk(child)
      }
    }
  }
  walk(tree)
  return min < 7 ? 2 - min : 0
}

export function applyHeadingShift(tree: Root, shift: number): void {
  const walk = (node: Root | Element): void => {
    if (node.type === 'element' && HEADING_TAGS.has(node.tagName)) {
      node.tagName = `h${Math.min(Number(node.tagName.slice(1)) + shift, 6)}`
    }
    for (const child of node.children) {
      if (child.type === 'element') {
        walk(child)
      }
    }
  }
  walk(tree)
}

/** 页面 HTML 转 markdown 文档，保留原有结构 */
export function htmlToMarkdown(title: string, html: string, baseUrl: string): string {
  const tree: Root = fromHtml(html, { fragment: true })
  tree.children = tree.children.flatMap((it) => cleanNode(it, baseUrl))
  applyHeadingShift(tree, headingShift(tree))
  const markdown = toMarkdown(toMdast(tree), {
    bullet: '-',
    emphasis: '*',
    strong: '*',
    extensions: [
      // 不填充单元格、不对齐列宽，保证 diff 稳定
      gfmTableToMarkdown({ tableCellPadding: false, tablePipeAlign: false }),
      gfmStrikethroughToMarkdown(),
    ],
  })
  const body = markdown.replace(/[^\S\n]+$/gm, '').replace(/^\n+|\n+$/g, '')
  // 空正文只保留文件标题，避免尾部空行
  return body ? `# ${title}\n\n${body}\n` : `# ${title}\n`
}

/** 页面标题转小写 kebab slug；首页固定为 readme */
export function wikiSlug(title: string): string {
  if (title === README_TITLE) {
    return 'readme'
  }
  return title
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '-')
    .replaceAll(/^-+|-+$/g, '')
}

export function wikiFileName(title: string): string {
  return `${wikiSlug(title)}.md`
}
