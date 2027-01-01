import { type EpubSpec, renderChapters, sortChapterFiles } from './epub-render.ts'
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { mkdir } from 'node:fs/promises'
import path from 'node:path'
import { writeBook } from './epub-pack.ts'

interface VolumeDef {
  root: string
  dir: string
  id: string
  title: string
  output: string
  language: string
}

const rootDir = fileURLToPath(new URL('../', import.meta.url))
const outDir = path.join(rootDir, 'dist/epub')
const booksRoot = path.join(rootDir, 'books')
const originalRoot = path.join(rootDir, 'original')
const defaultCover = readFileSync(path.join(booksRoot, '01/assets/cover.png'))

const volumes: VolumeDef[] = [
  {
    root: booksRoot,
    dir: '01',
    id: 'tts-01',
    title: '卷 01 - 量子纠缠',
    output: '卷 01 - 量子纠缠',
    language: 'zh-CN',
  },
  {
    root: booksRoot,
    dir: '02',
    id: 'tts-02',
    title: '卷 02 - 宇宙膨胀',
    output: '卷 02 - 宇宙膨胀',
    language: 'zh-CN',
  },
  {
    root: booksRoot,
    dir: '03',
    id: 'tts-03',
    title: '卷 03 - 存在悖论',
    output: '卷 03 - 存在悖论',
    language: 'zh-CN',
  },
  {
    root: booksRoot,
    dir: '04',
    id: 'tts-04',
    title: '卷 04 - 爱因斯坦 - 罗森桥',
    output: '卷 04 - 爱因斯坦 - 罗森桥',
    language: 'zh-CN',
  },
  { root: booksRoot, dir: '99', id: 'tts-99', title: '番外', output: '番外', language: 'zh-CN' },
  {
    root: originalRoot,
    dir: '01',
    id: 'tts-en-01',
    title: 'Volume I: Quantum Entanglement',
    output: 'Volume I - Quantum Entanglement',
    language: 'en-US',
  },
  {
    root: originalRoot,
    dir: '02',
    id: 'tts-en-02',
    title: 'Volume II: Inflationary Expansion',
    output: 'Volume II - Inflationary Expansion',
    language: 'en-US',
  },
  {
    root: originalRoot,
    dir: '03',
    id: 'tts-en-03',
    title: 'Volume III: Ontological Paradox',
    output: 'Volume III - Ontological Paradox',
    language: 'en-US',
  },
  {
    root: originalRoot,
    dir: '04',
    id: 'tts-en-04',
    title: 'Volume IV: Einstein-Rosen Bridge',
    output: 'Volume IV - Einstein-Rosen Bridge',
    language: 'en-US',
  },
]

const wikis = [
  {
    root: originalRoot,
    id: 'tts-en-wiki',
    title: 'To the Stars Wiki',
    output: 'To the Stars Wiki',
    language: 'en-US',
  },
  { root: booksRoot, id: 'tts-zh-wiki', title: '飞向星空 Wiki', output: '飞向星空 Wiki', language: 'zh-CN' },
]

function chapterFiles(dir: string): string[] {
  const files = sortChapterFiles(readdirSync(dir).filter((it) => it.toLowerCase().endsWith('.md')))
  return files.map((file) => path.join(dir, file))
}

function volumeSpec(def: VolumeDef): EpubSpec {
  const chapterDir = path.join(def.root, def.dir)
  return {
    id: def.id,
    title: def.title,
    output: def.output,
    language: def.language,
    files: chapterFiles(chapterDir),
    cover: readFileSync(path.join(booksRoot, def.dir, 'assets/cover.png')),
  }
}

function wikiSpec(def: (typeof wikis)[number]): EpubSpec {
  return {
    id: def.id,
    title: def.title,
    output: def.output,
    language: def.language,
    files: chapterFiles(path.join(def.root, 'wiki')),
    cover: defaultCover,
  }
}

function allSpecs(): EpubSpec[] {
  return [...volumes.map(volumeSpec), ...wikis.map(wikiSpec)]
}

async function main(): Promise<void> {
  await mkdir(outDir, { recursive: true })
  for (const spec of allSpecs()) {
    await writeBook(spec, renderChapters(spec), outDir)
  }
}

await main()
