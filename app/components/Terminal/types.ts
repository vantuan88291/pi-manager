import type { Ref } from "react"

import type { TerminalSize } from "../../../shared/types/terminal"

export interface TerminalViewHandle {
  write: (data: string, done?: () => void) => void
  reset: () => void
  focus: () => void
  /** Full-screen apps such as vim switch arrow keys to application mode. */
  isApplicationCursorMode: () => boolean
}

export interface TerminalViewProps {
  ref?: Ref<TerminalViewHandle>
  /** Called once, when the terminal is mounted and measured. */
  onReady: (size: TerminalSize) => void
  onInput: (data: string) => void
  onResize: (size: TerminalSize) => void
}
