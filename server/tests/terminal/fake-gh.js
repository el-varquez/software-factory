import childProcess from 'node:child_process'
import { syncBuiltinESMExports } from 'node:module'
import { promisify } from 'node:util'

const answers = JSON.parse(process.env.FAKE_GH)
const REPO_INDEX = 3
const STATE_INDEX = 5

async function fakeGh(file, args) {
  if (file !== 'gh') throw new Error(`fake-gh cannot run ${file}`)
  const key = `${args[REPO_INDEX]} ${args[STATE_INDEX]}`
  return { stdout: JSON.stringify(answers[key] ?? []), stderr: '' }
}

function execFileStub() {
  throw new Error('fake-gh answers only promisified execFile calls')
}

execFileStub[promisify.custom] = fakeGh
childProcess.execFile = execFileStub
syncBuiltinESMExports()
