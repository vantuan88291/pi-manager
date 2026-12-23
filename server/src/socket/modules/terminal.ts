import { execFileSync } from "node:child_process"
import { existsSync, statSync } from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"
import { fileURLToPath } from "node:url"
import type { IPty } from "node-pty"
import type { Server, Socket } from "socket.io"
import { z } from "zod"
import { whitelist } from "../../auth/whitelist.js"
import type { ServerSocketModule } from "../types.js"
import type {
  TerminalError,
  TerminalExit,
  TerminalStartResult,
  TerminalTabs,
} from "../../../../shared/types/terminal.js"

const MAX_TERMINAL_TABS = 5

// Flow control: stop reading from the PTY while the client is this far behind (characters)
const PAUSE_THRESHOLD = 256 * 1024
const RESUME_THRESHOLD = 64 * 1024

const clampedInt = (min: number, max: number) =>
  z
    .number()
    .int()
    .positive()
    .transform((value) => Math.min(Math.max(value, min), max))
const sizeSchema = z.object({ cols: clampedInt(2, 500), rows: clampedInt(1, 300) })
const tabNumber = z.number().int().min(1).max(MAX_TERMINAL_TABS)
const tabSchema = z.object({ tab: tabNumber })
const startSchema = sizeSchema.and(z.object({ tab: tabNumber.nullable() }))
const inputSchema = z.string().min(1).max(512 * 1024)

// This file is in <repo>/server/{src,dist}/socket/modules
const REPO_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..")
// Start directory: <workspace>/code when the repo is in <workspace>/code/reactnative/pi-manager
const CODE_DIR = path.resolve(REPO_DIR, "../..")

const ZSH_PATH = "/usr/bin/zsh"
const TMUX_PATH = "/usr/bin/tmux"

