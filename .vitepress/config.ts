import { type UserConfig, defineConfig } from 'vitepress'
import { buildLocaleMap, i18nRouting } from './i18n-routing.ts'
import { collectHtml, generateRss } from './rss.ts'
import { enSidebar, zhSidebar } from './sidebar.ts'
import { fileURLToPath } from 'node:url'
import { pagefindPlugin } from 'vitepress-plugin-pagefind'
import { twitterMeta } from './seo.ts'

const hostname = 'https://tts.liuli.moe'
const gtagId = 'G-F20H7RT1RM'
const cleanUrls = false

// 插件默认调用 `npx pagefind`，Windows 下命中 pnpm 的 npx shim 时会把 bin 解析到仓库外的错误路径；
// 直接以当前 node 执行本地 pagefind CLI，绕开对 npx 的依赖
const pagefindBin = fileURLToPath(new URL('../node_modules/pagefind/lib/runner/bin.cjs', import.meta.url))
const pagefindCommand = [
  `"${process.execPath}"`,
  `"${pagefindBin}"`,
  '--site',
  `"${fileURLToPath(new URL('../dist/docs', import.meta.url))}"`,
  '--exclude-selectors',
  '"div.aside, a.header-anchor"',
].join(' ')

const config: UserConfig = {
  title: '魔法少女小圆 - 飞向星空',
  description:
    '在经历了几个世纪的动荡之后，一个乌托邦式的 AI— 人类政府治理着地球，预示着后稀缺社会的来临和太空殖民的新时代。一次意外的接触却让科技更先进的敌对外星种族打破了和平，这迫使魔法少女们走出幕后，拯救人类文明。在这一切之中，志筑良子，一个普通的女孩，仰望着星空，好奇着她在宇宙中的归所。',
  sitemap: { hostname },
  cleanUrls,
  ignoreDeadLinks: true,
  // srcDir 上移到仓库根后，排除仓库根下的非站点 md（根 README、分析文档、参考克隆）
  srcExclude: ['**/draft-*.md', 'readme.md', 'docs/**', 'mark-magic/**', 'cache/**'],
  rewrites: {
    // 中文内容物理位于 books/ 下：剥掉 books/ 前缀使站点 URL 与现网一致（外链/RSS/评论不破坏）；
    // readme 规则必须在通配 .md 规则之前命中
    'books/readme.md': 'index.md',
    'books/:a/readme.md': ':a/index.md',
    'books/:a/:b/readme.md': ':a/:b/index.md',
    'books/:a/:b.md': ':a/:b.md',
    // original/（英文 locale 目录）的 readme 由以下通配规则重写
    ':a/readme.md': ':a/index.md',
    ':a/:b/readme.md': ':a/:b/index.md',
  },
  markdown: {
    breaks: true,
    attrs: false,
  },
  themeConfig: {
    i18nRouting,
    localeMap: buildLocaleMap(fileURLToPath(new URL('..', import.meta.url)), cleanUrls),
    nav: [
      { text: 'GitHub', link: 'https://github.com/liuli-moe/to-the-stars' },
      {
        text: '社区',
        items: [
          { text: '原作官网', link: 'https://tts.determinismsucks.net' },
          { text: 'epub 电子书', link: 'https://github.com/liuli-moe/to-the-stars/releases/latest' },
          { text: '同人画', link: 'https://ttshieronym.tumblr.com/tagged/fanart' },
        ],
      },
    ],
    logo: { light: '/logo.png', dark: '/logoDark.png' },
    sidebar: zhSidebar,
  },
  // 多 locale 时 vitepress 自动渲染语言切换器；locale 级配置深度叠加在根配置之上，
  // nav/logo/中文侧边栏自动继承。root = 中文译文（books/），/original/ = 英文原文；
  // 英文侧 UI 文案即默认主题的英文默认值，只需设置标题与侧边栏；
  // 中文侧 UI 文案与 vitepress 官方 zh 文档的翻译一致
  locales: {
    root: {
      label: '简体中文',
      lang: 'zh-CN',
      themeConfig: {
        docFooter: { prev: '上一页', next: '下一页' },
        outline: { label: '页面导航' },
        lastUpdated: { text: '最后更新于' },
        langMenuLabel: '多语言',
        returnToTopLabel: '回到顶部',
        sidebarMenuLabel: '菜单',
        darkModeSwitchLabel: '主题',
        lightModeSwitchTitle: '切换到浅色模式',
        darkModeSwitchTitle: '切换到深色模式',
        skipToContentLabel: '跳转到内容',
        notFound: {
          title: '页面未找到',
          quote: '但如果你不改变方向，并且继续寻找，你可能最终会到达你所前往的地方。',
          linkLabel: '前往首页',
          linkText: '带我回首页',
        },
      },
    },
    original: {
      label: 'English',
      lang: 'en-US',
      // /original/ 页面导航栏标题显示英文书名，点击由默认主题导航到 locale 根 /original/
      title: 'To the Stars',
      themeConfig: { sidebar: enSidebar },
    },
  },
  head: [
    ['script', { async: '', src: `https://www.googletagmanager.com/gtag/js?id=${gtagId}` }],
    [
      'script',
      {},
      `window.dataLayer = window.dataLayer || [];
        function gtag(){dataLayer.push(arguments);}
        gtag('js', new Date());
        gtag('config', '${gtagId}');`,
    ],
    ['link', { rel: 'icon', href: '/logo.png' }],
  ],
  vite: {
    publicDir: './static',
    plugins: [
      pagefindPlugin({
        indexingCommand: pagefindCommand,
        customSearchQuery: (input: string) => {
          const segmenter = new Intl.Segmenter('zh-CN', { granularity: 'word' })
          const result: string[] = []
          for (const it of segmenter.segment(input)) {
            if (it.isWordLike) {
              result.push(it.segment)
            }
          }
          return result.join(' ')
        },
        btnPlaceholder: '搜索',
        placeholder: '搜索文档',
        emptyText: '空空如也',
        heading: '共：{{searchResult}} 条结果',
      }),
    ],
  },
  outDir: './dist/docs',
  async transformPageData(pageData, ctx): Promise<void> {
    pageData.frontmatter.head ??= []
    const { head } = pageData.frontmatter
    if (head.some((it: [string, Record<string, string>]) => it[1]?.name === 'twitter:card')) {
      return
    }
    const meta = await twitterMeta(pageData, ctx)
    head.push(
      ['meta', { name: 'twitter:card', content: 'summary' }],
      ['meta', { name: 'twitter:title', content: meta.title }],
      ['meta', { name: 'twitter:description', content: meta.description }],
      ['meta', { name: 'twitter:image', content: `${hostname}/cover.png` }],
      ['meta', { name: 'twitter:site', content: '@rxliuli' }],
    )
  },
  transformHtml: collectHtml,
  async buildEnd(siteConfig): Promise<void> {
    await generateRss(siteConfig, hostname)
  },
}

export default defineConfig(config)
