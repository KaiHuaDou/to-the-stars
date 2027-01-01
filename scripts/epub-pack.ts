import type { Chapter, EpubSpec, MediaFile, RenderedBook } from './epub-render.ts'
import JSZip from 'jszip'
import path from 'node:path'
import { writeFile } from 'node:fs/promises'

const creator = 'Hieronym'
const publisher = 'rxliuli'

// 所有书目共用 books/01/assets/cover.png，故封面尺寸与文件名固定
const coverName = 'cover.png'
const coverWidth = 1352
const coverHeight = 2000

const imageMimeTypes: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
}

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')
}

/** 媒体在 manifest 中的 id；EPUB2 cover meta 引用 id，须与 manifest 一致 */
function mediaId(name: string): string {
  return name.replaceAll('.', '-')
}

function chapterXhtml(chapter: Chapter, language: string): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${language}" lang="${language}">
  <head>
    <title>${escapeXml(chapter.title)}</title>
  </head>
  <body>
    <main>
${chapter.html}
    </main>
  </body>
</html>
`
}

function coverXhtml(language: string): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="${language}" lang="${language}">
  <head>
    <title>cover</title>
  </head>
  <body>
    <main>
      <svg xmlns="http://www.w3.org/2000/svg" height="100%" preserveAspectRatio="xMidYMid meet" version="1.1" viewBox="0 0 ${coverWidth} ${coverHeight}" width="100%" xmlns:xlink="http://www.w3.org/1999/xlink">
        <image width="${coverWidth}" height="${coverHeight}" xlink:href="../Media/${coverName}" />
      </svg>
    </main>
  </body>
</html>
`
}

function navXhtml(spec: EpubSpec, chapters: Chapter[]): string {
  const items = chapters
    .map((it) => `        <li><a href="./${escapeXml(it.id)}.xhtml">${escapeXml(it.title)}</a></li>`)
    .join('\n')
  // bodymatter 指向首个正文章节（跳过卷首页）；无章节时省略
  const beginning = chapters[1]?.id ?? chapters[0]?.id
  const landmarks = [
    '        <li><a epub:type="cover" href="./cover.xhtml">cover</a></li>',
    ...(beginning
      ? [`        <li><a epub:type="bodymatter" href="./${escapeXml(beginning)}.xhtml">beginning</a></li>`]
      : []),
  ].join('\n')
  return `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${spec.language}" lang="${spec.language}">
  <head>
    <title>Navigation</title>
  </head>
  <body>
    <nav epub:type="toc" id="toc">
      <h1>${escapeXml(spec.title)}</h1>
      <ol>
${items}
      </ol>
    </nav>
    <nav epub:type="landmarks" hidden="">
      <ol>
${landmarks}
      </ol>
    </nav>
  </body>
</html>
`
}

function tocNcx(spec: EpubSpec, spine: Chapter[]): string {
  const points = spine
    .map(
      (it, index) => `    <navPoint id="np-${index + 1}" playOrder="${index + 1}">
      <navLabel><text>${escapeXml(it.title)}</text></navLabel>
      <content src="Text/${escapeXml(it.id)}.xhtml"/>
    </navPoint>`,
    )
    .join('\n')
  return `<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
  <head>
    <meta name="dtb:uid" content="${escapeXml(spec.id)}"/>
    <meta name="dtb:depth" content="1"/>
    <meta name="dtb:totalPageCount" content="0"/>
    <meta name="dtb:maxPageNumber" content="0"/>
  </head>
  <docTitle><text>${escapeXml(spec.title)}</text></docTitle>
  <navMap>
${points}
  </navMap>
</ncx>
`
}

function contentOpf(spec: EpubSpec, spine: Chapter[], media: MediaFile[]): string {
  const modified = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')
  const manifest = spine
    .map(
      (it) =>
        `    <item id="${escapeXml(it.id)}" href="Text/${escapeXml(it.id)}.xhtml" media-type="application/xhtml+xml"/>`,
    )
    .join('\n')
  const mediaManifest = media
    .map((it) => {
      const id = mediaId(it.name)
      const mime = imageMimeTypes[path.extname(it.name).toLowerCase()] ?? 'application/octet-stream'
      const cover = it.name === coverName ? ' properties="cover-image"' : ''
      return `    <item id="${escapeXml(id)}" href="Media/${escapeXml(it.name)}" media-type="${mime}"${cover}/>`
    })
    .join('\n')
  const spineItems = spine.map((it) => `    <itemref idref="${escapeXml(it.id)}"/>`).join('\n')
  return `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" unique-identifier="book-id" version="3.0" xml:lang="${spec.language}">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="book-id">${escapeXml(spec.id)}</dc:identifier>
    <dc:title>${escapeXml(spec.title)}</dc:title>
    <dc:creator>${escapeXml(creator)}</dc:creator>
    <dc:publisher>${escapeXml(publisher)}</dc:publisher>
    <dc:language>${escapeXml(spec.language)}</dc:language>
    <meta property="dcterms:modified">${modified}</meta>
    <meta name="cover" content="${escapeXml(mediaId(coverName))}"/>
  </metadata>
  <manifest>
    <item id="nav" href="Text/nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
${manifest}
${mediaManifest}
  </manifest>
  <spine toc="ncx">
${spineItems}
  </spine>
</package>
`
}

function buildZip(spec: EpubSpec, book: RenderedBook): JSZip {
  const zip = new JSZip()
  // mimetype 须为 ZIP 首条目且不压缩
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
  zip.file(
    'META-INF/container.xml',
    `<?xml version="1.0"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>
`,
  )
  zip.file('content.opf', contentOpf(spec, book.spine, book.media))
  zip.file('Text/nav.xhtml', navXhtml(spec, book.chapters))
  zip.file('toc.ncx', tocNcx(spec, book.spine))
  zip.file('Text/cover.xhtml', coverXhtml(spec.language))
  for (const chapter of book.chapters) {
    zip.file(`Text/${chapter.id}.xhtml`, chapterXhtml(chapter, spec.language))
  }
  for (const item of book.media) {
    zip.file(`Media/${item.name}`, item.buffer)
  }
  return zip
}

export async function writeBook(spec: EpubSpec, book: RenderedBook, outDir: string): Promise<void> {
  const buffer = await buildZip(spec, book).generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
  await writeFile(path.join(outDir, `${spec.output}.epub`), buffer)
  console.log(`Built ${spec.output}.epub (${book.chapters.length} chapters, ${book.media.length} media)`)
}
