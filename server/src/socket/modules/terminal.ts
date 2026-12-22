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
import type { TerminalError, TerminalExit } from "../../../../shared/types/terminal.js"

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
const inputSchema = z.string().min(1).max(512 * 1024)

// This file is in <repo>/server/{src,dist}/socket/modules
const REPO_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..")
// Start directory: <workspace>/code when the repo is in <workspace>/code/reactnative/pi-manager
const CODE_DIR = path.resolve(REPO_DIR, "../..")

const ZSH_PATH = "/usr/bin/zsh"
const TMUX_PATH = "/usr/bin/tmux"

/** SGR mouse report, sent by xterm.js for wheel and click events */
const MOUSE_REPORT = /^\x1b\[<\d/

type StartAck = (error: TerminalError | null) => void

/** One terminal connection per socket */
const terminals = new Map<string, IPty>()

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
function getAttachCommand(session: string, cwd: string): string[] {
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
    ...TMUX,
    "start-server",
    ";",
    ...options.flatMap(([name, value]) => ["set-option", "-g", name, value, ";"]),
    ...wheel("WheelUpPane", "scroll-up"),
    ...wheel("WheelDownPane", "scroll-down"),
    ...unboundKeys.flatMap((key) => ["unbind-key", "-T", "root", key, ";"]),
    ...["new-session", "-A", "-s", session, "-c", cwd],
  ]
}

function runTmux(args: string[]): string {
  try {
    const { asUser, env } = getShellContext()
    const [file, fileArgs] = asUser([...TMUX, ...args])
    return execFileSync(file, fileArgs, {
      env: env as NodeJS.ProcessEnv,
      encoding: "utf-8",
      timeout: 2000,
      maxBuffer: 16 * 1024 * 1024,
      stdio: ["ignore", "pipe", "ignore"],
    })
  } catch {
    return "" // The session has already ended, or tmux is not installed
  }
}

/** Recent output as plain text, with wrapped lines joined so that long URLs stay in one piece. */
function readText(session: string): string {
  const text = runTmux(["capture-pane", "-p", "-J", "-S", "-1000", "-t", `=${session}:`])
  return text.replace(/[ \t]+$/gm, "").trimEnd()
}

/** Typing while scrolled back should go to the shell, not to tmux's copy mode. */
function leaveScrollback(session: string) {
  scrolledSessions.delete(session)
  const target = `=${session}:`
  const cancel = `send-keys -t '${target}' -X cancel`
  runTmux(["if-shell", "-F", "-t", target, "#{pane_in_mode}", cancel])
}

const getSessionName = (userId: number) => `user-${userId}`

/** Attaches to the user's running session, or creates it. Without tmux it is a one-off shell. */
function openTerminal(userId: number, size: { cols: number; rows: number }): IPty {
  const context = getShellContext()
  const session = getSessionName(userId)
  const hasTmux = existsSync(TMUX_PATH)
  // Loaded on first use: it is a native module, and a broken build must not take the server down
  const pty = createRequire(import.meta.url)("node-pty") as typeof import("node-pty")
  // tmux stays scrolled back while nobody is attached
  if (hasTmux) leaveScrollback(session)

  const [file, args] = context.asUser(
    hasTmux ? getAttachCommand(session, context.cwd) : [context.shell, "-l"],
  )
  return pty.spawn(file, args, {
    name: "xterm-256color",
    cwd: context.cwd,
    env: context.env,
    ...size,
  })
}

/** Closes the connection to the shell. With tmux the shell itself keeps running. */
function closeTerminal(socket: Socket) {
  const terminal = terminals.get(socket.id)
  if (!terminal) return
  terminals.delete(socket.id)
  try {
    terminal.kill()
  } catch {
    // Already exited
  }
  console.log(`[terminal] closed: ${socket.id}`)
}

/** For users who were removed from the whitelist while connected. */
function revokeTerminal(socket: Socket) {
  closeTerminal(socket)
  socket.emit("terminal:exit", { exitCode: 1 } satisfies TerminalExit)
  console.warn(`[terminal] access revoked for user ${socket.data.user?.id}`)
}

function pipeOutput(socket: Socket, terminal: IPty) {
  let pending = 0
  let isPaused = false

  terminal.onData((data) => {
    if (terminals.get(socket.id) !== terminal) return
    if (!canUseTerminal(socket)) {
      revokeTerminal(socket)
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
    if (terminals.get(socket.id) !== terminal) return
    terminals.delete(socket.id)
    socket.emit("terminal:exit", { exitCode } satisfies TerminalExit)
    console.log(`[terminal] shell exited: ${socket.id} (code ${exitCode})`)
  })
}

export const terminalModule: ServerSocketModule = {
  name: "terminal",

  register(socket: Socket, _io: Server) {
    socket.on("terminal:start", (payload: unknown, ack?: StartAck) => {
      const reply: StartAck = (error) => {
        if (typeof ack === "function") ack(error)
      }

      if (!canUseTerminal(socket)) {
        console.warn(`[terminal] refused for user ${socket.data.user?.id}`)
        reply({ code: "FORBIDDEN", message: "Terminal requires a whitelisted Telegram login" })
        return
      }

      const size = sizeSchema.safeParse(payload)
      if (!size.success) {
        reply({ code: "INVALID_PAYLOAD", message: size.error.message })
        return
      }

      closeTerminal(socket)
      try {
        const terminal = openTerminal(socket.data.user.id, size.data)
        terminals.set(socket.id, terminal)
        pipeOutput(socket, terminal)
        console.log(`[terminal] opened by user ${socket.data.user.id} (pid ${terminal.pid})`)
        reply(null)
      } catch (error: any) {
        console.error("[terminal] spawn failed:", error)
        reply({ code: "SPAWN_FAILED", message: error.message || "Failed to start shell" })
      }
    })

    socket.on("terminal:input", (payload: unknown) => {
      const input = inputSchema.safeParse(payload)
      const terminal = terminals.get(socket.id)
      if (!input.success || !terminal) return
      if (!canUseTerminal(socket)) {
        revokeTerminal(socket)
        return
      }
      const session = getSessionName(socket.data.user.id)
      if (MOUSE_REPORT.test(input.data)) scrolledSessions.add(session)
      else if (scrolledSessions.has(session)) leaveScrollback(session)
      terminal.write(input.data)
    })

    socket.on("terminal:resize", (payload: unknown) => {
      const size = sizeSchema.safeParse(payload)
      if (!size.success) return
      try {
        terminals.get(socket.id)?.resize(size.data.cols, size.data.rows)
      } catch {
        // Shell exited between the lookup and the resize
      }
    })

    socket.on("terminal:stop", () => closeTerminal(socket))

    socket.on("terminal:read", (ack?: (text: string) => void) => {
      if (typeof ack !== "function") return
      ack(canUseTerminal(socket) ? readText(getSessionName(socket.data.user.id)) : "")
    })

    // Unlike terminal:stop, this ends the shell and everything running in it
    socket.on("terminal:kill", () => {
      if (!canUseTerminal(socket)) return
      closeTerminal(socket)
      runTmux(["kill-session", "-t", `=${getSessionName(socket.data.user.id)}`])
      console.log(`[terminal] session ended by user ${socket.data.user.id}`)
    })
  },

  onSubscribe(_socket: Socket) {},

  // Also called on disconnect
  onUnsubscribe(socket: Socket) {
    closeTerminal(socket)
  },
}
