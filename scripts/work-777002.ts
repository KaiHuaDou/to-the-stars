import { AO3_ORIGIN, cleanChapterNotes } from './ao3.ts'
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'

/** To the Stars（AO3 777002）专属解析与落盘布局 */

export const WORK_ID = '777002'
export const WORK_URL = new URL(`/works/${WORK_ID}`, AO3_ORIGIN)

// 关闭项均为转换产物或作者排版风格
export const lintConfig = {
  default: true,
  MD013: false, // 正文段落长
  MD027: false, // blockquote 续行空格来自转换器
  MD028: false, // blockquote 间空行来自转换器
  MD034: false, // 正文裸链接
  MD036: false, // 整段强调为作者排版
  MD007: false, // 嵌套列表缩进来自转换器
  MD045: false, // 图片可能缺少 alt
}

/** 章节标题转为 ### 标题；卷首章前插入 ## Volume 标题 */
export function shapeConvertedText(text: string): string {
  return text
    .replace(/^Chapter \d+: .*$/gm, (line: string) => {
      const mt = /^(?<chap>Chapter \d+: .+?)(?: \(Volume (?<vol>[IVX]+): (?<name>[^)]+)\))?$/.exec(line)
      if (!mt) {
        return line
      }
      const head = mt.groups?.vol ? `## Volume ${mt.groups.vol}: ${mt.groups.name}\n\n` : ''
      return `${head}### ${mt.groups?.chap}`
    })
    // 清理行尾空白（含 NBSP）并压缩空行
    .replace(/[^\S\n]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
}

interface ParsedChapter {
  no: number
  title: string
  body: string
}

interface ParsedVolume {
  roman: string
  title: string
  epigraph?: string
  chapters: ParsedChapter[]
}

interface ParsedSource {
  intro: string
  volumes: ParsedVolume[]
}

const VOLUME_PAGE_TITLE = /^Volume\s+[IVXLCⅠ-Ⅻ]+:\s+/
// 卷首页块内忽略空行与引用内分隔线
const DROP_PAGE_LINE = /^(?:>\s*)?$|^>\s*-{3,}$/

/** 提取卷首页题词与正文；卷标题由 readme 承载，不返回 */
function takeVolumePage(body: string): { epigraph?: string; chapterBody: string } | undefined {
  const lines = body.split('\n')
  const headAt = lines.findIndex((line) => line.trim() !== '')
  const isVolumeHead = headAt !== -1 && VOLUME_PAGE_TITLE.test(lines[headAt].replace(/^>\s*/, ''))
  const hrAt = isVolumeHead ? lines.indexOf('---', headAt) : -1
  if (hrAt === -1) {
    return undefined
  }
  const block = lines.slice(headAt + 1, hrAt)
  const firstReal = block.findIndex((line) => !DROP_PAGE_LINE.test(line))
  const lastReal = block.findLastIndex((line) => !DROP_PAGE_LINE.test(line))
  return {
    epigraph: firstReal === -1 ? undefined : block.slice(firstReal, lastReal + 1).join('\n'),
    chapterBody: lines
      .slice(hrAt + 1)
      .join('\n')
      .replace(/^\n+|\n+$/g, ''),
  }
}

/** 将卷首章的卷首页移至卷题词 */
function splitVolumePage(volume: ParsedVolume): void {
  const [first] = volume.chapters
  if (!first) {
    return
  }
  const page = takeVolumePage(first.body)
  if (!page) {
    return
  }
  first.body = page.chapterBody
  volume.epigraph = page.epigraph
}

function romanToInt(roman: string): number {
  // eslint-disable-next-line eslint/id-length -- 键为罗马数字本身，单字符无法改名
  const values: Record<string, number> = { I: 1, V: 5, X: 10, L: 50, C: 100 }
  let result = 0
  for (let at = 0; at < roman.length; at++) {
    const cur = values[roman[at]] ?? 0
    const next = values[roman[at + 1]] ?? 0
    result += cur < next ? -cur : cur
  }
  return result
}

function slugify(title: string): string {
  return title
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '-')
    .replaceAll(/^-+|-+$/g, '')
}

interface VolumeAssets {
  byAlt: Map<string, string>
  names: string[]
}

const assetsCache = new Map<string, VolumeAssets>()

// 英文原文与中文资源文件名的拼写差异
const IMAGE_SLUG_ALIASES: Record<string, string> = {
  'kyouko-mami-and-homura-look-out-over-desolate-darmland': 'kyouko-mami-and-homura-over-desolate-farmland',
}

