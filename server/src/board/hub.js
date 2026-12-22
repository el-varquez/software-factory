const RETRY = 'retry: 1000\n\n'
const STREAM_HEADERS = { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'keep-alive' }

const eventOf = json => `data: ${json}\n\n`

export function createHub() {
  const clients = new Set()
  let last = null

  return {
    publish(view) {
      const json = JSON.stringify(view)
      if (json === last) return
      last = json
      for (const client of clients) client.write(eventOf(json))
    },
    join(_request, response) {
      response.writeHead(200, STREAM_HEADERS)
      response.write(last === null ? RETRY : RETRY + eventOf(last))
      clients.add(response)
      response.on('close', () => clients.delete(response))
    },
  }
}
