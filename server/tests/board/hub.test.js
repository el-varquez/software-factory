import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createHub } from '../../src/board/hub.js'

const VIEW = { stamp: 'Mon 7 Dec, 14:49', sessions: [] }
const OTHER = { stamp: 'Mon 7 Dec, 14:50', sessions: [] }

function fakeResponse() {
  const closers = []
  return {
    head: null,
    chunks: [],
    writeHead(status, headers) {
      this.head = { status, headers }
    },
    write(text) {
      this.chunks.push(text)
    },
    on(event, listener) {
      if (event === 'close') closers.push(listener)
    },
    close() {
      closers.forEach(listener => listener())
    },
    text() {
      return this.chunks.join('')
    },
  }
}

const eventOf = view => `data: ${JSON.stringify(view)}\n\n`

test('a join gets an event-stream head, no caching, and retry: 1000', () => {
  const hub = createHub()
  const response = fakeResponse()

  hub.join({}, response)

  assert.equal(response.head.status, 200)
  assert.match(response.head.headers['Content-Type'], /^text\/event-stream/)
  assert.equal(response.head.headers['Cache-Control'], 'no-store')
  assert.equal(response.text(), 'retry: 1000\n\n')
})

test('a join after a publish gets retry: 1000 and then the last view as one unnamed data event', () => {
  const hub = createHub()
  hub.publish(VIEW)
  hub.publish(OTHER)
  const response = fakeResponse()

  hub.join({}, response)

  assert.equal(response.text(), `retry: 1000\n\n${eventOf(OTHER)}`)
})

test('a published view reaches a joined client as one data event holding its JSON', () => {
  const hub = createHub()
  const response = fakeResponse()
  hub.join({}, response)

  hub.publish(VIEW)

  assert.equal(response.text(), `retry: 1000\n\n${eventOf(VIEW)}`)
})

test('a view equal to the last one writes nothing', () => {
  const hub = createHub()
  const first = fakeResponse()
  hub.join({}, first)
  hub.publish(VIEW)
  const writes = first.chunks.length

  hub.publish({ ...VIEW })

  assert.equal(first.chunks.length, writes)
})

test('a view that differs again after an equal one is written', () => {
  const hub = createHub()
  const response = fakeResponse()
  hub.join({}, response)
  hub.publish(VIEW)
  hub.publish(VIEW)

  hub.publish(OTHER)

  assert.equal(response.text(), `retry: 1000\n\n${eventOf(VIEW)}${eventOf(OTHER)}`)
})

test('two clients both get a new view', () => {
  const hub = createHub()
  const one = fakeResponse()
  const two = fakeResponse()
  hub.join({}, one)
  hub.join({}, two)

  hub.publish(VIEW)

  assert.equal(one.text(), `retry: 1000\n\n${eventOf(VIEW)}`)
  assert.equal(two.text(), `retry: 1000\n\n${eventOf(VIEW)}`)
})

test('a client whose response closed gets nothing more, and the other still does', () => {
  const hub = createHub()
  const gone = fakeResponse()
  const staying = fakeResponse()
  hub.join({}, gone)
  hub.join({}, staying)
  hub.publish(VIEW)

  gone.close()
  hub.publish(OTHER)

  assert.equal(gone.text(), `retry: 1000\n\n${eventOf(VIEW)}`)
  assert.equal(staying.text(), `retry: 1000\n\n${eventOf(VIEW)}${eventOf(OTHER)}`)
})
