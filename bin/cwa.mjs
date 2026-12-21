#!/usr/bin/env node

import { createInterface } from 'node:readline/promises'
import { writeFile, mkdir } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { parseArgs } from 'node:util'

// ── template helpers ────────────────────────────────────────────────────────

function generateFilePath(name) {
  return `app/cwa/components/${name}/${name}.vue`
}

function generateComponentTemplate(type) {
  const lines = [
    `import type { IriProp } from '#cwa/composables/cwa-resource'`,
    ``,
    `const props = defineProps<IriProp>()`,
  ]

  if (type === 'file') {
    lines.push(
      `const { resource, exposeMeta, files } = useCwaComponent(props, [withFile()])`,
    )
  }
  else if (type === 'collection') {
    lines.push(
      `const { resource, exposeMeta, collectionItems, pageModel, totalPages, goToNextPage, goToPreviousPage, changePage, resolveResourceLink } = useCwaComponent(props, [withCollection()])`,
    )
  }
  else {
    lines.push(`const { resource, exposeMeta } = useCwaComponent(props)`)
  }

  lines.push(`defineExpose(exposeMeta)`)

  return [
    `<template>`,
    `  <!-- TODO: add your template -->`,
    `</template>`,
    ``,
    `<script setup lang="ts">`,
    ...lines,
    `</script>`,
    ``,
  ].join('\n')
}

function generateApiCommand(name, opts) {
  const flags = [
    opts.timestamped ? '--timestamped' : null,
    opts.publishable ? '--publishable' : null,
    opts.uploadable ? '--uploadable' : null,
    '--no-interaction',
  ].filter(Boolean)
  return [`php bin/console make:api-component`, name, ...flags].join(' ')
}

// ── CLI ─────────────────────────────────────────────────────────────────────

const BOLD = '\x1b[1m'
const GREEN = '\x1b[32m'
const CYAN = '\x1b[36m'
const YELLOW = '\x1b[33m'
const RESET = '\x1b[0m'
const DIM = '\x1b[2m'

function log(msg = '') {
  process.stdout.write(msg + '\n')
}
function success(msg) {
  log(`${GREEN}✓${RESET} ${msg}`)
}
function warn(msg) {
  log(`${YELLOW}${msg}${RESET}`)
}

const TYPES = ['basic', 'file', 'collection']
const BEHAVIOURS = ['timestamped', 'publishable', 'uploadable']
const NAME_PATTERN = /^[A-Z][A-Za-z0-9]+$/

const HELP = `${BOLD}cwa make:component${RESET} — scaffold a CWA component

Usage: cwa make:component [Name] [options]

With the name and --type given nothing is asked. With no flags each one is
asked in turn; when input is not a terminal nothing is ever asked.

Options:
  --type <type>                     basic, file or collection
  --timestamped, --no-timestamped   createdAt / modifiedAt (default: no)
  --publishable, --no-publishable   draft / published lifecycle (default: no)
  --uploadable, --no-uploadable     file upload (default: yes for file, else no)
  --json                            print { "file", "apiCommand" } as JSON only
  -h, --help                        show this help

Exit codes:
  0  the component was created
  1  the file already exists (it is left unchanged)
  2  a usage error: a bad name or type, an unknown flag, or a missing name or type
`

function usageError(msg) {
  process.stderr.write(`${msg}\nRun cwa make:component --help for the options.\n`)
  process.exit(2)
}

const [,, command, ...rest] = process.argv

if (command !== 'make:component') {
  log(`${BOLD}cwa${RESET} — CWA Nuxt module CLI\n`)
  log(`Usage: cwa <command>\n`)
  log(`Commands:`)
  log(`  make:component    Scaffold a new CWA component (cwa make:component --help)`)
  process.exit(command ? 1 : 0)
}

let parsed
try {
  parsed = parseArgs({
    args: rest,
    allowPositionals: true,
    options: {
      type: { type: 'string' },
      json: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
      ...Object.fromEntries(BEHAVIOURS.flatMap(b => [[b, { type: 'boolean' }], [`no-${b}`, { type: 'boolean' }]])),
    },
  })
}
catch (e) {
  usageError(e.message)
}

const { values, positionals } = parsed

