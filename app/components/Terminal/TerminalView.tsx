import { Text } from "@/components/Text"

import type { TerminalViewProps } from "./types"

/** Native fallback: xterm.js needs a DOM, see TerminalView.web.tsx. */
export function TerminalView(_props: TerminalViewProps) {
  return <Text tx="terminal:webOnly" />
}
