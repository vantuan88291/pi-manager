export interface TerminalSize {
  cols: number
  rows: number
}

export interface TerminalStartOptions extends TerminalSize {
  /** Tab number, or null for a new tab */
  tab: number | null
}

export interface TerminalTabs {
  /** Numbers of the running tabs */
  tabs: number[]
  /** 1 when the server cannot keep several tabs running */
  maxTabs: number
}

export interface TerminalStartResult extends TerminalTabs {
  /** The tab that was opened */
  tab: number
}

export interface TerminalError {
  code: "FORBIDDEN" | "INVALID_PAYLOAD" | "SPAWN_FAILED" | "TAB_LIMIT" | "TMUX_FAILED"
  message: string
}

export interface TerminalExit {
  tab: number
  exitCode: number
  /** True when only the connection ended and the shell is still running */
  isRunning: boolean
}
