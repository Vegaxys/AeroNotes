import { App } from '@capacitor/app'
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import { create } from 'zustand'

/** The native side (android/…/AppUpdatePlugin.java): download, checksum, system installer. */
interface AppUpdatePlugin {
  install(options: { url: string; sha256: string }): Promise<void>
  addListener(event: 'progress', listener: (progress: { ratio: number }) => void): Promise<PluginListenerHandle>
}

const AppUpdate = registerPlugin<AppUpdatePlugin>('AppUpdate')

const RELEASES_API = 'https://api.github.com/repos/Vegaxys/AeroNotes/releases?per_page=10'
/** Coming back to the app checks again, at most this often (GitHub allows 60 anonymous calls an hour). */
const CHECK_INTERVAL_MS = 60 * 60 * 1000

/** The fields used from GitHub's release list. */
interface GithubRelease {
  tag_name: string
  html_url: string
  draft: boolean
  prerelease: boolean
  assets: { name: string; size: number; digest: string | null; browser_download_url: string }[]
}

export interface AvailableUpdate {
  version: string
  url: string
  sha256: string
  sizeBytes: number
  /** Release page, for the « what's new » link. */
  pageUrl: string
}

interface AppUpdateState {
  available: AvailableUpdate | null
  phase: 'idle' | 'checking' | 'upToDate' | 'checkFailed' | 'downloading' | 'installFailed'
  /** Download progress, 0 to 1. */
  progress: number
}

export const useAppUpdate = create<AppUpdateState>(() => ({ available: null, phase: 'idle', progress: 0 }))

/** « v0.8.4 » → 804, the same number as the APK's versionCode (build.gradle); 0 when it is not a version. */
function versionCode(version: string): number {
  const match = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(version)
  return match ? Number(match[1]) * 10000 + Number(match[2]) * 100 + Number(match[3]) : 0
}

/** The newest release above `current` that ships an APK: some releases may be Windows only. */
function findUpdate(releases: GithubRelease[], current: string): AvailableUpdate | null {
  let newest: AvailableUpdate | null = null
  for (const release of releases) {
    if (release.draft || release.prerelease) continue
    if (versionCode(release.tag_name) <= versionCode(newest?.version ?? current)) continue
    const apk = release.assets.find((asset) => asset.name.endsWith('.apk'))
    if (!apk?.digest?.startsWith('sha256:')) continue
    newest = {
      version: release.tag_name.replace(/^v/, ''),
      url: apk.browser_download_url,
      sha256: apk.digest.slice('sha256:'.length),
      sizeBytes: apk.size,
      pageUrl: release.html_url
    }
  }
  return newest
}

let lastCheckAt = 0

/** Looks for a newer APK on the GitHub releases. A failed check keeps the update already found. */
export async function checkForUpdate(): Promise<void> {
  const { phase } = useAppUpdate.getState()
  if (!Capacitor.isNativePlatform() || phase === 'checking' || phase === 'downloading') return
  lastCheckAt = Date.now()
  useAppUpdate.setState({ phase: 'checking' })
  try {
    const { version } = await App.getInfo()
    const response = await fetch(RELEASES_API, { cache: 'no-store' })
    if (!response.ok) throw new Error(`GitHub answered ${response.status}`)
    const available = findUpdate((await response.json()) as GithubRelease[], version)
    useAppUpdate.setState({ available, phase: available ? 'idle' : 'upToDate' })
  } catch (error) {
    console.warn('Update check failed', error)
    useAppUpdate.setState({ phase: 'checkFailed' })
  }
}

/** Checks now, then whenever the app comes back to the front. Returns the unsubscribe. */
export function watchForUpdates(): () => void {
  if (!Capacitor.isNativePlatform()) return () => {}
  void checkForUpdate()
  const handle = App.addListener('resume', () => {
    if (Date.now() - lastCheckAt >= CHECK_INTERVAL_MS) void checkForUpdate()
  })
  return () => void handle.then((h) => h.remove())
}

/** Downloads the update, then opens Android's installer, which asks for the final OK. */
export async function installUpdate(): Promise<void> {
  const { available, phase } = useAppUpdate.getState()
  if (!available || phase === 'downloading') return
  useAppUpdate.setState({ phase: 'downloading', progress: 0 })
  const listener = await AppUpdate.addListener('progress', ({ ratio }) => useAppUpdate.setState({ progress: ratio }))
  try {
    await AppUpdate.install({ url: available.url, sha256: available.sha256 })
    useAppUpdate.setState({ phase: 'idle' })
  } catch (error) {
    console.warn('Update failed', error)
    useAppUpdate.setState({ phase: 'installFailed' })
  } finally {
    void listener.remove()
  }
}
