import { Capacitor, registerPlugin } from '@capacitor/core'

/** The native side of the launcher shortcuts (android/…/AppShortcutPlugin.java). */
interface AppShortcutPlugin {
  addListener(event: 'newNote', listener: () => void): Promise<{ remove: () => Promise<void> }>
}

const AppShortcut = registerPlugin<AppShortcutPlugin>('AppShortcut')

/**
 * Calls `listener` when the « New note » shortcut of the app icon is used,
 * including the one that just cold-started the app. Returns the unsubscribe.
 */
export function onNewNoteShortcut(listener: () => void): () => void {
  if (!Capacitor.isNativePlatform()) return () => {}
  const handle = AppShortcut.addListener('newNote', listener)
  return () => void handle.then((h) => h.remove())
}
