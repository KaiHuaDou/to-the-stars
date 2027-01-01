import type { PageData, TransformPageContext } from 'vitepress'
import path from 'node:path'
import { readFile } from 'node:fs/promises'

/** 无 frontmatter description 的页面从正文提取，行为与 vitepress-plugin-twitter-card 一致 */
function extractDescription(content: string, maxLength: number): string {
  const lines = content.split('\n')
  let start = lines.findIndex((it) => it.startsWith('# '))
  if (start === -1) {
    start = lines.findIndex((it) => it.startsWith('---'))
  }
  const text = lines
    .slice(start + 1)
    .filter((it) => !it.startsWith('#') && !it.startsWith('---') && !it.startsWith('![') && !it.startsWith('['))
    .join(' ')
    .trim()
  if (text.length <= maxLength) {
    return text
  }
  return `${text.slice(0, maxLength).trim()}...`
}

/** 复刻 vitepress-plugin-twitter-card：首页使用站点信息，其余页面从正文提取描述 */
export async function twitterMeta(
  pageData: PageData,
  ctx: TransformPageContext,
): Promise<{ title?: string; description?: string }> {
  if (pageData.frontmatter.layout === 'home') {
    return { title: ctx.siteConfig.site.title, description: ctx.siteConfig.site.description }
  }
  let description: string | undefined = pageData.frontmatter.description
  if (!description && pageData.filePath) {
    const content = await readFile(path.resolve(ctx.siteConfig.root, pageData.filePath), 'utf8')
    description = extractDescription(content, 160)
  }
  return { title: pageData.title, description }
}
