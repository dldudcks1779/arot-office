/** Starts the process that hears with Node alone, as the app does with Electron. */
import { fork } from 'node:child_process'
import type { Message } from '../src/messages'
import type { HostProcess } from '../src/process'

export function nodeHost(script: string): HostProcess {
  const child = fork(script, { stdio: 'ignore' })
  return {
    pid: () => child.pid,
    onSpawn: (handler) => void child.on('spawn', handler),
    send: (task) => void child.send(task),
    onMessage: (handler) => void child.on('message', (message) => handler(message as Message)),
    onExit: (handler) => void child.on('exit', handler),
    kill: () => void child.kill('SIGKILL'),
  }
}