/** SGR mouse report, sent by xterm.js for wheel and click events */
const MOUSE_REPORT = /^\x1b\[<\d/

type Ack<T> = (error: TerminalError | null, result?: T) => void

interface Connection {
  terminal: IPty
  tab: number
}

/** One terminal connection per socket */
const connections = new Map<string, Connection>()

/** Sessions that may be scrolled back. Shared by all devices attached to the same session. */
const scrolledSessions = new Set<string>()

/**
 * This shell can sudo to root, so it is stricter than the rest of the app: dev/DEBUG sessions (user id 0)
 * are refused, and the whitelist is checked again because sessions outlive whitelist changes.
 */
function canUseTerminal(socket: Socket): boolean {
  const userId = socket.data.user?.id
  return (
    !!process.env.TELEGRAM_BOT_TOKEN &&
    typeof userId === "number" &&
    userId > 0 &&
    whitelist.isAllowed(userId)
  )
}

/** Owner of the repo, i.e. the regular user of this Pi. Never root: that has to go through sudo. */
function getShellUser() {
  const uid = process.getuid?.() || statSync(REPO_DIR).uid
  if (uid === 0) throw new Error(`Refusing to open a root shell: ${REPO_DIR} is owned by root`)
  const entry = execFileSync("getent", ["passwd", String(uid)], { encoding: "utf-8" })
  const [name, , , gid, , home, shell] = entry.trim().split(":")
  // Prefer zsh once the user has set it up, without changing their system login shell
  const hasZsh = existsSync(ZSH_PATH) && existsSync(path.join(home, ".zshrc"))
  return { uid, gid, name, home, shell: hasZsh ? ZSH_PATH : shell || "/bin/bash" }
}

interface ShellContext {
  cwd: string
  env: Record<string, string>
  shell: string
  /** Prefixes a command so it runs as the regular user */
  asUser: (command: string[]) => [string, string[]]
}

/**
 * Runs everything as the regular user, so nvm, aliases and CLI logins work as in a normal terminal
 * and new files are not owned by root. Root is still available through sudo.
 */
function getShellContext(): ShellContext {
  const user = getShellUser()
  const cwd = statSync(CODE_DIR).uid === user.uid ? CODE_DIR : REPO_DIR
  // setpriv execs directly; su/runuser stay in between and swallow the hangup on close
  const prefix =
    process.getuid?.() === 0
      ? ["setpriv", `--reuid=${user.uid}`, `--regid=${user.gid}`, "--init-groups"]
      : []

  return {
    cwd,
    shell: user.shell,
    asUser: (command) => {
      const [file, ...args] = [...prefix, ...command]
      return [file, args]
    },
    // Built from scratch so server secrets (bot token, gateway token) do not leak into the shell
    env: {
      TERM: "xterm-256color",
      COLORTERM: "truecolor",
      LANG: process.env.LANG ?? "C.UTF-8",
      PATH: "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
      HOME: user.home,
      USER: user.name,
      LOGNAME: user.name,
      SHELL: user.shell,
      // Needed by `systemctl --user`
      XDG_RUNTIME_DIR: `/run/user/${user.uid}`,
    },
  }
}

// Own socket and no config file, so the user's own tmux sessions and ~/.tmux.conf stay separate
const TMUX = [TMUX_PATH, "-u", "-L", "pi-manager", "-f", "/dev/null"]

/** tmux is only used to keep the shell alive, so everything visible about it is turned off. */
function getOptionCommands(): string[] {
  const options = [
    ["status", "off"],
    ["prefix", "None"],
    ["escape-time", "10"],
    ["history-limit", "10000"],
    ["default-terminal", "tmux-256color"],
    ["terminal-features", "xterm*:RGB:title"],
    // tmux holds the only complete scrollback, so wheel and touch scrolling go through it
    ["mouse", "on"],
  ]
  const wheel = (key: string, command: string) =>
    ["bind-key", "-T", "copy-mode", key, "send-keys", "-X", "-N", "2", command, ";"]
  // Mouse actions other than scrolling (menus, tmux selections) would only get in the way
  const unboundKeys = ["MouseDrag1Pane", "MouseDown3Pane", "DoubleClick1Pane", "TripleClick1Pane"]
  return [
    "start-server",
    ";",
    ...options.flatMap(([name, value]) => ["set-option", "-g", name, value, ";"]),
    ...wheel("WheelUpPane", "scroll-up"),
    ...wheel("WheelDownPane", "scroll-down"),
    ...unboundKeys.flatMap((key) => ["unbind-key", "-T", "root", key, ";"]),
  ]
}

/** Throws when tmux reports an error, times out or cannot be started. */
function execTmux(args: string[]): string {
  const { asUser, env } = getShellContext()
  const [file, fileArgs] = asUser([...TMUX, ...args])
  return execFileSync(file, fileArgs, {
    env: env as NodeJS.ProcessEnv,
    encoding: "utf-8",
    timeout: 5000,
    maxBuffer: 16 * 1024 * 1024,
    stdio: ["ignore", "pipe", "ignore"],
  })
}

/** For commands on a session that may not exist: returns null if tmux says so, throws otherwise. */
function queryTmux(args: string[]): string | null {
  try {
    return execTmux(args)
  } catch (error: any) {
    if (error.status === 1) return null
    throw error
  }
}

/** Recent output as plain text, with wrapped lines joined so that long URLs stay in one piece. */
function readText(session: string): string {
  const text = queryTmux(["capture-pane", "-p", "-J", "-S", "-1000", "-t", `=${session}:`]) ?? ""
  return text.replace(/[ \t]+$/gm, "").trimEnd()
}

/** Typing while scrolled back should go to the shell, not to tmux's copy mode. */
function leaveScrollback(session: string) {
  scrolledSessions.delete(session)
  const target = `=${session}:`
  const cancel = `send-keys -t '${target}' -X cancel`
  queryTmux(["if-shell", "-F", "-t", target, "#{pane_in_mode}", cancel])
}

const hasTmux = () => existsSync(TMUX_PATH)

/** One tmux session per tab. Tab 1 has no suffix. */
const getSessionName = (userId: number, tab: number) =>
  tab === 1 ? `user-${userId}` : `user-${userId}-${tab}`

function getTabs(userId: number): TerminalTabs {
  // A plain shell ends when its connection closes, so there is nothing to switch between
  if (!hasTmux()) return { tabs: [1], maxTabs: 1 }
  const names = queryTmux(["list-sessions", "-F", "#{session_name}"]) ?? ""
  const sessions = new Set(names.split("\n"))
  const all = Array.from({ length: MAX_TERMINAL_TABS }, (_, index) => index + 1)
  return {
    tabs: all.filter((tab) => sessions.has(getSessionName(userId, tab))),
    maxTabs: MAX_TERMINAL_TABS,
  }
}

function openTerminal(session: string, size: { cols: number; rows: number }): IPty {
  const context = getShellContext()
  // Loaded on first use: it is a native module, and a broken build must not take the server down
  const pty = createRequire(import.meta.url)("node-pty") as typeof import("node-pty")

  let command = [context.shell, "-l"]
  if (hasTmux()) {
    if (queryTmux(["has-session", "-t", `=${session}`]) === null) {
      // Created before attaching, so that a second device asking for a new tab sees it as taken
      const { cols, rows } = size
      const newSession = ["new-session", "-d", "-s", session, "-c", context.cwd]
      execTmux([...getOptionCommands(), ...newSession, "-x", String(cols), "-y", String(rows)])
    } else {
      // tmux stays scrolled back while nobody is attached
      leaveScrollback(session)
    }
    command = [...TMUX, "attach-session", "-t", `=${session}`]
  }

  const [file, args] = context.asUser(command)
  return pty.spawn(file, args, {
    name: "xterm-256color",
    cwd: context.cwd,
    env: context.env,
    ...size,
  })
}

/** Closes the connection to the shell. With tmux the shell itself keeps running. */
function closeTerminal(socket: Socket) {
  const connection = connections.get(socket.id)
  if (!connection) return
  connections.delete(socket.id)
  try {
    connection.terminal.kill()
  } catch {
    // Already exited
  }
  console.log(`[terminal] closed: ${socket.id} (tab ${connection.tab})`)
}

/** For users who were removed from the whitelist while connected. */
function revokeTerminal(socket: Socket, tab: number) {
  closeTerminal(socket)
  socket.emit("terminal:exit", { tab, exitCode: 1, isRunning: true } satisfies TerminalExit)
  console.warn(`[terminal] access revoked for user ${socket.data.user?.id}`)
}

function isTabRunning(userId: number, tab: number): boolean {
  if (!hasTmux()) return false
  try {
    return getTabs(userId).tabs.includes(tab)
  } catch {
    return true // Unknown: keep the tab visible rather than hide a running shell
  }
}

function pipeOutput(socket: Socket, connection: Connection) {
  const { terminal, tab } = connection
  let pending = 0
  let isPaused = false

  terminal.onData((data) => {
    if (connections.get(socket.id) !== connection) return
    if (!canUseTerminal(socket)) {
      revokeTerminal(socket, tab)
      return
    }
    pending += data.length
    if (!isPaused && pending > PAUSE_THRESHOLD) {
      isPaused = true
      terminal.pause()
    }
    socket.emit("terminal:output", data, () => {
      pending -= data.length
      if (isPaused && pending < RESUME_THRESHOLD) {
        isPaused = false
        terminal.resume()
      }
    })
  })

  terminal.onExit(({ exitCode }) => {
    if (connections.get(socket.id) !== connection) return
    connections.delete(socket.id)
    const isRunning = isTabRunning(socket.data.user.id, tab)
    socket.emit("terminal:exit", { tab, exitCode, isRunning } satisfies TerminalExit)
    console.log(`[terminal] tab ${tab} ended: ${socket.id} (code ${exitCode})`)
  })
}

export const terminalModule: ServerSocketModule = {
  name: "terminal",

  register(socket: Socket, _io: Server) {
    /** Registers a request that is only for allowed users, and turns exceptions into error replies. */
    const onRequest = <T, R>(
      event: string,
      schema: z.ZodType<T, z.ZodTypeDef, unknown>,
      handler: (payload: T, userId: number) => R,
    ) => {
      socket.on(event, (payload: unknown, ack?: Ack<R>) => {
        const reply: Ack<R> = (error, result) => {
          if (typeof ack === "function") ack(error, result)
        }
        if (!canUseTerminal(socket)) {
          console.warn(`[terminal] refused for user ${socket.data.user?.id}`)
          reply({ code: "FORBIDDEN", message: "Terminal requires a whitelisted Telegram login" })
          return
        }
        const parsed = schema.safeParse(payload)
        if (!parsed.success) {
          reply({ code: "INVALID_PAYLOAD", message: parsed.error.message })
          return
        }
        try {
          reply(null, handler(parsed.data, socket.data.user.id))
        } catch (error: any) {
          console.error(`[terminal] ${event} failed:`, error.message)
          reply({ code: error.terminalCode ?? "TMUX_FAILED", message: error.message })
        }
      })
    }

    onRequest("terminal:list", z.object({}), (_payload, userId) => getTabs(userId))

    onRequest("terminal:start", startSchema, (options, userId): TerminalStartResult => {
      const { cols, rows } = options
      const { tabs, maxTabs } = getTabs(userId)
      let tab = Math.min(options.tab ?? 1, maxTabs)
      if (options.tab === null) {
        while (tabs.includes(tab)) tab += 1
        if (tab > maxTabs) {
          throw Object.assign(new Error(`All ${maxTabs} tabs are in use`), {
            terminalCode: "TAB_LIMIT",
          })
        }
      }

      closeTerminal(socket)
      let terminal: IPty
      try {
        terminal = openTerminal(getSessionName(userId, tab), { cols, rows })
      } catch (error: any) {
        throw Object.assign(error, { terminalCode: "SPAWN_FAILED" })
      }
      const connection = { terminal, tab }
      connections.set(socket.id, connection)
      pipeOutput(socket, connection)
      console.log(`[terminal] tab ${tab} opened by user ${userId} (pid ${terminal.pid})`)
      return { tab, ...getTabs(userId) }
    })

    onRequest("terminal:read", tabSchema, ({ tab }, userId) =>
      hasTmux() ? readText(getSessionName(userId, tab)) : "",
    )

    // Unlike terminal:stop, this ends the shell and everything running in it
    onRequest("terminal:kill", tabSchema, ({ tab }, userId) => {
      if (connections.get(socket.id)?.tab === tab) closeTerminal(socket)
      if (hasTmux()) queryTmux(["kill-session", "-t", `=${getSessionName(userId, tab)}`])
      console.log(`[terminal] tab ${tab} ended by user ${userId}`)
    })

    socket.on("terminal:input", (payload: unknown) => {
      const input = inputSchema.safeParse(payload)
      const connection = connections.get(socket.id)
      if (!input.success || !connection) return
      if (!canUseTerminal(socket)) {
        revokeTerminal(socket, connection.tab)
        return
      }
      const session = getSessionName(socket.data.user.id, connection.tab)
      if (MOUSE_REPORT.test(input.data)) {
        scrolledSessions.add(session)
      } else if (scrolledSessions.has(session)) {
        try {
          leaveScrollback(session)
        } catch (error: any) {
          console.error("[terminal] could not leave scrollback:", error.message)
        }
      }
      connection.terminal.write(input.data)
    })

    socket.on("terminal:resize", (payload: unknown) => {
      const size = sizeSchema.safeParse(payload)
      if (!size.success) return
      try {
        connections.get(socket.id)?.terminal.resize(size.data.cols, size.data.rows)
      } catch {
        // Shell exited between the lookup and the resize
      }
    })

    socket.on("terminal:stop", () => closeTerminal(socket))
  },

  onSubscribe(_socket: Socket) {},

  // Also called on disconnect
  onUnsubscribe(socket: Socket) {
    closeTerminal(socket)
  },
}
