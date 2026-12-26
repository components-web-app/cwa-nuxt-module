import { createServer } from 'node:net'

const taken = new Set()

function systemPort() {
  return new Promise((resolve, reject) => {
    const probe = createServer()
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address()
      probe.close(() => resolve(port))
    })
  })
}

export async function freePort() {
  let port = await systemPort()
  while (taken.has(port)) {
    port = await systemPort()
  }
  taken.add(port)
  return port
}
