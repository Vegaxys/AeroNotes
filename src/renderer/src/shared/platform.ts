/** The app runs on macOS, where shortcuts use ⌘ where Windows uses Ctrl. */
export const IS_MAC = navigator.userAgent.includes('Macintosh')

/** The shortcut modifier as written in labels and tooltips. */
export const MOD_KEY_LABEL = IS_MAC ? '⌘' : 'Ctrl'

/**
 * The platform's shortcut modifier is held: ⌘ on macOS, Ctrl elsewhere. On a
 * Mac, Ctrl+click is the system's right click and Ctrl+letter moves the caret,
 * so Ctrl must not trigger anything there.
 */
export function isModKey(event: { ctrlKey: boolean; metaKey: boolean }): boolean {
  return IS_MAC ? event.metaKey : event.ctrlKey
}
