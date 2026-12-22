import { useEffect, useImperativeHandle, useRef } from "react"
import { FitAddon } from "@xterm/addon-fit"
import { type ITheme, Terminal } from "@xterm/xterm"
import "@xterm/xterm/css/xterm.css"

import type { TerminalViewProps } from "./types"

const TERMINAL_BACKGROUND = "#0F172A"

/** Must match the lines per wheel event configured in server/src/socket/modules/terminal.ts */
const LINES_PER_WHEEL_EVENT = 2

const TERMINAL_THEME: ITheme = {
  background: TERMINAL_BACKGROUND,
  foreground: "#E2E8F0",
  cursor: "#38BDF8",
  cursorAccent: TERMINAL_BACKGROUND,
  selectionBackground: "#334155",
  black: "#1E293B",
  red: "#F87171",
  green: "#4ADE80",
  yellow: "#FACC15",
  blue: "#60A5FA",
  magenta: "#C084FC",
  cyan: "#22D3EE",
  white: "#CBD5E1",
  brightBlack: "#64748B",
  brightRed: "#FCA5A5",
  brightGreen: "#86EFAC",
  brightYellow: "#FDE047",
  brightBlue: "#93C5FD",
  brightMagenta: "#D8B4FE",
  brightCyan: "#67E8F9",
  brightWhite: "#F8FAFC",
}

export function TerminalView({ ref, onReady, onInput, onResize }: TerminalViewProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const terminalRef = useRef<Terminal | null>(null)
  const callbacksRef = useRef({ onReady, onInput, onResize })

  useEffect(() => {
    callbacksRef.current = { onReady, onInput, onResize }
  }, [onReady, onInput, onResize])

  useImperativeHandle(
    ref,
    () => ({
      write: (data, done) => {
        if (terminalRef.current) terminalRef.current.write(data, done)
        else done?.()
      },
      reset: () => terminalRef.current?.reset(),
      focus: () => terminalRef.current?.focus(),
      isApplicationCursorMode: () => !!terminalRef.current?.modes.applicationCursorKeysMode,
    }),
    [],
  )

  useEffect(() => {
    const container = containerRef.current
    if (!container) return undefined

    const terminal = new Terminal({
      cursorBlink: true,
      // tmux handles the mouse, so selecting needs Shift, or Option on a Mac
      macOptionClickForcesSelection: true,
      fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
      fontSize: 13,
      scrollback: 5000,
      theme: TERMINAL_THEME,
      lineHeight: 1.15,
      cursorStyle: "bar",
    })
    const fitAddon = new FitAddon()
    terminal.loadAddon(fitAddon)
    terminal.open(container)
    terminalRef.current = terminal

    let isReady = false
    const fit = () => {
      // Hidden or mid-transition containers measure as 0 and would shrink the PTY
      if (!container.clientWidth || !container.clientHeight) return
      fitAddon.fit()
      if (isReady) return
      isReady = true
      callbacksRef.current.onReady({ cols: terminal.cols, rows: terminal.rows })
      terminal.focus()
    }

    terminal.onData((data) => callbacksRef.current.onInput(data))
    terminal.onResize(({ cols, rows }) => {
      if (isReady) callbacksRef.current.onResize({ cols, rows })
    })

    // Also fires on first observe, and when the on-screen keyboard resizes the page
    const observer = new ResizeObserver(fit)
    observer.observe(container)

    // xterm.js ignores touch while the remote side handles the mouse, so turn swipes into wheel events
    let lastTouchY: number | null = null
    let touchTarget: EventTarget | null = null
    const handleTouchMove = (event: TouchEvent) => {
      if (lastTouchY === null || terminal.modes.mouseTrackingMode === "none") return
      event.preventDefault()
      const { clientX, clientY } = event.touches[0]
      const step = (container.clientHeight / terminal.rows) * LINES_PER_WHEEL_EVENT
      while (Math.abs(clientY - lastTouchY) >= step) {
        const direction = clientY > lastTouchY ? -1 : 1
        lastTouchY -= direction * step
        terminal.element?.dispatchEvent(
          new WheelEvent("wheel", {
            deltaY: direction,
            deltaMode: WheelEvent.DOM_DELTA_LINE,
            clientX,
            clientY,
            bubbles: true,
            cancelable: true,
          }),
        )
      }
    }
    const releaseTouchTarget = () => {
      touchTarget?.removeEventListener("touchmove", handleTouchMove as EventListener)
      touchTarget = null
    }
    const handleTouchStart = (event: TouchEvent) => {
      releaseTouchTarget()
      lastTouchY = event.touches.length === 1 ? event.touches[0].clientY : null
      // Scrolling re-renders the touched row, and events of a detached node no longer bubble to the
      // container, so listen on the node itself
      touchTarget = event.target
      touchTarget?.addEventListener("touchmove", handleTouchMove as EventListener, {
        passive: false,
      })
    }
    container.addEventListener("touchstart", handleTouchStart, { passive: true })

    return () => {
      container.removeEventListener("touchstart", handleTouchStart)
      releaseTouchTarget()
      observer.disconnect()
      terminalRef.current = null
      terminal.dispose()
    }
  }, [])

  return <div ref={containerRef} style={containerStyle} />
}

const containerStyle = {
  flex: 1,
  minHeight: 0,
  overflow: "hidden",
  touchAction: "none",
  backgroundColor: TERMINAL_BACKGROUND,
} as const
