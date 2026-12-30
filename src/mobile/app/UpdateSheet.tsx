import { useEffect, useState } from 'react'
import { getLocale, t } from '@shared/i18n'
import { IconChevronRight, IconDownload } from '@renderer/icons'
import { installUpdate, useAppUpdate } from '../platform/appUpdate'
import { BottomSheet } from './BottomSheet'

/** « Version 0.9.0 available » above the notes, only while there is one to install. */
export function UpdateBanner({ onPress }: { onPress: () => void }): React.JSX.Element | null {
  const available = useAppUpdate((s) => s.available)
  if (!available) return null
  return (
    <button
      type="button"
      onClick={onPress}
      className="press-soft mx-4 mt-3 flex h-14 shrink-0 items-center gap-2.5 rounded-2xl border border-m-border bg-m-surface pr-2.5 pl-3.5 text-left"
    >
      <IconDownload width={20} height={20} className="shrink-0 text-accent" />
      <span className="flex-1 truncate text-[15px] font-medium">{t('update.available', { version: available.version })}</span>
      <IconChevronRight width={20} height={20} className="shrink-0 text-m-muted" />
    </button>
  )
}

/**
 * What the update is, and the button that downloads it. Closing the sheet
 * does not stop the download: Android's installer opens when it is done.
 */
export function UpdateSheet({ onClose }: { onClose: () => void }): React.JSX.Element | null {
  const available = useAppUpdate((s) => s.available)
  const phase = useAppUpdate((s) => s.phase)
  const progress = useAppUpdate((s) => s.progress)
  const [current, setCurrent] = useState('')

  useEffect(() => {
    void window.aeronotes.getAppVersion().then((version) => setCurrent(version ?? ''))
  }, [])

  if (!available) return null
  const downloading = phase === 'downloading'
  const size = (available.sizeBytes / 1_000_000).toLocaleString(getLocale(), { maximumFractionDigits: 1 })
  const title = t('update.available', { version: available.version })
  return (
    <BottomSheet label={title} onClose={onClose}>
      <div className="flex flex-col gap-3 px-2 pb-1">
        <p className="text-lg font-bold">{title}</p>
        <p className="text-sm leading-relaxed text-m-muted">{t('update.details', { current, size })}</p>
        <button
          type="button"
          onClick={() => void window.aeronotes.openExternalUrl(available.pageUrl)}
          className="self-start py-1 text-sm font-medium text-accent"
        >
          {t('update.whatsNew')}
        </button>
        {phase === 'installFailed' && (
          <p role="alert" className="text-sm text-m-danger">
            {t('update.installFailed')}
          </p>
        )}
        <button
          type="button"
          disabled={downloading}
          onClick={() => void installUpdate()}
          className="relative h-12 overflow-hidden rounded-full bg-accent font-medium text-m-ink disabled:bg-m-raised disabled:text-m-text"
        >
          {downloading && (
            <span className="absolute inset-0 origin-left bg-accent/35" style={{ transform: `scaleX(${progress})` }} />
          )}
          <span className="relative">
            {downloading ? t('update.downloading', { percent: Math.round(progress * 100) }) : t('update.install')}
          </span>
        </button>
      </div>
    </BottomSheet>
  )
}
