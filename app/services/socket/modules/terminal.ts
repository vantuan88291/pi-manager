import { Socket } from "socket.io-client"

import type {
  TerminalError,
  TerminalExit,
  TerminalSize,
  TerminalStartResult,
  TerminalTabs,
} from "../../../../shared/types/terminal"
import type { SocketModule } from "../types"

const REQUEST_TIMEOUT_MS = 10_000
/** Well below the message size limit of Socket.IO, so large pastes get through */
const INPUT_CHUNK_SIZE = 64 * 1024

/** `done` must be called once the chunk is rendered; the server uses it for flow control. */
type OutputCallback = (data: string, done: () => void) => void
type ExitCallback = (exit: TerminalExit) => void

class TerminalClientModule implements SocketModule {
  name = "terminal"
  private socket: Socket | null = null
  private outputCallback: OutputCallback | null = null
  private exitCallback: ExitCallback | null = null

  register(socket: Socket): void {
    this.cleanup()
    this.socket = socket
    socket.on("terminal:output", this.handleOutput)
    socket.on("terminal:exit", this.handleExit)
  }

  cleanup(): void {
    // register() runs again on every reconnect, so listeners must not pile up
    this.socket?.off("terminal:output", this.handleOutput)
    this.socket?.off("terminal:exit", this.handleExit)
    this.socket = null
  }

  subscribe(): void {}

  unsubscribe(): void {}

  onOutput(callback: OutputCallback): () => void {
    this.outputCallback = callback
    return () => {
      if (this.outputCallback === callback) this.outputCallback = null
    }
  }

  onExit(callback: ExitCallback): () => void {
    this.exitCallback = callback
    return () => {
      if (this.exitCallback === callback) this.exitCallback = null
    }
  }

  listTabs(): Promise<TerminalTabs> {
    return this.request("terminal:list", {})
  }

  /** Connects to a tab, creating it if needed. With null the server picks a free number. */
  start(size: TerminalSize, tab: number | null): Promise<TerminalStartResult> {
    return this.request("terminal:start", { ...size, tab })
  }

  /** Recent output as plain text. */
  readText(tab: number): Promise<string> {
    return this.request("terminal:read", { tab })
  }

  /** Ends the shell of a tab and everything running in it. */
  kill(tab: number): Promise<void> {
    return this.request("terminal:kill", { tab })
  }

  sendInput(data: string): void {
    let start = 0
    while (start < data.length) {
      let end = start + INPUT_CHUNK_SIZE
      // Do not split a surrogate pair (emoji) across two messages
      if (/[\uD800-\uDBFF]/.test(data.charAt(end - 1))) end += 1
      this.socket?.emit("terminal:input", data.slice(start, end))
      start = end
    }
  }

  resize(size: TerminalSize): void {
    this.socket?.emit("terminal:resize", size)
  }

  /** Disconnects from the shell, which keeps running on the Pi. */
  stop(): void {
    this.socket?.emit("terminal:stop")
  }

  private request<T>(event: string, payload: object): Promise<T> {
    return new Promise((resolve, reject) => {
      if (!this.socket) {
        reject(new Error("Not connected"))
        return
      }
      this.socket
        .timeout(REQUEST_TIMEOUT_MS)
        .emit(event, payload, (timeout: Error | null, error?: TerminalError | null, result?: T) => {
          if (timeout) reject(timeout)
          else if (error) reject(new Error(error.message))
          else resolve(result as T)
        })
    })
  }

  private handleOutput = (data: string, done: () => void) => {
    if (this.outputCallback) this.outputCallback(data, done)
    else done()
  }

  private handleExit = (exit: TerminalExit) => {
    this.exitCallback?.(exit)
  }
}

export const terminalClientModule = new TerminalClientModule()
