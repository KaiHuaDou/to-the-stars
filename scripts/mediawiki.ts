import { CookieJar } from 'tough-cookie'
import { HttpsProxyAgent } from 'hpagent'
import got from 'got'

export type MediaWikiHttp = typeof got

export interface MediaWikiPage {
  title: string
  html: string
}

export interface RecentChange {
  rcid?: number
  timestamp: string
  title?: string
  type?: string
  logtype?: string
  logaction?: string
}

/** recentchanges 游标：时间戳与 rcid 组合，供增量逻辑定位改动 */
export interface RecentChangesCursor {
  timestamp: string
  rcid: number
}

export interface RecentChangesQuery {
  /** rcend 时间下界；默认按时间倒序，首条即最新 */
  end?: Date
  /** rcstart 时间上界 */
  start?: Date
  namespace?: number
  /** rctype，| 分隔，如 edit|new|log */
  types?: string
  /** rcprop，| 分隔 */
  props?: string
  limit?: number | 'max'
  /** 续页令牌（rccontinue）；由上一页 continueToken 返回 */
  continueToken?: string
}

export interface RecentChangesPage {
  changes: RecentChange[]
  /** 续页令牌（continue.rccontinue） */
  continueToken?: string
}

interface ApiResponse {
  error?: { code: string; info: string }
  query?: { allpages?: { title: string }[]; recentchanges?: RecentChange[] }
  continue?: { apcontinue?: string; rccontinue?: string }
  parse?: { title?: string; text: string }
}

// got 不读取代理环境变量，手动接入；NO_PROXY 命中时直连
export function createMediaWikiHttp(site: string): MediaWikiHttp {
  const proxyUrl =
    process.env.HTTPS_PROXY ?? process.env.https_proxy ?? process.env.HTTP_PROXY ?? process.env.http_proxy
  const noProxyList = (process.env.NO_PROXY ?? process.env.no_proxy ?? '').toLowerCase()
  const targetHost = new URL(site).hostname
  const noProxyHit = noProxyList.split(',').some((it) => {
    const pattern = it.trim()
    return (
      pattern === '*' ||
      targetHost === pattern ||
      targetHost.endsWith(pattern.startsWith('.') ? pattern : `.${pattern}`)
    )
  })
  const activeProxy = proxyUrl && !noProxyHit ? proxyUrl : undefined

  const http = got.extend({
    cookieJar: new CookieJar(),
    // 代理隧道仅支持 HTTP/1.1，使用代理时关闭 HTTP/2
    http2: !activeProxy,
    retry: {
      limit: 5,
      // 站点抖动与代理链路 TLS/连接重置错误
      statusCodes: [408, 429, 500, 502, 503, 504],
      errorCodes: ['ECANCELED', 'EPROTO', 'ECONNRESET', 'ETIMEDOUT', 'EAI_AGAIN', 'ENETUNREACH'],
      backoffLimit: 15_000,
    },
    timeout: { request: 120_000 },
    // 匿名 API 串行请求并附带 UA，遵守 MediaWiki 速率要求
    headers: { 'user-agent': 'to-the-stars-wiki-archive/1.0 (+https://github.com/liuli-moe/to-the-stars)' },
    ...(activeProxy && { agent: { https: new HttpsProxyAgent({ proxy: activeProxy }) } }),
  })
  if (activeProxy) {
    console.log('Proxy enabled:', activeProxy)
  }
  return http
}

/** 主命名空间非重定向页面标题；重定向页跳过 */
export async function listPageTitles(http: MediaWikiHttp, apiUrl: string): Promise<string[]> {
  const titles: string[] = []
  let apcontinue: string | undefined = undefined
  do {
    const searchParams: Record<string, string> = {
      action: 'query',
      list: 'allpages',
      apfilterredir: 'nonredirects',
      aplimit: 'max',
      format: 'json',
      formatversion: '2',
    }
    if (apcontinue) {
      searchParams.apcontinue = apcontinue
    }
    const res = await http.get(apiUrl, { searchParams }).json<ApiResponse>()
    titles.push(...(res.query?.allpages ?? []).map((it) => it.title))
    apcontinue = res.continue?.apcontinue
  } while (apcontinue)
  return titles
}

/** 页面渲染 HTML */
export async function fetchPageHtml(http: MediaWikiHttp, apiUrl: string, title: string): Promise<MediaWikiPage> {
  const res = await http
    .get(apiUrl, {
      searchParams: { action: 'parse', page: title, prop: 'text', format: 'json', formatversion: '2' },
    })
    .json<ApiResponse>()
  if (res.error) {
    throw new Error(`获取页面失败 ${title}: ${res.error.code} ${res.error.info}`)
  }
  if (!res.parse?.text) {
    throw new Error(`页面无渲染内容：${title}`)
  }
  return { title: res.parse.title ?? title, html: res.parse.text }
}

/** 单页 recentchanges 查询；继续翻页时在查询中带上 continueToken（rccontinue） */
export async function fetchRecentChangesPage(
  http: MediaWikiHttp,
  apiUrl: string,
  query: RecentChangesQuery = {},
): Promise<RecentChangesPage> {
  const searchParams: Record<string, string> = {
    action: 'query',
    list: 'recentchanges',
    ...(query.end && { rcend: query.end.toISOString() }),
    ...(query.start && { rcstart: query.start.toISOString() }),
    ...(query.namespace !== undefined && { rcnamespace: String(query.namespace) }),
    ...(query.types && { rctype: query.types }),
    ...(query.props && { rcprop: query.props }),
    ...(query.limit !== undefined && { rclimit: String(query.limit) }),
    ...(query.continueToken && { rccontinue: query.continueToken }),
    format: 'json',
    formatversion: '2',
  }
  const res = await http.get(apiUrl, { searchParams }).json<ApiResponse>()
  return { changes: res.query?.recentchanges ?? [], continueToken: res.continue?.rccontinue }
}

/** 拉取全部 recentchanges 条目，按 continue.rccontinue 自动翻页 */
export async function listRecentChanges(
  http: MediaWikiHttp,
  apiUrl: string,
  query: RecentChangesQuery = {},
): Promise<RecentChange[]> {
  const changes: RecentChange[] = []
  let continueToken: string | undefined = undefined
  do {
    const { changes: pageChanges, continueToken: nextToken } = await fetchRecentChangesPage(http, apiUrl, {
      ...query,
      continueToken,
    })
    changes.push(...pageChanges)
    continueToken = nextToken
  } while (continueToken)
  return changes
}

/** 主命名空间 since 之后的最新改动时间；无改动返回 undefined */
export async function latestChangeSince(http: MediaWikiHttp, apiUrl: string, since: Date): Promise<Date | undefined> {
  // 默认按时间倒序，rcend 为下界，首条即最新改动
  const { changes } = await fetchRecentChangesPage(http, apiUrl, {
    end: since,
    namespace: 0,
    types: 'edit|new|log',
    props: 'timestamp',
    limit: 1,
  })
  const [change] = changes
  return change ? new Date(change.timestamp) : undefined
}
