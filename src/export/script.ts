import { fileSave } from 'browser-fs-access'
import { stripWindowsName } from '../files/name'
import type { Project } from '../model'
import { buildPreviewBlocks, parseEmphasis, type DialogueBlock } from '../script/preview'
import { readTitlePage } from '../script/title-page'
import { copy } from '../ui/copy'

/** Export the project's screenplay as plain-text Fountain. */
export function exportFountain(project: Project): string {
  const source = project.script?.fountain ?? ''
  if (!source) return ''
  return source.endsWith('\n') ? source : `${source}\n`
}

/**
 * Export the project's screenplay, title page, scene numbers, and breakdown tags
 * as valid Final Draft (.fdx) XML that round-trips cleanly back through `parseFdx`.
 */
export function exportFdx(project: Project): string {
  const source = project.script?.fountain ?? ''
  const titleHeader = readTitlePage(source)
  const blocks = buildPreviewBlocks(source)
  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8" standalone="no" ?>',
    '<FinalDraft DocumentType="Script" Template="No" Version="5">',
    '  <Content>',
  ]

  let sceneIndex = 0
  for (const block of blocks) {
    if (block.kind === 'scene_heading') {
      const sceneNumber = block.number ?? project.scenes[sceneIndex]?.number
      sceneIndex += 1
      const numAttr = sceneNumber ? ` Number="${escapeXml(sceneNumber)}"` : ''
      lines.push(`    <Paragraph Type="Scene Heading"${numAttr}>${renderTextRuns(block.text)}</Paragraph>`)
      continue
    }
    if (block.kind === 'action') {
      lines.push(`    <Paragraph Type="Action">${renderTextRuns(block.text)}</Paragraph>`)
      continue
    }
    if (block.kind === 'centered') {
      lines.push(`    <Paragraph Alignment="Center" Type="Action">${renderTextRuns(block.text)}</Paragraph>`)
      continue
    }
    if (block.kind === 'transition') {
      lines.push(`    <Paragraph Type="Transition">${renderTextRuns(block.text)}</Paragraph>`)
      continue
    }
    if (block.kind === 'page_break') {
      lines.push('    <Paragraph StartsNewPage="Yes" Type="Action"><Text></Text></Paragraph>')
      continue
    }
    if (block.kind === 'dialogue') {
      appendDialogue(lines, block.block, '    ')
      continue
    }
    if (block.kind === 'dual_dialogue') {
      lines.push('    <Paragraph>')
      lines.push('      <DualDialogue>')
      appendDialogue(lines, block.left, '        ')
      lines.push('      </DualDialogue>')
      lines.push('      <DualDialogue>')
      appendDialogue(lines, block.right, '        ')
      lines.push('      </DualDialogue>')
      lines.push('    </Paragraph>')
    }
  }

  lines.push('  </Content>')

  const titleParagraphs = collectTitleEntries(titleHeader.fields, titleHeader.extra)
  if (titleParagraphs.length > 0) {
    lines.push('  <TitlePage>')
    lines.push('    <Content>')
    for (const entry of titleParagraphs) {
      lines.push(`      <Paragraph Type="${escapeXml(entry.type)}"><Text>${escapeXml(entry.value)}</Text></Paragraph>`)
    }
    lines.push('    </Content>')
    lines.push('  </TitlePage>')
  }

  const tagBlock = renderTagData(project)
  if (tagBlock.length > 0) lines.push(...tagBlock)

  lines.push('</FinalDraft>')
  return `${lines.join('\n')}\n`
}

export function scriptTextFileName(title: string, extension: 'fountain' | 'fdx'): string {
  const cleaned = stripWindowsName(title).replace(/[. ]+$/g, '').trim()
  const base = cleaned.length > 0 ? cleaned : 'script'
  const suffix = `.${extension}`
  return base.toLowerCase().endsWith(suffix) ? base : `${base}${suffix}`
}

export async function saveFountainFile(project: Project): Promise<'saved' | 'aborted'> {
  return saveScriptText(exportFountain(project), project.title, 'fountain', 'text/plain;charset=utf-8')
}

