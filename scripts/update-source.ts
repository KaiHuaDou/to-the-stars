#!/usr/bin/env node
import { WORK_ID, buildFileTree, lintConfig, parseChapters, shapeConvertedText } from './work-777002.ts'
import {
  convertHtmlToText,
  createAo3Http,
  downloadWorkHtml,
  parseWorkRef,
  resolveDownloadLink,
  workIdOf,
} from './ao3.ts'
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { parseArgs, promisify } from 'node:util'
import { execFile } from 'node:child_process'
import { lint } from 'markdownlint/promise'
import path from 'node:path'

const HELP = `Usage: node scripts/update-source.ts [options]

Fetch an AO3 work and sync its markdown tree.
Defaults: --work ${WORK_ID}, --out original.

Options:
  -w, --work <url|id>     AO3 work URL or ID (default: ${WORK_ID})
  -o, --out <dir>         Output directory (default: original)
  -f, --from-file <file>  Parse local text dump without network
  -d, --dump-text <file>  Fetch and save converted text only
      --cache-dir <dir>   Save fetched HTML and converted text to cache
      --force             Fetch even if local copy is up to date
      --proxy <url>       Proxy URL (overrides HTTPS_PROXY / HTTP_PROXY)
  -h, --help              Show this help

Other AO3 works only support --dump-text.
`

// original/wiki 由 update-wiki.ts 管理，跳过孤儿清理
const UNMANAGED_DIRS = new Set(['wiki'])

const execFileAsync = promisify(execFile)

function fail(message: string): never {
  console.error(`update-source: ${message}`)
  console.error("Try '--help' for usage.")
  process.exit(1)
}

interface CliOptions {
  work: string
  out: string
  fromFile?: string
  dumpText?: string
  cacheDir?: string
  force: boolean
  proxy?: string
  help: boolean
}

function parseCli(args: string[]): CliOptions {
  try {
    const { values } = parseArgs({
      args,
      options: {
        work: { type: 'string', short: 'w', default: WORK_ID },
        out: { type: 'string', short: 'o', default: 'original' },
        'from-file': { type: 'string', short: 'f' },
        'dump-text': { type: 'string', short: 'd' },
        'cache-dir': { type: 'string' },
        force: { type: 'boolean', default: false },
        proxy: { type: 'string' },
        help: { type: 'boolean', short: 'h', default: false },
      },
      allowPositionals: false,
    })
    return {
      work: values.work ?? WORK_ID,
      out: values.out ?? 'original',
      fromFile: values['from-file'],
      dumpText: values['dump-text'],
      cacheDir: values['cache-dir'],
      force: values.force ?? false,
      proxy: values.proxy,
      help: values.help ?? false,
    }
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error))
  }
}

function resolveWorkUrl(ref: string): URL {
  try {
    return parseWorkRef(ref)
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error))
  }
}

/** 统一为 LF，避免 autocrlf 工作树误报变更 */
function normalizeEol(text: string): string {
  return text.replaceAll('\r\n', '\n')
}

async function readExistingTree(root: string): Promise<Map<string, string>> {
  const existing = new Map<string, string>()
  for (const entry of await readdir(root, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith('.md')) {
      const content = await readFile(path.join(root, entry.name), 'utf8')
      existing.set(entry.name, normalizeEol(content))
    } else if (entry.isDirectory() && !UNMANAGED_DIRS.has(entry.name)) {
      const nestedDir = path.join(root, entry.name)
      for (const name of await readdir(nestedDir)) {
        if (name.endsWith('.md')) {
          const rel = `${entry.name}/${name}`
          const content = await readFile(path.join(root, rel), 'utf8')
          existing.set(rel, normalizeEol(content))
        }
      }
    }
  }
  return existing
}

interface WriteStats {
  created: string[]
  updated: string[]
  removed: string[]
  unchanged: number
}

/** 写入新增与变更文件，删除过期文件 */
async function syncTree(
  root: string,
  existing: Map<string, string>,
  expected: Map<string, string>,
): Promise<WriteStats> {
  const stats: WriteStats = { created: [], updated: [], removed: [], unchanged: 0 }
  for (const [rel, content] of expected) {
    const prev = existing.get(rel)
    if (prev === content) {
      stats.unchanged++
    } else {
      const abs = path.join(root, rel)
      await mkdir(path.dirname(abs), { recursive: true })
      await writeFile(abs, content)
      ;(prev === undefined ? stats.created : stats.updated).push(rel)
    }
  }
  for (const rel of existing.keys()) {
    if (!expected.has(rel)) {
      await rm(path.join(root, rel))
      stats.removed.push(rel)
    }
  }
  return stats
}

