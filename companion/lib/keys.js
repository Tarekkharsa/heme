// Key combinations: how they are written, which are harmless, and their names in each system.
import { Fail } from "./common.js"

// name: [X11 name, X11 number, Linux key code, Mac key code]
const table = {
  up: ["Up", 0xff52, 103, 126], down: ["Down", 0xff54, 108, 125], left: ["Left", 0xff51, 105, 123], right: ["Right", 0xff53, 106, 124],
  pageup: ["Prior", 0xff55, 104, 116], pagedown: ["Next", 0xff56, 109, 121], home: ["Home", 0xff50, 102, 115], end: ["End", 0xff57, 107, 119],
  tab: ["Tab", 0xff09, 15, 48], enter: ["Return", 0xff0d, 28, 36], escape: ["Escape", 0xff1b, 1, 53], space: ["space", 0x20, 57, 49],
  backspace: ["BackSpace", 0xff08, 14, 51], delete: ["Delete", 0xffff, 111, 117], insert: ["Insert", 0xff63, 110, 114],
  minus: ["minus", 0x2d, 12, 27], plus: ["plus", 0x2b, 78, 69], comma: ["comma", 0x2c, 51, 43], period: ["period", 0x2e, 52, 47], slash: ["slash", 0x2f, 53, 44]
}
const letters = "abcdefghijklmnopqrstuvwxyz0123456789"
const linux = [30, 48, 46, 32, 18, 33, 34, 35, 23, 36, 37, 38, 50, 49, 24, 25, 16, 19, 31, 20, 22, 47, 17, 45, 21, 44, 11, 2, 3, 4, 5, 6, 7, 8, 9, 10]
const apple = [0, 11, 8, 2, 14, 3, 5, 4, 34, 38, 40, 37, 46, 45, 31, 35, 12, 15, 1, 17, 32, 9, 13, 7, 16, 6, 29, 18, 19, 20, 21, 23, 22, 26, 28, 25]
;[...letters].forEach((letter, i) => { table[letter] = [letter, letter.charCodeAt(0), linux[i], apple[i]] })
const linuxF = [59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 87, 88], appleF = [122, 120, 99, 118, 96, 97, 98, 100, 101, 109, 103, 111]
linuxF.forEach((code, i) => { table[`f${i + 1}`] = [`F${i + 1}`, 0xffbe + i, code, appleF[i]] })

// name: [xdotool, X11 number, Linux key code, wtype, AppleScript]
const holds = {
  ctrl: ["ctrl", 0xffe3, 29, "ctrl", "control down"], alt: ["alt", 0xffe9, 56, "alt", "option down"],
  shift: ["shift", 0xffe1, 42, "shift", "shift down"], super: ["super", 0xffeb, 125, "logo", "command down"]
}
const also = {
  control: "ctrl", option: "alt", cmd: "super", command: "super", win: "super", windows: "super", meta: "super", esc: "escape", return: "enter", del: "delete",
  pgup: "pageup", pgdn: "pagedown", "page up": "pageup", "page down": "pagedown", "up arrow": "up", "down arrow": "down", "left arrow": "left", "right arrow": "right", spacebar: "space"
}

/**
 * What a misheard word may press without a question. In any app these only move: the view, the text cursor, a slide,
 * the tab or the window. Left out on purpose:
 *   enter, space           press the button that has the focus, send a message, run a command
 *   tab, letters, delete   change text that is being edited
 *   escape                 throws away a form or a draft in some apps
 *   ctrl+c                 stops the program in a terminal
 *   ctrl+plus, ctrl+minus  zoom in a browser, but add and delete cells in a spreadsheet
 *   alt+left, f5           leave a page with a half filled form
 *   ctrl+w, ctrl+q, alt+f4, super and anything else: close, log out, or start something
 */
export const harmless = ["up", "down", "left", "right", "pageup", "pagedown", "home", "end", "ctrl+pageup", "ctrl+pagedown", "ctrl+tab", "ctrl+shift+tab", "alt+tab"]

/** Reads "Ctrl + Page Down" into { name: "ctrl+pagedown", ... }. */
export const readKeys = (text) => {
  const parts = text.toLowerCase().split("+").map((part) => part.trim().replace(/\s+/g, " ")).map((part) => Object.hasOwn(also, part) ? also[part] : part)
  const key = parts.pop(), held = Object.keys(holds).filter((name) => parts.includes(name))
  if (held.length !== parts.length || !Object.hasOwn(table, key)) throw new Fail(`"${text}" is not a key this computer knows. Write it like ctrl+pagedown.`)
  return { name: [...held, key].join("+"), key: table[key], held: held.map((name) => holds[name]) }
}
