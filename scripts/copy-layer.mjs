import { cpSync } from 'node:fs'

cpSync('src/layer', 'dist/layer', { recursive: true, filter: path => !/\.spec\./.test(path) })