if (values.help) {
  log(HELP)
  process.exit(0)
}

if (positionals.length > 1) usageError(`Expected one component name, got: ${positionals.join(' ')}`)

let name = positionals[0]
let type = values.type
const given = {}
for (const b of BEHAVIOURS) {
  if (values[b] && values[`no-${b}`]) usageError(`--${b} and --no-${b} cannot both be given.`)
  if (values[b]) given[b] = true
  else if (values[`no-${b}`]) given[b] = false
}

if (name !== undefined && !NAME_PATTERN.test(name)) usageError(`Name must be PascalCase and start with a capital letter (e.g. BlogPost), got: ${name}`)
if (type !== undefined && !TYPES.includes(type)) usageError(`--type must be one of ${TYPES.join(', ')}, got: ${type}`)

const missing = [name === undefined ? '<Name>' : null, type === undefined ? '--type' : null].filter(Boolean)
if (missing.length && !process.stdin.isTTY) usageError(`Missing ${missing.join(' and ')}: input is not a terminal, so nothing can be asked.`)

const behaviourDefault = b => b === 'uploadable' && type === 'file'
const opts = {}

if (missing.length) {
  const rl = createInterface({ input: process.stdin, output: process.stdout })

  const ask = async question => (await rl.question(question)).trim()

  const askChoice = async (question, choices) => {
    log(question)
    choices.forEach((c, i) => log(`  ${DIM}${i + 1}.${RESET} ${c.label}  ${DIM}${c.description}${RESET}`))
    while (true) {
      const answer = await ask(`Enter 1–${choices.length}: `)
      const idx = parseInt(answer) - 1
      if (idx >= 0 && idx < choices.length) return choices[idx].value
      warn(`Please enter a number between 1 and ${choices.length}.`)
    }
  }

  const askYesNo = async (question, defaultYes = false) => {
    const hint = defaultYes ? 'Y/n' : 'y/N'
    const answer = await ask(`${question} ${DIM}(${hint})${RESET} `)
    if (!answer) return defaultYes
    return answer.toLowerCase().startsWith('y')
  }

  log(`\n${BOLD}cwa make:component${RESET}\n`)

  while (name === undefined) {
    const answer = await ask(`Component name ${DIM}(PascalCase, e.g. BlogPost)${RESET}: `)
    if (NAME_PATTERN.test(answer)) name = answer
    else warn(`Name must be PascalCase and start with a capital letter (e.g. BlogPost).`)
  }

  if (type === undefined) {
    type = await askChoice(`\nComponent type:`, [
      { value: 'basic', label: 'Basic', description: 'Standard resource component' },
      { value: 'file', label: 'File', description: 'Includes withFile() plugin (uploadable file fields, files map)' },
      { value: 'collection', label: 'Collection', description: 'Includes withCollection() plugin (pagination, filters)' },
    ])
  }

  const questions = {
    timestamped: `Add --timestamped behaviour (createdAt / modifiedAt)?`,
    publishable: `Add --publishable behaviour (draft / published lifecycle)?`,
    uploadable: `Add --uploadable behaviour (file upload)?`,
  }
  log('')
  for (const b of BEHAVIOURS) {
    opts[b] = b in given ? given[b] : await askYesNo(questions[b], behaviourDefault(b))
  }

  rl.close()
}
else {
  for (const b of BEHAVIOURS) opts[b] = b in given ? given[b] : behaviourDefault(b)
}

const filePath = generateFilePath(name)
const absPath = join(process.cwd(), filePath)

if (existsSync(absPath)) {
  process.stderr.write(`File already exists: ${filePath}\n`)
  process.exit(1)
}

await mkdir(dirname(absPath), { recursive: true })
await writeFile(absPath, generateComponentTemplate(type), 'utf8')

const apiCommand = generateApiCommand(name, opts)

if (values.json) {
  log(JSON.stringify({ file: filePath, apiCommand }))
  process.exit(0)
}

log('')
success(`Created ${BOLD}${filePath}${RESET}`)
log(`\n${BOLD}Next: create the API component${RESET}`)
log(`Run in your API project:\n`)
log(`  ${CYAN}${apiCommand}${RESET}\n`)
