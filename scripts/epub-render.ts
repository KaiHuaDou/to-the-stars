import path from 'node:path'
import { readFileSync } from 'node:fs'
import remarkBreaks from 'remark-breaks'
import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import remarkRehype from 'remark-rehype'
import { toHtml } from 'hast-util-to-html'
import { unified } from 'unified'

interface MdNode {
  type: string
  url?: string
  value?: string
  depth?: number
  children?: MdNode[]
}

interface HastNode {
  type: string
  properties?: Record<string, unknown>
  children?: HastNode[]
}

export interface Chapter {
  /** Text/<id>.xhtml 文件名与 XML NCName id */
  id: string
  title: string
  html: string
}

export interface MediaFile {
  /** Media 文件名，含扩展名 */
  name: string
  buffer: Buffer
}

export interface EpubSpec {
  id: string
  title: string
  output: string
  language: string
  files: string[]
  cover: Buffer
}

export interface RenderedBook {
  spine: Chapter[]
  chapters: Chapter[]
  media: MediaFile[]
}

interface RenderContext {
  /** 章节文件名 → 章节 id，用于目录内互链 */
  chaptersByPath: Map<string, string>
  /** 图片绝对路径 → Media 文件，按首次出现排序 */
  mediaByPath: Map<string, MediaFile>
}

const processor = unified().use(remarkParse).use(remarkGfm).use(remarkBreaks).use(remarkRehype)

function visit(node: MdNode, fn: (node: MdNode) => void): void {
  fn(node)
  for (const child of node.children ?? []) {
    visit(child, fn)
  }
}

function nodeText(node: MdNode): string {
  let text = ''
  visit(node, (it) => {
    if (it.type === 'text') {
      text += it.value ?? ''
    }
  })
  return text
}

/** 章节内 image/link 节点列表 */
function inlineNodes(mdast: MdNode): MdNode[] {
  const result: MdNode[] = []
  visit(mdast, (it) => {
    if (it.type === 'image' || it.type === 'link') {
      result.push(it)
    }
  })
  return result
}

function compareString(left: string, right: string): number {
  if (left < right) {
    return -1
  }
  if (left > right) {
    return 1
  }
  return 0
}

/** 目录内排序：readme.md 置顶，其余按文件名升序 */
function sortChapterFiles(files: string[]): string[] {
  const home = files.find((it) => it.toLowerCase() === 'readme.md')
  const chapters = files.filter((it) => it !== home).sort(compareString)
  return home ? [home, ...chapters] : chapters
}

/** 章节 id：readme.md 为 chap-000；其余取数字前缀，无前缀时清洗文件名 */
function chapterId(file: string): string {
  if (file.toLowerCase() === 'readme.md') {
    return 'chap-000'
  }
  const num = /^(?<num>\d+)/.exec(file)
  if (num?.groups?.num) {
    return `chap-${num.groups.num}`
  }
  const slug = file.replace(/\.md$/i, '').replaceAll(/[^A-Za-z0-9_-]/g, '-')
  return `chap-${slug}`
}

function findTitle(mdast: MdNode, fallback: string): string {
  const heading = mdast.children?.find((it) => it.type === 'heading' && it.depth === 1)
  return heading ? nodeText(heading).trim() || fallback : fallback
}

function rewriteImage(node: MdNode, abs: string, ctx: RenderContext): void {
  let media = ctx.mediaByPath.get(abs)
  if (!media) {
    const name = `img-${String(ctx.mediaByPath.size + 1).padStart(3, '0')}${path.extname(abs).toLowerCase()}`
    media = { name, buffer: readFileSync(abs) }
    ctx.mediaByPath.set(abs, media)
  }
  node.url = `../Media/${media.name}`
}

function rewriteContentLink(node: MdNode, abs: string, ctx: RenderContext): void {
  if (!node.url?.toLowerCase().endsWith('.md')) {
    return
  }
  const target = ctx.chaptersByPath.get(path.basename(abs))
  if (target) {
    node.url = `./${target}.xhtml`
  }
}

/** 收集图片为 Media/img-NNN 并改写引用；章节链接改为 ./chap-NNN.xhtml */
function rewriteLinks(mdast: MdNode, absFile: string, ctx: RenderContext): void {
  for (const node of inlineNodes(mdast)) {
    const url = node.url ?? ''
    if (/^[./]/.test(url)) {
      const abs = path.resolve(path.dirname(absFile), url)
      if (node.type === 'image') {
        rewriteImage(node, abs, ctx)
      } else {
        rewriteContentLink(node, abs, ctx)
      }
    }
  }
}

/** 布尔属性 true 转为空串，输出合法 XHTML */
function fixBooleanAttributes(node: HastNode): void {
  const props = node.properties
  if (props) {
    for (const key of Object.keys(props)) {
      if (props[key] === true) {
        props[key] = ''
      }
    }
  }
  for (const child of node.children ?? []) {
    fixBooleanAttributes(child)
  }
}

function renderChapter(absFile: string, id: string, ctx: RenderContext): Chapter {
  const mdast = processor.parse(readFileSync(absFile, 'utf8'))
  const fallback = path.basename(absFile, path.extname(absFile))
  const title = findTitle(mdast, fallback)
  rewriteLinks(mdast, absFile, ctx)
  const hast = processor.runSync(mdast)
  fixBooleanAttributes(hast)
  const html = toHtml(hast, { closeSelfClosing: true })
  return { id, title, html }
}

export function renderChapters(spec: EpubSpec): RenderedBook {
  const ids = spec.files.map((file) => chapterId(path.basename(file)))
  const ctx: RenderContext = {
    chaptersByPath: new Map(spec.files.map((file, index) => [path.basename(file), ids[index]])),
    mediaByPath: new Map(),
  }
  const chapters = spec.files.map((file, index) => renderChapter(file, ids[index], ctx))
  const media: MediaFile[] = [{ name: 'cover.png', buffer: spec.cover }, ...ctx.mediaByPath.values()]
  const spine: Chapter[] = [{ id: 'cover', title: 'cover', html: '' }, ...chapters]
  return { spine, chapters, media }
}

export { sortChapterFiles }
