import { useCallback, useEffect, useRef, useState } from "react"

import type { TerminalViewHandle } from "@/components/Terminal/types"
import { terminalClientModule } from "@/services/socket/modules/terminal"

import type { TerminalSize } from "../../shared/types/terminal"

export type TerminalStatus = "connecting" | "running" | "exited" | "error"
export type ArrowKey = "A" | "B" | "C" | "D"

export function useTerminal() {
  const viewRef = useRef<TerminalViewHandle>(null)
  const sizeRef = useRef<TerminalSize>({ cols: 80, rows: 24 })
  const [status, setStatus] = useState<TerminalStatus>("connecting")
  const [error, setError] = useState<string | null>(null)
  const [isCtrlActive, setIsCtrlActive] = useState(false)
  /** Plain-text output shown for selecting and copying; null when closed */
  const [copyText, setCopyText] = useState<string | null>(null)

  useEffect(() => {
    const unsubOutput = terminalClientModule.onOutput((data, done) => {
      if (viewRef.current) viewRef.current.write(data, done)
      else done()
    })
    const unsubExit = terminalClientModule.onExit(() => setStatus("exited"))

    return () => {
      unsubOutput()
      unsubExit()
      terminalClientModule.stop()
    }
  }, [])

  const start = useCallback(async () => {
    setStatus("connecting")
    setError(null)
    viewRef.current?.reset()
    try {
      await terminalClientModule.start(sizeRef.current)
      setStatus("running")
      // The container may have been resized while the shell was starting
      terminalClientModule.resize(sizeRef.current)
      viewRef.current?.focus()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      setStatus("error")
    }
  }, [])

  const handleReady = useCallback(
    (size: TerminalSize) => {
      sizeRef.current = size
      start()
    },
    [start],
  )

  const handleResize = useCallback((size: TerminalSize) => {
    sizeRef.current = size
    terminalClientModule.resize(size)
  }, [])

  const handleInput = useCallback(
    (data: string) => {
      const isCtrlCombo = isCtrlActive && /^[a-z@[\\\]^_]$/i.test(data)
      if (isCtrlActive) setIsCtrlActive(false)
      terminalClientModule.sendInput(
        isCtrlCombo ? String.fromCharCode(data.toUpperCase().charCodeAt(0) & 0x1f) : data,
      )
    },
    [isCtrlActive],
  )

  const sendKey = useCallback((data: string) => {
    setIsCtrlActive(false)
    terminalClientModule.sendInput(data)
    viewRef.current?.focus()
  }, [])

  const sendArrow = useCallback(
    (key: ArrowKey) => {
      if (isCtrlActive) sendKey(`\x1b[1;5${key}`)
      else sendKey(`\x1b${viewRef.current?.isApplicationCursorMode() ? "O" : "["}${key}`)
    },
    [isCtrlActive, sendKey],
  )

  const openCopyView = useCallback(async () => {
    try {
      setCopyText(await terminalClientModule.readText())
    } catch {
      setCopyText("")
    }
  }, [])

  const closeCopyView = useCallback(() => {
    setCopyText(null)
    viewRef.current?.focus()
  }, [])

  const endSession = useCallback(() => terminalClientModule.kill(), [])

  const toggleCtrl = useCallback(() => {
    setIsCtrlActive((prev) => !prev)
    viewRef.current?.focus()
  }, [])

  return {
    viewRef,
    status,
    error,
    isCtrlActive,
    start,
    handleReady,
    handleResize,
    handleInput,
    sendKey,
    sendArrow,
    toggleCtrl,
    endSession,
    copyText,
    openCopyView,
    closeCopyView,
  }
}