async function lintExpected(files: Map<string, string>): Promise<void> {
  const results = await lint({ strings: Object.fromEntries(files), config: lintConfig })
  let problems = 0
  for (const [file, errors] of Object.entries(results)) {
    for (const problem of errors) {
      problems++
      if (problems <= 20) {
        const detail = problem.errorDetail ? ` [${problem.errorDetail}]` : ''
        console.error(
          `  ${file}:${problem.lineNumber}: ${problem.ruleNames.join('/')} ${problem.ruleDescription}${detail}`,
        )
      }
    }
  }
  if (problems > 0) {
    console.error(`markdownlint failed with ${problems} problem(s)`)
    process.exit(1)
  }
  console.log('markdownlint passed')
}

async function localLastUpdated(outDir: string): Promise<Date> {
  const relPath = path.relative(process.cwd(), path.resolve(outDir)).split(path.sep).join('/')
  const { stdout } = await execFileAsync('git', ['log', '-1', '--pretty=format:%at', '--', relPath]).catch(
    () => ({ stdout: '0' }), // 输出目录未入 git 时按最旧版本处理
  )
  return new Date(Number(stdout) * 1000)
}

async function syncText(text: string, outDir: string): Promise<void> {
  const root = path.resolve(outDir)
  await mkdir(root, { recursive: true })
  const existing = await readExistingTree(root)
  const parsed = parseChapters(text)
  const expected = buildFileTree(parsed, existing.keys())
  const stats = await syncTree(root, existing, expected)
  console.log(
    `created ${stats.created.length}, updated ${stats.updated.length}, unchanged ${stats.unchanged}, removed ${stats.removed.length}`,
  )
  for (const rel of [...stats.created, ...stats.updated, ...stats.removed]) {
    console.log(`  ${rel}`)
  }
  await lintExpected(expected)
}

async function main(): Promise<void> {
  const options = parseCli(process.argv.slice(2))
  if (options.help) {
    console.log(HELP)
    return
  }
  const { fromFile, dumpText } = options
  if (fromFile !== undefined && dumpText !== undefined) {
    fail('--from-file and --dump-text cannot be used together')
  }
  const workUrl = resolveWorkUrl(options.work)
  const isTtsWork = workIdOf(workUrl) === WORK_ID
  if (!isTtsWork && dumpText === undefined) {
    fail(`work ${workIdOf(workUrl)} has no sync layout; use --dump-text <file> to convert other AO3 works`)
  }
  if (options.proxy !== undefined) {
    const proxyUrl = URL.parse(options.proxy)
    if (proxyUrl === null || !['http:', 'https:'].includes(proxyUrl.protocol)) {
      fail(`invalid proxy URL: ${options.proxy}`)
    }
  }

  if (fromFile !== undefined) {
    // 归一换行后剥离旧存档的两行注释头（CRLF 下正则失配）
    const raw = normalizeEol(await readFile(fromFile, 'utf8'))
    await syncText(
      raw.replace(/^# Autogenerated by scripts\/update-source\.ts - DO NOT EDIT!\n# Content retrieved from .*\n+/, ''),
      options.out,
    )
    return
  }

  const http = createAo3Http(options.proxy)
  const cacheRoot = options.cacheDir !== undefined ? path.resolve(options.cacheDir) : undefined
  const localUpdatedAt = await localLastUpdated(options.out)
  console.log('Local version was updated at', localUpdatedAt.toISOString())

  console.log('Fetching work page for last updated time')
  console.time('Fetched')
  const download = await resolveDownloadLink(http, workUrl)
  console.timeEnd('Fetched')

  console.log('Remote version was updated at', download.updatedAt.toISOString())
  if (!options.force && dumpText === undefined && localUpdatedAt >= download.updatedAt) {
    console.log('Up to date')
    return
  }

  console.log('Downloading full HTML from remote')
  console.time('Downloaded')
  const html = await downloadWorkHtml(http, workUrl, download.url)
  console.timeEnd('Downloaded')

  console.log('Converting HTML to plain text')
  const text = convertHtmlToText(html, download.url)
  // 777002 输出切分输入；其他作品输出通用转换文本
  const output = isTtsWork ? shapeConvertedText(text) : text

  if (cacheRoot !== undefined) {
    await mkdir(cacheRoot, { recursive: true })
    await writeFile(path.join(cacheRoot, 'work-full.html'), html)
    await writeFile(path.join(cacheRoot, 'source.md'), output)
    console.log('Cached work source to', options.cacheDir)
  }

  if (dumpText !== undefined) {
    const dumpPath = path.resolve(dumpText)
    await mkdir(path.dirname(dumpPath), { recursive: true })
    await writeFile(dumpPath, output)
    console.log('Saved converted text to', dumpText)
    return
  }

  await syncText(text, options.out)
  console.log('Done,', options.out)
}

if (import.meta.main) {
  try {
    await main()
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  }
}
