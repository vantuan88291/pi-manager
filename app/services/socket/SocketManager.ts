import { io, Socket } from "socket.io-client"

import { getBackendBaseUrl } from "@/utils/backendBaseUrl"

import type { SocketModule, ConnectionState, TelegramUser } from "./types"

/** Same origin as REST (getBackendBaseUrl). */
const getSocketUrl = () => getBackendBaseUrl()

class SocketManager {
  private socket: Socket | null = null
  private modules: Map<string, SocketModule> = new Map()
  private sessionToken: string | null = null
  private initData: string | null = null
  private state: ConnectionState = {
    status: "disconnected",
    isAuthenticated: false,
    user: null,
    error: null,
  }
  private listeners: Set<(state: ConnectionState) => void> = new Set()

  getState(): ConnectionState {
    return { ...this.state }
  }

  subscribe(listener: (state: ConnectionState) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private notify() {
    this.listeners.forEach((l) => l(this.getState()))
  }

  registerModule(mod: SocketModule) {
    this.modules.set(mod.name, mod)
  }

  connect(initData?: string) {
    this.initData = initData ?? this.initData
    if (this.socket) {
      // One socket for the lifetime of the app: a second one would stay open next to the first, and
      // either of them dropping would log the user out. Only a refused socket needs a manual retry.
      if (!this.socket.active) {
        this.state = { ...this.state, status: "connecting", error: null }
        this.notify()
        this.socket.connect()
      }
      return
    }

    console.log(
      "[SocketManager] Connect called with initData:",
      initData ? "YES (length: " + initData.length + ")" : "NO",
    )
    if (initData) {
      console.log("[SocketManager] initData preview:", initData.substring(0, 100) + "...")
    }

    this.state = { ...this.state, status: "connecting", error: null }
    this.notify()

    const url = getSocketUrl()
    console.log("[SocketManager] Connecting to:", url)
    this.socket = io(url, {
      autoConnect: false,
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 30000,
      timeout: 10000,
      transports: ["websocket", "polling"],
      // Evaluated on every (re)connect
      auth: (callback) => {
        if (this.sessionToken) callback({ sessionToken: this.sessionToken })
        else callback(this.initData ? { initData: this.initData } : {})
      },
    })
    this.attachHandlers(this.socket)
    this.socket.connect()
  }

  private attachHandlers(socket: Socket) {
    // Also drops the listeners of the modules, which register again on every connect
    socket.off()

    socket.on("connect", () => {
      this.state = { ...this.state, status: "connected", error: null }
      this.notify()
      this.modules.forEach((mod) => mod.register(socket))
    })

    socket.on(
      "auth:success",
      ({ user, sessionToken }: { user: TelegramUser; sessionToken: string }) => {
        this.sessionToken = sessionToken
        this.state = {
          ...this.state,
          isAuthenticated: true,
          user,
          error: null,
        }
        this.notify()
      },
    )

    socket.on("disconnect", () => {
      this.state = { ...this.state, status: "disconnected", isAuthenticated: false }
      this.notify()
      this.modules.forEach((mod) => mod.cleanup())
      this.attachHandlers(socket)
    })

    socket.on("connect_error", (err: Error) => {
      if (err.message === "SESSION_EXPIRED" && this.initData) {
        this.sessionToken = null
        // Socket.IO does not retry by itself after the server refused a connection
        socket.connect()
        return
      }
      this.state = {
        ...this.state,
        status: "error",
        isAuthenticated: false,
        error: err.message,
      }
      this.notify()
    })
  }

  disconnect() {
    if (!this.socket) return
    this.socket.disconnect()
    this.socket = null
    this.sessionToken = null
    this.state = {
      status: "disconnected",
      isAuthenticated: false,
      user: null,
      error: null,
    }
    this.notify()
  }

  subscribeToModule(moduleName: string) {
    this.socket?.emit("module:subscribe", { module: moduleName })
    this.modules.get(moduleName)?.subscribe()
  }

  unsubscribeFromModule(moduleName: string) {
    this.socket?.emit("module:unsubscribe", { module: moduleName })
    this.modules.get(moduleName)?.unsubscribe()
  }

  getSocket(): Socket | null {
    return this.socket
  }

  /** Same token the server expects on REST (`Authorization: Bearer`). */
  getSessionToken(): string | null {
    return this.sessionToken
  }
}

export const socketManager = new SocketManager()
