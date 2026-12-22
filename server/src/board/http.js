export const ADDRESS = '127.0.0.1'
const hostOf = port => `${ADDRESS}:${port}`
export const urlOf = port => `http://${hostOf(port)}/`
export const takenTextOf = port => `Port ${port} is taken: the Board page is already running, or another program holds it.`

const HTML = 'text/html; charset=utf-8'
const CSS = 'text/css; charset=utf-8'
const SCRIPT = 'text/javascript; charset=utf-8'
const TEXT = 'text/plain; charset=utf-8'

const STATIC_ROUTES = {
  '/': { file: 'index.html', type: HTML },
  '/board.css': { file: 'board.css', type: CSS },
  '/main.js': { file: 'main.js', type: SCRIPT },
  '/scene.js': { file: 'scene.js', type: SCRIPT },
  '/patch.js': { file: 'patch.js', type: SCRIPT },
}
const STREAM_ROUTE = '/stream'

function send(response, status, body, type = TEXT) {
  response.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' })
  response.end(body)
}

const pathOf = request => request.url.split('?')[0]

export function handlerOf({ hub, readStatic, port }) {
  async function serve(response, route) {
    try {
      send(response, 200, await readStatic(route.file), route.type)
    } catch {
      send(response, 500, 'Server error')
    }
  }

  return async (request, response) => {
    if (request.headers.host !== hostOf(port)) return send(response, 403, 'Forbidden')
    if (request.method !== 'GET') return send(response, 404, 'Not found')
    const path = pathOf(request)
    if (path === STREAM_ROUTE) return hub.join(request, response)
    if (Object.hasOwn(STATIC_ROUTES, path)) return serve(response, STATIC_ROUTES[path])
    return send(response, 404, 'Not found')
  }
}

export function startServer({ server, port, open, log, exit }) {
  server.on('error', error => {
    if (error.code !== 'EADDRINUSE') throw error
    log(takenTextOf(port))
    exit(1)
  })
  if (open) server.on('listening', () => open(urlOf(port)))
  server.listen(port, ADDRESS)
}
