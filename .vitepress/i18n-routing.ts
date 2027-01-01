import type { Route, VitePressData } from 'vitepress'
import type { DefaultTheme } from 'vitepress/theme'
import path from 'node:path'
import { readdirSync } from 'node:fs'

type LocaleMap = Record<string, Record<string, string>>
type LocaleData = VitePressData<DefaultTheme.Config & { localeMap?: LocaleMap }>

const chapterRe = /^(?<chapter>\d{3})-/

function pageUrl(relativePath: string, cleanUrls: boolean): string {
  return `/${relativePath.replace(/(?<prefix>^|\/)index\.md$/, '$<prefix>').replace(/\.md$/, cleanUrls ? '' : '.html')}`
}

function chapters(root: string, prefix: string): Map<string, string> {
  const result = new Map<string, string>()
  for (const dir of ['01', '02', '03', '04']) {
    for (const file of readdirSync(path.join(root, dir))) {
      const match = chapterRe.exec(file)
      if (match?.groups?.chapter) {
        result.set(match.groups.chapter, `${prefix}${dir}/${file}`)
      }
    }
  }
  return result
}

/** 按三位章号配对中英文正文，生成以 rewrite 后路径为键的双向 URL 映射 */
export function buildLocaleMap(root: string, cleanUrls: boolean): LocaleMap {
  const zh = chapters(path.join(root, 'books'), '')
  const en = chapters(path.join(root, 'original'), 'original/')
  const map: LocaleMap = { root: {}, original: {} }
  for (const [chapter, zhPath] of zh) {
    const enPath = en.get(chapter)
    if (enPath) {
      map.root[zhPath] = pageUrl(enPath, cleanUrls)
      map.original[enPath] = pageUrl(zhPath, cleanUrls)
    }
  }
  return map
}

// VitePress 以 Function#toString 序列化 i18nRouting 注入客户端，函数体不能引用外部变量
export const i18nRouting = (
  data: LocaleData,
  route: Route,
  targetLocale: string,
): string => {
  let link = data.theme.value.localeMap?.[data.localeIndex.value]?.[route.data.relativePath]
  if (link === undefined) {
    const currentLink = data.localeIndex.value === 'root' ? '/' : `/${data.localeIndex.value}/`
    const targetLink = targetLocale === 'root' ? '/' : `/${targetLocale}/`
    const pagePath = route.data.relativePath.slice(currentLink.length - 1)
    link = `${targetLink.replace(/\/$/, '')}/${pagePath
      .replace(/(?<prefix>^|\/)index\.md$/, '$<prefix>')
      .replace(/\.md$/, data.site.value.cleanUrls ? '' : '.html')}`
  }
  return link + route.query + route.hash
}
