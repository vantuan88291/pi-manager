import { useCallback, useEffect, useRef, useState } from "react"

import type { TerminalViewHandle } from "@/components/Terminal/types"
import { terminalClientModule } from "@/services/socket/modules/terminal"
import { load, save } from "@/utils/storage"

import type { TerminalSize } from "../../shared/types/terminal"

export type TerminalStatus =
  | "connecting"
  | "running"
  /** The shell ended */
  | "exited"
  /** Only the connection ended, the shell is still running */
  | "detached"
  | "error"
  | "endFailed"
export type ArrowKey = "A" | "B" | "C" | "D"

const LAST_TAB_KEY = "terminal.lastTab"

const getMessage = (error: unknown) => (error instanceof Error ? error.message : String(error))

export function useTerminal() {
  const viewRef = useRef<TerminalViewHandle>(null)
  const sizeRef = useRef<TerminalSize>({ cols: 80, rows: 24 })
  /** Changes whenever another tab is shown, so that late replies for the previous one are ignored */
  const requestRef = useRef(0)
  /** Mirrors the state for callbacks that run after an await or a socket event */
  const tabsRef = useRef<{ tabs: number[]; activeTab: number | null }>({
    tabs: [],
    activeTab: null,
  })
  /** Empty until loaded from the server */
  const [tabs, setTabs] = useState<number[]>([])
  const [maxTabs, setMaxTabs] = useState(1)
  /** Null while a new tab is being created */
  const [activeTab, setActiveTab] = useState<number | null>(null)
  const [status, setStatus] = useState<TerminalStatus>("connecting")
  const [error, setError] = useState<string | null>(null)
  const [isCtrlActive, setIsCtrlActive] = useState(false)
  /** Plain-text output shown for selecting and copying; null when closed */
  const [copyText, setCopyText] = useState<string | null>(null)

  const updateTabs = useCallback((nextTabs: number[], nextActiveTab: number | null) => {
    tabsRef.current = { tabs: nextTabs, activeTab: nextActiveTab }
    setTabs(nextTabs)
    setActiveTab(nextActiveTab)
  }, [])

  useEffect(() => {
    const unsubOutput = terminalClientModule.onOutput((data, done) => {
      if (viewRef.current) viewRef.current.write(data, done)
      else done()
    })

    return () => {
      requestRef.current += 1
      unsubOutput()
      terminalClientModule.stop()
    }
  }, [])

  const beginRequest = useCallback(() => {
    requestRef.current += 1
    setStatus("connecting")
    setError(null)
    setIsCtrlActive(false)
    setCopyText(null)
    viewRef.current?.reset()
    return requestRef.current
  }, [])

  /** Shows a tab. With null the server creates a new one. */
  const openTab = useCallback(
    async (tab: number | null) => {
      const request = beginRequest()
      updateTabs(tabsRef.current.tabs, tab)
      try {
        const result = await terminalClientModule.start(sizeRef.current, tab)
        if (request !== requestRef.current) return
        updateTabs(result.tabs.length ? result.tabs : [result.tab], result.tab)
        setMaxTabs(result.maxTabs)
        setStatus("running")
        save(LAST_TAB_KEY, result.tab)
        // The container may have been resized while the shell was starting
        terminalClientModule.resize(sizeRef.current)
        viewRef.current?.focus()
      } catch (err) {
        if (request !== requestRef.current) return
        setError(getMessage(err))
        setStatus("error")
      }
    },
    [beginRequest, updateTabs],
  )

  const loadTabs = useCallback(async () => {
    const request = beginRequest()
    try {
      const result = await terminalClientModule.listTabs()
      if (request !== requestRef.current) return
      const available = result.tabs.length ? result.tabs : [1]
      const lastTab = load<number>(LAST_TAB_KEY)
      setMaxTabs(result.maxTabs)
      updateTabs(available, null)
      openTab(lastTab && available.includes(lastTab) ? lastTab : available[0])
    } catch (err) {
      if (request !== requestRef.current) return
      setError(getMessage(err))
      setStatus("error")
    }
  }, [beginRequest, openTab, updateTabs])

  /** Drops an ended tab, showing the one next to it if it was active. Returns false for the last. */
  const removeTab = useCallback(
    (tab: number) => {
      const current = tabsRef.current
      const remaining = current.tabs.filter((other) => other !== tab)
      if (!remaining.length) return false
      updateTabs(remaining, current.activeTab)
      if (current.activeTab === tab) {
        openTab(remaining.filter((other) => other < tab).pop() ?? remaining[0])
      }
      return true
    },
    [openTab, updateTabs],
  )

  useEffect(
    () =>
      terminalClientModule.onExit(({ tab, isRunning }) => {
        if (isRunning) {
          if (tab === tabsRef.current.activeTab) setStatus("detached")
        } else if (!removeTab(tab)) {
          setStatus("exited")
        }
      }),
    [removeTab],
  )

  const handleReady = useCallback(
    (size: TerminalSize) => {
      sizeRef.current = size
      loadTabs()
    },
    [loadTabs],
  )

  const selectTab = useCallback(
    (tab: number) => {
      if (tab !== tabsRef.current.activeTab) openTab(tab)
      else viewRef.current?.focus()
    },
    [openTab],
  )

  const addTab = useCallback(() => openTab(null), [openTab])

  const restart = useCallback(() => {
    if (tabsRef.current.tabs.length) openTab(tabsRef.current.activeTab)
    else loadTabs()
  }, [loadTabs, openTab])

  /** Ends a tab. Returns true if it was the last one. */
  const endTab = useCallback(
    async (tab: number) => {
      try {
        await terminalClientModule.kill(tab)
      } catch (err) {
        setError(getMessage(err))
        setStatus("endFailed")
        return false
      }
      return !removeTab(tab)
    },
    [removeTab],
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
    const tab = tabsRef.current.activeTab
    if (tab === null) return
    const request = requestRef.current
    const text = await terminalClientModule.readText(tab).catch(() => "")
    if (request === requestRef.current) setCopyText(text)
  }, [])

  const closeCopyView = useCallback(() => {
    setCopyText(null)
    viewRef.current?.focus()
  }, [])

  const toggleCtrl = useCallback(() => {
    setIsCtrlActive((prev) => !prev)
    viewRef.current?.focus()
  }, [])

  return {
    viewRef,
    status,
    error,
    isCtrlActive,
    tabs,
    activeTab,
    hasTabs: maxTabs > 1,
    canAddTab: tabs.length > 0 && tabs.length < maxTabs,
    selectTab,
    addTab,
    restart,
    handleReady,
    handleResize,
    handleInput,
    sendKey,
    sendArrow,
    toggleCtrl,
    endTab,
    copyText,
    openCopyView,
    closeCopyView,
  }
}
