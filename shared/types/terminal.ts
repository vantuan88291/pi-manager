export interface TerminalSize {
  cols: number
  rows: number
}

export interface TerminalError {
  code: "FORBIDDEN" | "INVALID_PAYLOAD" | "SPAWN_FAILED"
  message: string
}

export interface TerminalExit {
  exitCode: number
}
