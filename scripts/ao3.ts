import { CookieJar } from 'tough-cookie'
import { HttpsProxyAgent } from 'hpagent'
// @ts-expect-error html-to-text 缺少类型声明
import { convert } from 'html-to-text'
import { findAll } from 'domutils'
import got from 'got'
import { parseDocument } from 'htmlparser2'

export const AO3_HOST = 'archiveofourown.org'
export const AO3_ORIGIN = `https://${AO3_HOST}`

export function workIdOf(workUrl: URL): string {
  const match = /^\/works\/(?<id>\d+)(?:\/|$)/.exec(workUrl.pathname)
  if (!match?.groups?.id) {
    throw new Error(`Not an AO3 work URL: ${workUrl.href}`)
  }
  return match.groups.id
}

/** 作品 URL 或 ID 归一化为工作页 URL */
export function parseWorkRef(ref: string): URL {
  const trimmed = ref.trim()
  if (/^\d+$/.test(trimmed)) {
    return new URL(`/works/${trimmed}`, AO3_ORIGIN)
  }
  const raw = /^[a-z][\w+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
  const url = URL.parse(raw)
  if (url === null || (url.hostname !== AO3_HOST && url.hostname !== `www.${AO3_HOST}`)) {
    throw new Error(`Invalid AO3 work URL or ID: ${ref}`)
  }
  return new URL(`/works/${workIdOf(url)}`, AO3_ORIGIN)
}

// got 不读取代理环境变量，手动接入；NO_PROXY 命中时直连
function resolveProxy(proxyOverride?: string): string | undefined {
  if (proxyOverride) {
    return proxyOverride
  }
  const proxyUrl =
    process.env.HTTPS_PROXY ?? process.env.https_proxy ?? process.env.HTTP_PROXY ?? process.env.http_proxy
  if (!proxyUrl) {
    return undefined
  }
  const noProxyList = (process.env.NO_PROXY ?? process.env.no_proxy ?? '').toLowerCase()
  const noProxyHit = noProxyList.split(',').some((it) => {
    const pattern = it.trim()
    return (
      pattern === '*' || AO3_HOST === pattern || AO3_HOST.endsWith(pattern.startsWith('.') ? pattern : `.${pattern}`)
    )
  })
  return noProxyHit ? undefined : proxyUrl
}

export type Ao3Http = typeof got

export function createAo3Http(proxyOverride?: string): Ao3Http {
  const activeProxy = resolveProxy(proxyOverride)
  const http = got.extend({
    cookieJar: new CookieJar(), // 保存 Cloudflare cookie
    // 代理隧道仅支持 HTTP/1.1，使用代理时关闭 HTTP/2
    http2: !activeProxy,
    retry: {
      limit: 10,
      // 额外重试 525（Cloudflare SSL 握手失败）
      statusCodes: [408, 413, 429, 500, 502, 503, 504, 521, 522, 524, 525],
      backoffLimit: 15_000,
    },
    timeout: { request: 300_000 },
    headers: { 'accept-language': 'en-US,en;q=0.7' },
    ...(activeProxy && { agent: { https: new HttpsProxyAgent({ proxy: activeProxy }) } }),
  })
  if (activeProxy) {
    console.log('Proxy enabled:', activeProxy)
  }
  return http
}

export interface DownloadLink {
  url: URL
  updatedAt: Date
}

export async function resolveDownloadLink(http: Ao3Http, workUrl: URL): Promise<DownloadLink> {
  const html = await http.get(workUrl, { headers: { accept: 'text/html' } }).text()
  const document = parseDocument(html, { decodeEntities: false, lowerCaseTags: true })
  const actionsEl = findAll((el) => el.name === 'ul' && /\bactions\b/.test(el.attribs.class ?? ''), document)
  const linkEls = findAll((el) => el.name === 'a' && 'href' in el.attribs, actionsEl)
  for (const linkEl of linkEls) {
    const { href } = linkEl.attribs
    const match = /\/downloads\/\d+\/[^/?#]+?\.html/i.exec(href)
    if (match) {
      const url = new URL(href, workUrl)
      const updatedAtParam = url.searchParams.get('updated_at')
      if (!updatedAtParam?.match(/^\d+$/)) {
        throw new Error(`Missing 'updated_at' in download url: ${url.href}`)
      }
      return { url, updatedAt: new Date(Number(updatedAtParam) * 1000) }
    }
  }
  throw new Error(`Download link not found on ${workUrl.href}`)
}

export async function downloadWorkHtml(http: Ao3Http, workUrl: URL, downloadUrl: URL): Promise<string> {
  return http.get(downloadUrl, { headers: { accept: 'text/html', referer: workUrl.href } }).text()
}

/** AO3 HTML 转 markdown 文本 */
export function convertHtmlToText(html: string, baseUrl: URL): string {
  // 清理强调标签内侧空白与空标签；markdown 强调语法不接受内侧空格
  const cleanHtml = html
    .replace(/<(?<tag>em|i|strong|b)>\s+/g, '<$<tag>>')
    .replace(/\s+<\/(?<tag>em|i|strong|b)>/g, '</$<tag>>')
    .replace(/<(?<tag>em|i|strong|b)><\/\k<tag>>/g, '')
  return convert(cleanHtml, {
    baseElements: { selectors: ['h1', '.byline', '.userstuff'], orderBy: 'occurrence' },
    wordwrap: false,
    formatters: {
      // 图片转为 markdown 外链；相对地址按下载页 URL 解析
      // html-to-text 无类型声明，按用到的结构最小标注
      imageLink: (
        elem: { attribs: Record<string, string | undefined> },
        _walk: unknown,
        builder: { addInline: (text: string) => void },
      ) => {
        const { src } = elem.attribs
        if (!src) {
          return
        }
        const alt = elem.attribs.alt ?? ''
        builder.addInline(`![${alt}](${new URL(src, baseUrl).href})`)
      },
    },
    selectors: [
      { selector: 'a', options: { ignoreHref: true } },
      { selector: 'img', format: 'imageLink' },
      { selector: 'hr', options: { length: 3 } },
      { selector: 'ul', options: { itemPrefix: '- ' } },
      // 行内强调还原为 markdown 语法
      { selector: 'em', format: 'inlineSurround', options: { prefix: '*', suffix: '*' } },
      { selector: 'i', format: 'inlineSurround', options: { prefix: '*', suffix: '*' } },
      { selector: 'strong', format: 'inlineSurround', options: { prefix: '**', suffix: '**' } },
      { selector: 'b', format: 'inlineSurround', options: { prefix: '**', suffix: '**' } },
      { selector: 'h1', options: { uppercase: false } },
      { selector: 'h2', options: { uppercase: false } },
      { selector: 'h3', options: { uppercase: false } },
      { selector: 'h4', options: { uppercase: false } },
      { selector: 'h5', options: { uppercase: false } },
      { selector: 'h6', options: { uppercase: false } },
    ],
  })
}

const CHAPTER_NOTES = /^Chapter (?:End )?Notes$/
const EMPTY_HINT = /^See the end of the chapter(?: for notes)?$/

/** Chapter Notes/End Notes 转为二级标题；仅含跳转提示时整节剔除 */
export function cleanChapterNotes(body: string): string {
  const lines = body.split('\n')
  const out: string[] = []
  for (let at = 0; at < lines.length; at++) {
    const line = lines[at]
    if (EMPTY_HINT.test(line)) {
      // 丢弃孤立提示行
    } else if (CHAPTER_NOTES.test(line)) {
      let hint = at + 1
      while (hint < lines.length && lines[hint].trim() === '') {
        hint++
      }
      if (hint < lines.length && EMPTY_HINT.test(lines[hint])) {
        at = hint // 跳过整个空提示块
      } else {
        out.push(`## ${line}`)
      }
    } else {
      out.push(line)
    }
  }
  return out
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^\n+|\n+$/g, '')
}