export async function saveFdxFile(project: Project): Promise<'saved' | 'aborted'> {
  return saveScriptText(exportFdx(project), project.title, 'fdx', 'application/xml;charset=utf-8')
}

async function saveScriptText(
  content: string,
  title: string,
  extension: 'fountain' | 'fdx',
  mime: string,
): Promise<'saved' | 'aborted'> {
  try {
    await fileSave(new Blob([content], { type: mime }), {
      description: copy.fullName,
      extensions: [`.${extension}`],
      mimeTypes: [mime.split(';')[0] ?? 'text/plain'],
      id: `avps-script-${extension}`,
      fileName: scriptTextFileName(title, extension),
    })
    return 'saved'
  } catch (error) {
    if (isAbort(error)) return 'aborted'
    throw error
  }
}

function appendDialogue(lines: string[], block: DialogueBlock, indent: string) {
  lines.push(`${indent}<Paragraph Type="Character">${renderTextRuns(block.character)}</Paragraph>`)
  for (const item of block.items) {
    const type = item.kind === 'parenthetical' ? 'Parenthetical' : 'Dialogue'
    lines.push(`${indent}<Paragraph Type="${type}">${renderTextRuns(item.text)}</Paragraph>`)
  }
}

function renderTextRuns(text: string): string {
  const runs = parseEmphasis(text)
  return runs
    .map((run) => {
      const styles: string[] = []
      if (run.bold) styles.push('Bold')
      if (run.italic) styles.push('Italic')
      if (run.underline) styles.push('Underline')
      const attr = styles.length > 0 ? ` Style="${styles.join('+')}"` : ''
      return `<Text${attr}>${escapeXml(run.text)}</Text>`
    })
    .join('')
}

function collectTitleEntries(
  fields: ReturnType<typeof readTitlePage>['fields'],
  extra: ReturnType<typeof readTitlePage>['extra'],
): Array<{ type: string; value: string }> {
  const ordered: Array<[string, string]> = [
    ['Title', fields.title],
    ['Credit', fields.credit],
    ['Author', fields.author],
    ['Source', fields.source],
    ['Draft date', fields.draftDate],
    ['Contact', fields.contact],
    ['Notes', fields.notes],
  ]
  const out: Array<{ type: string; value: string }> = []
  for (const [type, raw] of ordered) {
    const value = raw.trim()
    if (value) out.push({ type, value })
  }
  for (const item of extra) {
    const value = item.value.trim()
    if (item.key.trim() && value) out.push({ type: item.key.trim(), value })
  }
  return out
}

function renderTagData(project: Project): string[] {
  const elements = project.elements.filter((item) => item.status === 'accepted')
  if (elements.length === 0) return []

  const usedCategoryIds = new Set<string>()
  for (const element of elements) {
    const first = element.categoryIds[0]
    if (first) usedCategoryIds.add(first)
  }
  const categories = project.categories.filter((category) => usedCategoryIds.has(category.id))

  const lines: string[] = ['  <TagData>']
  lines.push('    <TagCategories>')
  categories.forEach((category, index) => {
    lines.push(
      `      <TagCategory Id="${escapeXml(category.id)}" Name="${escapeXml(category.name)}" Number="${index + 1}" Style="Bold"/>`,
    )
  })
  lines.push('    </TagCategories>')

  lines.push('    <TagDefinitions>')
  for (const element of elements) {
    const catId = element.categoryIds[0] ?? ''
    const catAttr = catId ? ` CatId="${escapeXml(catId)}"` : ''
    lines.push(`      <TagDefinition${catAttr} Id="${escapeXml(element.id)}" Label="${escapeXml(element.name)}" Name="${escapeXml(element.name)}"/>`)
  }
  lines.push('    </TagDefinitions>')

  lines.push('    <Tags>')
  elements.forEach((element, index) => {
    lines.push(`      <Tag Number="${index + 1}" DefId="${escapeXml(element.id)}"/>`)
  })
  lines.push('    </Tags>')
  lines.push('  </TagData>')
  return lines
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function isAbort(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError'
}
