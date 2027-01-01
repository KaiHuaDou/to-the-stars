import type { Sidebar, SidebarItem, SidebarMulti } from 'vitepress-sidebar/types'
import { fileURLToPath } from 'node:url'
import { generateSidebar } from 'vitepress-sidebar'
import { readFileSync } from 'node:fs'

/** 将侧边栏中的 readme 链接改写为 index，并移除被替换掉的 readme 条目 */
function aliasSidebarItems(items: SidebarItem[]): SidebarItem[] {
  return items.map((item) => {
    if (!item.items) {
      return item
    }
    const readmeIndex = item.items.findIndex((child) => child.link?.endsWith('/readme'))
    if (readmeIndex === -1) {
      return item
    }
    const readme = item.items[readmeIndex]
    return {
      ...item,
      link: readme.link?.replace('readme', 'index'),
      items: item.items.filter((child) => child !== readme),
    }
  })
}

function aliasReadmeToIndex(sidebar: Sidebar): Sidebar {
  if (Array.isArray(sidebar)) {
    return aliasSidebarItems(sidebar)
  }
  const result: SidebarMulti = {}
  for (const [base, item] of Object.entries(sidebar)) {
    const items = aliasSidebarItems(item.items)
    result[base] = { ...item, items }
  }
  return result
}

function readVolumeTitle(root: string, dir: string): string | undefined {
  const file = fileURLToPath(new URL(`../${root}/${dir}/readme.md`, import.meta.url))
  const line = readFileSync(file, 'utf8')
    .split('\n')
    .find((it) => it.startsWith('# '))
  return line?.slice(2).trim()
}

function restoreSidebarItems(items: SidebarItem[], root: string): SidebarItem[] {
  return items.flatMap((it) => {
    if (!it.items) {
      // scan 根的 readme 链接相对 scanStartPath（'readme'），其余 readme 链接以 /readme 结尾
      if (it.link === 'readme' || it.link?.endsWith('/readme')) {
        return []
      }
      return [it]
    }
    const dir = it.text ?? ''
    if (!/^\d+$/.test(dir)) {
      return [it]
    }
    return [{ ...it, text: readVolumeTitle(root, dir) ?? dir }]
  })
}

/** 卷索引方面 vitepress-sidebar 只认 index.md，readme.md 卷首页会让分组标题回退成文件夹名；
 *  从卷首页一级标题恢复标题，并移除站点首页（readme.md）在侧边栏中的多余条目 */
function restoreVolumeTitles(sidebar: Sidebar, root: string): Sidebar {
  if (Array.isArray(sidebar)) {
    return restoreSidebarItems(sidebar, root)
  }
  const result: SidebarMulti = {}
  for (const [base, item] of Object.entries(sidebar)) {
    result[base] = { ...item, items: restoreSidebarItems(item.items, root) }
  }
  return result
}

/** documentRootPath 为仓库根时 vitepress-sidebar 会把 scanStartPath 段从链接中剥掉；
 *  locale 页面 URL 需要该段作为前缀，对侧边栏的分组键与各级链接统一补回 */
function prefixSidebarLinks(items: SidebarItem[], prefix: string): SidebarItem[] {
  return items.map((it) => ({
    ...it,
    ...(it.link && { link: `${prefix}${it.link}` }),
    ...(it.items && { items: prefixSidebarLinks(it.items, prefix) }),
  }))
}

function prefixSidebar(sidebar: Sidebar, prefix: string): Sidebar {
  if (Array.isArray(sidebar)) {
    return prefixSidebarLinks(sidebar, prefix)
  }
  const result: SidebarMulti = {}
  for (const [base, item] of Object.entries(sidebar)) {
    // 分组键即 URL 前缀（SidebarMultiItem 无 link 属性），补前缀后整体浅拷贝
    result[`${prefix}${base}`] = { ...item, items: prefixSidebarLinks(item.items, prefix) }
  }
  return result
}

/** 生成某一侧的侧边栏。中文文档根为 books/（vitepress-sidebar 生成的链接相对文档根，
 *  恰与 rewrites 剥离 books/ 前缀后的站点 URL 匹配）；英文文档根为仓库根限定扫描 original/，
 *  链接保留 /original/ 前缀，与 locale 路径一致 */
function buildSidebar(root: 'books' | 'original'): Sidebar {
  return restoreVolumeTitles(
    aliasReadmeToIndex(
      generateSidebar({
        documentRootPath: root === 'books' ? '/books' : '/',
        ...(root === 'original' && { scanStartPath: root }),
        useTitleFromFileHeading: true,
        useTitleFromFrontmatter: true,
        useFolderTitleFromIndexFile: true,
        useFolderLinkFromIndexFile: true,
      }),
    ),
    root,
  )
}

export const zhSidebar = buildSidebar('books')

// 英文侧边栏独立生成：scanStartPath 限扫 original/，其链接是相对路径（无前导斜杠），
// 补 /original/ 前缀后与 locale 页面 URL 匹配
export const enSidebar = prefixSidebar(buildSidebar('original'), '/original/')
