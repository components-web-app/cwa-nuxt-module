// @vitest-environment node
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'

const cli = fileURLToPath(new URL('../../bin/cwa.mjs', import.meta.url))
const file = 'app/cwa/components/BlogPost/BlogPost.vue'

let dir: string

function run(...args: string[]) {
  return spawnSync(process.execPath, [cli, 'make:component', ...args], { cwd: dir, input: '', encoding: 'utf8', timeout: 10000 })
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'cwa-cli-spec-'))
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

describe('cwa make:component without a terminal', () => {
  test('with the name and type, asks nothing, writes the component and prints its file and API command as JSON', () => {
    const result = run('BlogPost', '--type', 'file', '--json')

    expect(result.status).toBe(0)
    expect(JSON.parse(result.stdout)).toEqual({ file, apiCommand: 'php bin/console make:api-component BlogPost --uploadable --no-interaction' })
    expect(readFileSync(join(dir, file), 'utf8')).toContain('useCwaComponent(props, [withFile()])')
  })

  test('passes the behaviours it is given to the API command, a no- flag turning off a default', () => {
    const result = run('BlogPost', '--type', 'file', '--no-uploadable', '--publishable', '--timestamped', '--json')

    expect(result.status).toBe(0)
    expect(JSON.parse(result.stdout).apiCommand).toBe('php bin/console make:api-component BlogPost --timestamped --publishable --no-interaction')
  })

  test('exits 2 at once, naming what is missing, and writes nothing', () => {
    const result = run('--type', 'basic')

    expect(result.error).toBeUndefined()
    expect(result.status).toBe(2)
    expect(result.stderr).toContain('<Name>')
    expect(existsSync(join(dir, 'app'))).toBe(false)
  })

  test.each([
    [['blogPost', '--type', 'basic']],
    [['BlogPost', '--type', 'foo']],
    [['BlogPost', '--type', 'basic', '--colour']],
  ])('exits 2 for a usage error: %j', (args) => {
    const result = run(...args)

    expect(result.status).toBe(2)
    expect(existsSync(join(dir, 'app'))).toBe(false)
  })

  test('exits 1 and leaves the file unchanged when it already exists', () => {
    mkdirSync(join(dir, 'app/cwa/components/BlogPost'), { recursive: true })
    writeFileSync(join(dir, file), 'mine')

    const result = run('BlogPost', '--type', 'basic')

    expect(result.status).toBe(1)
    expect(readFileSync(join(dir, file), 'utf8')).toBe('mine')
  })
})

test('cwa make:component --help lists every flag and exit code', () => {
  const result = run('--help')

  expect(result.status).toBe(0)
  for (const flag of ['--type', '--timestamped', '--no-timestamped', '--publishable', '--no-publishable', '--uploadable', '--no-uploadable', '--json', '--help']) {
    expect(result.stdout).toContain(flag)
  }
  expect(result.stdout).toMatch(/0 {2}the component was created/)
  expect(result.stdout).toMatch(/1 {2}the file already exists/)
  expect(result.stdout).toMatch(/2 {2}a usage error/)
})
