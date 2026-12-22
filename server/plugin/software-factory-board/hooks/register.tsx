import type { Register } from 'claude-code'

import { registerBoard } from './board'
import { registerReporter } from './reporter'

export const register: Register = on => {
  registerReporter(on)
  registerBoard(on)
}
