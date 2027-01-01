# 魔法少女小圆 飞向星空

> [!CAUTION]
> 本仓库是 [上游项目](https://github.com/liuli-moe/to-the-stars) 的个人 fork，仅供自用与存档，**请优先使用上游**。
> 版权归原作者与各位译者所有，请尊重其版权与劳动成果。
> 内容按「原样」提供，不作任何担保，也不承担使用后果。

## 项目简介

> 原作 wiki: <https://tts.determinismsucks.net/wiki/Main_Page>

该项目主要是将目前几位作者的翻译打包为 epub 以便在手机和电子阅读器上阅读，同时避免国内网站删除、下架或不再维护网站而创建存档，目前也支持在线阅读，查看链接：<https://tts.liuli.moe/>。你也可以通过 rss 订阅最新的章节，链接：<https://tts.liuli.moe/rss.xml>。

来自多位作者接力翻译

- [LidaRyen](https://bbs.yamibo.com/forum.php?mod=viewthread&tid=206113&extra=&authorid=61676): 翻译了第 1、2 卷全部和第 3 卷截至 53 章的部分
- [风若兮未](https://space.bilibili.com/47184018): 将上面的翻译搬运至 b 站，避免了百合会改版之后由于最长 1w 字而且删除文章格式导致的一些错误（另外，b 站也有和谐）
- [baccano999](https://space.bilibili.com/11781867): 翻译了第 3 卷的后半部分。看起来是从第三卷第 54 章开始，翻译质量与之前相比劣化很多，存在大量事物名称不一致及其他各种问题，非常需要重新校对一遍。

## 作品简介

![image](https://user-images.githubusercontent.com/24560368/156177284-33456fc7-53fc-4515-a4bd-48683ca88277.png)

在经历了几个世纪的动荡之后，一个乌托邦式的 AI— 人类政府治理着地球，预示着后稀缺社会的来临和太空殖民的新时代。一次意外的接触却让科技更先进的敌对外星种族打破了和平，这迫使魔法少女们走出幕后，拯救人类文明。在这一切之中，志筑良子，一个普通的女孩，仰望着星空，好奇着她在宇宙中的归所。

“丘比承诺说人类总有一天也能到达那遥远的星空。但它们很明智地没有说出来，人类将会在那里遇到什么。”—— 引言

目录

- 卷 01 - 量子纠缠
- 幕间 1: 无间迷梦
- 卷 02 - 宇宙膨胀
- 幕间 2: 小玛德莱娜
- 卷 03 - 存在悖论
- 幕间 3: 昭昭天命
- 卷 04 - 爱因斯坦 - 罗森桥 -- 更新中

---

- 幕间 4: 超人
- 卷 05 - 暗能量
- 幕间 5: 世界毁灭者
- 卷 06 - 奇点

## 维护

### 环境

- Node.js 26 (<https://nodejs.org/>)
- pnpm

### 常用命令

| 命令                    | 说明                                                   |
| ----------------------- | ------------------------------------------------------ |
| `pnpm i`                | 安装依赖                                               |
| `pnpm dev`              | 启动本地开发服务器                                     |
| `pnpm preview`          | 预览构建后的站点                                       |
| `pnpm build`            | 构建文档站，输出到 `dist/docs`                         |
| `pnpm build-book`       | 生成 11 个 epub 到 `dist/epub`，并打包 `dist/books.zip` |
| `pnpm build-all`        | 构建文档站与 epub，并打包 `dist/books.zip`             |
| `pnpm deploy`           | 用 `gh-pages` 手动发布文档站                           |
| `pnpm fmt`、`pnpm lint` | 格式化、lint                                           |

### 发布与部署

工作流在 `.github/workflows/release.yml`，push 到 main 或手动触发：

1. `build`：执行 `pnpm build-all`，把 `dist/epub` 下的 11 个 epub（中文 5 本、英文 4 本、中英 wiki 各 1 本）作为单个 artifacts 上传（GitHub 自动压缩为一个 zip），同时上传 Pages artifacts
2. `release`：下载这 11 个 epub 打包为 `books.zip`，递增 patch 版本并打 tag，推送 tag 后创建 Release
3. `deploy`：把 `dist/docs` 部署到 GitHub Pages

`release` 与 `deploy` 目前用 `if: ${{ false }}` 关闭，恢复时改为 `${{ true }}`。

### 原文与 wiki 同步

- 原文（`original/`）：`update-source.yml` 每天 16:30 UTC 执行 `pnpm update:source`，有变化时自动开 PR
- [原作 wiki](https://tts.determinismsucks.net/wiki/Main_Page) 存档（`original/wiki/`，站点路径 `/original/wiki/`）：`pnpm update:wiki`，手动执行
- 两者都只在远端有变化时才抓取；直连不通可带代理，如 `HTTPS_PROXY=http://127.0.0.1:7890 pnpm update:wiki`

### 注意

- 目前仅修正拼写错误，翻译问题无力解决，希望有大佬帮忙重新校对一下。
- 任何**润色**或**优化**必须经过 review，可能会花费很长时间
- 建议单独拆分错误修复，包括单词错误、语法错误之类的，此类错误容易 review 并且能快速合并