function loadVolumeAssets(dir: string): VolumeAssets | undefined {
  const cached = assetsCache.get(dir)
  if (cached !== undefined) {
    return cached
  }
  const chapterDir = path.resolve(`books/${dir}`)
  let names: string[] = []
  try {
    names = readdirSync(path.join(chapterDir, 'assets'))
  } catch {
    return undefined
  }
  const byAlt = new Map<string, string>()
  for (const file of readdirSync(chapterDir).filter((it) => it.endsWith('.md'))) {
    const text = readFileSync(path.join(chapterDir, file), 'utf8')
    for (const mt of text.matchAll(/!\[(?<alt>[^\]]*)\]\(\.\/assets\/(?<name>[^)]+)\)/g)) {
      const alt = mt.groups?.alt
      const name = mt.groups?.name
      if (alt !== undefined && name !== undefined) {
        byAlt.set(alt, name)
      }
    }
  }
  const assets = { byAlt, names }
  assetsCache.set(dir, assets)
  return assets
}

function findAssetByAlt(alt: string, assets: VolumeAssets): string | undefined {
  const direct = assets.byAlt.get(alt)
  if (direct !== undefined) {
    return direct
  }
  const cleaned = alt
    .replace(/\s*\(by [^)]*\)/i, '')
    .replace(/\s+https?:\/\/\S+/g, '')
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '-')
    .replaceAll(/^-+|-+$/g, '')
  const target = IMAGE_SLUG_ALIASES[cleaned] ?? cleaned
  return assets.names.find((name) => path.parse(name).name === target)
}

/** 英文原文插图改用中文本地 assets，离线可读且与中文版一致 */
export function localizeImages(content: string, dir: string): string {
  const assets = loadVolumeAssets(dir)
  if (assets === undefined) {
    return content
  }
  return content.replace(/!\[(?<alt>[^\]]*)\]\(https:\/\/img\.booru\.org\/[^)]+\)/g, (match, alt: string) => {
    const name = findAssetByAlt(alt, assets)
    return name === undefined ? match : `![${alt}](../../books/${dir}/assets/${name})`
  })
}

/** 按卷/章标记切分文本；首个卷标记前归 intro。入参可为原始转换文本或已标题化文本 */
export function parseChapters(content: string): ParsedSource {
  const intro: string[] = []
  const volumes: ParsedVolume[] = []
  let volume: ParsedVolume | undefined = undefined
  let chapter: ParsedChapter | undefined = undefined
  let body: string[] = []
  const flush = (): void => {
    if (chapter) {
      chapter.body = body.join('\n').replace(/^\n+|\n+$/g, '')
      body = []
    }
  }
  for (const line of shapeConvertedText(content).split('\n')) {
    const vol = /^## Volume (?<roman>[IVXLC]+): (?<title>.+)$/.exec(line)?.groups
    const chap = vol === undefined ? /^### Chapter (?<no>\d+): (?<title>.+)$/.exec(line)?.groups : undefined
    if (vol !== undefined) {
      flush()
      chapter = undefined
      volume = { roman: vol.roman, title: vol.title, chapters: [] }
      volumes.push(volume)
    } else if (chap !== undefined) {
      flush()
      chapter = { no: Number(chap.no), title: chap.title, body: '' }
      volume?.chapters.push(chapter)
    } else if (volume === undefined) {
      intro.push(line)
    } else {
      body.push(line)
    }
  }
  flush()
  for (const vol of volumes) {
    for (const chap of vol.chapters) {
      chap.body = cleanChapterNotes(chap.body)
    }
    splitVolumePage(vol)
  }
  return { intro: intro.join('\n').replace(/^\n+|\n+$/g, ''), volumes }
}

/** 生成期望文件树：readme.md、NN/readme.md、NN/NNN-slug.md。
 *  章节按编号命名；slug 仅在新建时取自标题，避免后续改名 */
export function buildFileTree(parsed: ParsedSource, existingPaths: Iterable<string>): Map<string, string> {
  const expected = new Map<string, string>()
  const home = `# To the Stars\n\n${parsed.intro.replace(/^To the Stars\n\n/, '')}\n\n> Autogenerated by scripts/update-source.ts - DO NOT EDIT!\n> Content retrieved from ${WORK_URL.href}\n> For the Chinese translation, switch the site language.\n`
  expected.set('readme.md', home)
  const existing = [...existingPaths]
  for (const vol of parsed.volumes) {
    const dir = String(romanToInt(vol.roman)).padStart(2, '0')
    expected.set(
      `${dir}/readme.md`,
      `# Volume ${vol.roman}: ${vol.title}${vol.epigraph ? `\n\n${localizeImages(vol.epigraph, dir)}` : ''}\n`,
    )
    for (const chapter of vol.chapters) {
      const prefix = `${String(chapter.no).padStart(3, '0')}-`
      const prev = existing.find((rel) => rel.startsWith(`${dir}/${prefix}`))
      const name = prev ? prev.slice(dir.length + 1) : `${prefix}${slugify(chapter.title)}.md`
      expected.set(
        `${dir}/${name}`,
        `# Chapter ${chapter.no}: ${chapter.title}\n\n${localizeImages(chapter.body, dir)}\n`,
      )
    }
  }
  return expected
}
