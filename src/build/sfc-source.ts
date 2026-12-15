// Reads and parses each Vue file once for every build scanner.
import { babelParse, parse } from 'vue/compiler-sfc'
import type { SFCDescriptor } from 'vue/compiler-sfc'

type Program = ReturnType<typeof babelParse>['program']

export interface SfcSource {
  descriptor: SFCDescriptor
  programs: Program[]
}

export type SfcRead = SfcSource | 'could not be read' | 'could not be parsed'

export type ReadSfc = (filePath: string) => SfcRead

export function babelPlugins(lang: string | undefined): ('typescript' | 'jsx')[] {
  if (lang === 'ts') {
    return ['typescript']
  }
  if (lang === 'tsx') {
    return ['typescript', 'jsx']
  }
  if (lang === 'jsx') {
    return ['jsx']
  }
  return []
}

function parseSfc(filePath: string, source: string | undefined): SfcRead {
  if (source === undefined) {
    return 'could not be read'
  }
  const { descriptor, errors } = parse(source, { filename: filePath })
  if (errors.length) {
    return 'could not be parsed'
  }
  try {
    const programs = [descriptor.script, descriptor.scriptSetup]
      .filter(script => !!script)
      .map(script => babelParse(script.content, { sourceType: 'module', plugins: babelPlugins(script.lang) }).program)
    return { descriptor, programs }
  }
  catch {
    return 'could not be parsed'
  }
}

export function createSfcReader(readFile: (filePath: string) => string | undefined): ReadSfc {
  const parsed = new Map<string, SfcRead>()
  return (filePath) => {
    let read = parsed.get(filePath)
    if (read === undefined) {
      read = parseSfc(filePath, readFile(filePath))
      parsed.set(filePath, read)
    }
    return read
  }
}
