import { useState } from 'react'
import { t } from '@shared/i18n'
import { IconLink } from '@renderer/icons'
import { BottomSheet } from '../app/BottomSheet'

interface LinkSheetProps {
  /** The selected text the link will cover, shown so the user knows what they are linking. */
  text: string
  /** The address typed, trimmed and never empty. */
  onSave: (url: string) => void
  onClose: () => void
}

/**
 * Asks for a link's address in the app's own sheet. `window.prompt` opened
 * the WebView's bare system dialog, which looked nothing like the app.
 */
export function LinkSheet({ text, onSave, onClose }: LinkSheetProps): React.JSX.Element {
  const [url, setUrl] = useState('')
  const trimmed = url.trim()

  const save = (): void => {
    if (!trimmed) return
    onSave(trimmed)
    onClose()
  }

  return (
    <BottomSheet label={t('editor.webLink')} onClose={onClose}>
      <form
        // « exemple.fr » is fine: normalizeWebUrl adds the scheme, the browser's URL check would refuse it.
        noValidate
        className="px-1"
        onSubmit={(event) => {
          event.preventDefault()
          save()
        }}
      >
        <p className="text-xl font-bold">{t('editor.webLink')}</p>
        <p className="mb-3 truncate text-[13px] text-m-muted">{text}</p>
        <label className="flex h-12 items-center gap-3 rounded-2xl bg-m-raised px-4">
          <IconLink width={20} height={20} className="shrink-0 text-m-muted" />
          <input
            autoFocus
            type="url"
            inputMode="url"
            enterKeyHint="done"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            placeholder="https://…"
            aria-label={t('editor.link.target')}
            className="min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-m-muted"
          />
        </label>
        <div className="mt-4 flex gap-3">
          <button type="button" onClick={onClose} className="press h-[52px] flex-1 rounded-full bg-m-raised text-base font-medium">
            {t('confirm.cancel')}
          </button>
          <button
            type="submit"
            disabled={!trimmed}
            className="press h-[52px] flex-1 rounded-full bg-accent text-base font-medium text-m-bg disabled:opacity-40"
          >
            {t('editor.link.save')}
          </button>
        </div>
      </form>
    </BottomSheet>
  )
}
