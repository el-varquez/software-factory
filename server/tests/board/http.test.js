import assert from 'node:assert/strict'
import { test } from 'node:test'

import { handlerOf, startServer } from '../../src/board/http.js'

const HOST = '127.0.0.1:4317'
const TAKEN = 'Port 4317 is taken: the Board page is already running, or another program holds it.'

function fakeResponse() {
  return {
    status: null,
    headers: null,
    body: null,
    writeHead(status, headers) {
      this.status = status
      this.headers = headers
    },
    end(body) {
      this.body = body
    },
  }
}

function fakeHub() {
  const joined = []
  return { joined, join: (request, response) => joined.push({ request, response }), publish() {} }
}

function setup(files = {}, { port = 4317 } = {}) {
  const hub = fakeHub()
  const read = []
  const readStatic = async file => {
    read.push(file)
    if (!(file in files)) throw new Error(`ENOENT ${file}`)
    return files[file]
  }
  return { hub, read, handle: handlerOf({ hub, readStatic, port }) }
}

async function get(handle, url, { method = 'GET', host = HOST } = {}) {
  const response = fakeResponse()
  await handle({ method, url, headers: { host } }, response)
  return response
}

const FILES = { 'index.html': '<html>', 'board.css': 'body{}', 'main.js': 'main', 'scene.js': 'scene', 'patch.js': 'patch' }

test('each fixed route answers 200 with its file and content type', async () => {
  const { handle, read } = setup(FILES)
  const routes = [
    ['/', 'index.html', 'text/html; charset=utf-8'],
    ['/board.css', 'board.css', 'text/css; charset=utf-8'],
    ['/main.js', 'main.js', 'text/javascript; charset=utf-8'],
    ['/scene.js', 'scene.js', 'text/javascript; charset=utf-8'],
    ['/patch.js', 'patch.js', 'text/javascript; charset=utf-8'],
  ]

  for (const [url, file, type] of routes) {
    const response = await get(handle, url)
    assert.equal(response.status, 200, url)
    assert.equal(response.headers['Content-Type'], type, url)
    assert.equal(response.body, FILES[file], url)
  }
  assert.deepEqual(
    read,
    routes.map(([, file]) => file),
  )
})

test('every response says no-store', async () => {
  const { handle } = setup(FILES)

  const responses = [
    await get(handle, '/'),
    await get(handle, '/nope'),
    await get(handle, '/', { method: 'POST' }),
    await get(handle, '/', { host: 'evil.example' }),
  ]

  for (const response of responses) assert.equal(response.headers['Cache-Control'], 'no-store')
})

test('a query on a route is ignored', async () => {
  const { handle } = setup(FILES)

  const response = await get(handle, '/main.js?v=2')

  assert.equal(response.status, 200)
  assert.equal(response.body, 'main')
})

test('any other path is 404 and reads no file, a path outside the list and a name on the object chain included', async () => {
  const { handle, read } = setup(FILES)

  for (const url of ['/nope', '/index.html', '/client/src/main.js', '/../package.json', '/%2e%2e/package.json', '/__proto__', '/constructor', '/stream/']) {
    const response = await get(handle, url)
    assert.equal(response.status, 404, url)
  }
  assert.deepEqual(read, [])
})

test('a method other than GET is 404, the stream included', async () => {
  const { handle, hub } = setup(FILES)

  for (const method of ['POST', 'PUT', 'DELETE', 'HEAD']) {
    assert.equal((await get(handle, '/', { method })).status, 404, method)
    assert.equal((await get(handle, '/stream', { method })).status, 404, method)
  }
  assert.deepEqual(hub.joined, [])
})

test('another Host is 403 on every route, and nothing is read or joined', async () => {
  const { handle, hub, read } = setup(FILES)

  for (const host of ['evil.example', 'localhost:4317', '127.0.0.1:4318', '127.0.0.1', null]) {
    for (const url of ['/', '/stream', '/nope']) {
      const response = await get(handle, url, { host })
      assert.equal(response.status, 403, `${host} ${url}`)
    }
  }
  assert.deepEqual(read, [])
  assert.deepEqual(hub.joined, [])
})

test('/stream joins the hub with its own request and response, and writes no head of its own', async () => {
  const { handle, hub } = setup(FILES)
  const request = { method: 'GET', url: '/stream', headers: { host: HOST } }
  const response = fakeResponse()

  await handle(request, response)

  assert.equal(hub.joined.length, 1)
  assert.equal(hub.joined[0].request, request)
  assert.equal(hub.joined[0].response, response)
  assert.equal(response.status, null)
})

test('a file that cannot be read is a 500 with no-store', async () => {
  const { handle } = setup({})

  const response = await get(handle, '/')

  assert.equal(response.status, 500)
  assert.equal(response.headers['Cache-Control'], 'no-store')
})

test('the host check uses the configured port', async () => {
  const { handle } = setup(FILES, { port: 4400 })

  assert.equal((await get(handle, '/', { host: '127.0.0.1:4400' })).status, 200)
  assert.equal((await get(handle, '/', { host: '127.0.0.1:4317' })).status, 403)
})

function fakeServer() {
  const handlers = {}
  return {
    listened: [],
    on(event, handler) {
      handlers[event] = handler
      return this
    },
    listen(...args) {
      this.listened.push(args)
    },
    emit(event, argument) {
      handlers[event]?.(argument)
    },
  }
}

function start({ open = null } = {}) {
  const server = fakeServer()
  const logged = []
  const exits = []
  const opened = []
  startServer({ server, port: 4317, open: open && (url => opened.push(url)), log: text => logged.push(text), exit: code => exits.push(code) })
  return { server, logged, exits, opened }
}

test('the server listens on port 4317 of 127.0.0.1 only', () => {
  const { server } = start()

  assert.deepEqual(server.listened, [[4317, '127.0.0.1']])
})

test('with --open the opener runs once after listening, with the page address, and not before', () => {
  const { server, opened } = start({ open: true })
  assert.deepEqual(opened, [])

  server.emit('listening')

  assert.deepEqual(opened, ['http://127.0.0.1:4317/'])
})

test('without --open nothing is opened', () => {
  const { server, opened } = start()

  server.emit('listening')

  assert.deepEqual(opened, [])
})

test('a taken port logs the line, exits with 1 and opens nothing', () => {
  const { server, logged, exits, opened } = start({ open: true })

  server.emit('error', Object.assign(new Error('listen EADDRINUSE: address already in use 127.0.0.1:4317'), { code: 'EADDRINUSE' }))

  assert.deepEqual(logged, [TAKEN])
  assert.deepEqual(exits, [1])
  assert.deepEqual(opened, [])
})

test('any other server error is not swallowed', () => {
  const { server, logged, exits } = start()

  assert.throws(() => server.emit('error', Object.assign(new Error('boom'), { code: 'EACCES' })), /boom/)
  assert.deepEqual(logged, [])
  assert.deepEqual(exits, [])
})
