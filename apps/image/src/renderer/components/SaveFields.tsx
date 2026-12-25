/** How to write a file, asked the same way for one picture and for many. */
import { useState, type ReactElement } from 'react'
import { Dropdown } from '@genoffice/ui'
import { useI18n } from '../i18n/locale'

/** Where files are handed in, a kilobyte may be 1000 bytes or 1024: the smaller one passes both. */
const UNIT_BYTES = { KB: 1000, MB: 1000 * 1000 }
type Unit = keyof typeof UNIT_BYTES

export function LimitField({
  initial,
  lossy,
  onChange,
}: {
  initial: number | null
  /** quality can give way before the size does */
  lossy: boolean
  /** null without a limit, 0 while what is typed is none */
  onChange(maxBytes: number | null): void
}): ReactElement {
  const { t } = useI18n()
  const [typed, setTyped] = useState({
    on: initial !== null,
    limit: String((initial ?? 500_000) / UNIT_BYTES.KB),
    unit: 'KB' as Unit,
  })
  const change = (next: Partial<typeof typed>) => {
    const now = { ...typed, ...next }
    setTyped(now)
    const bytes = Math.floor(Number(now.limit.replace(',', '.')) * UNIT_BYTES[now.unit])
    onChange(now.on ? (bytes > 0 ? bytes : 0) : null)
  }
  return (
    <div className="im-fit">
      <label className="im-check">
        <input
          type="checkbox"
          checked={typed.on}
          onChange={(e) => change({ on: e.target.checked })}
        />
        <span>
          {t('fitSize')}
          <small>{t(lossy ? 'fitHint' : 'fitHintLossless')}</small>
        </span>
      </label>
      {typed.on && (
        <div className="im-limit">
          <input
            type="text"
            inputMode="decimal"
            aria-label={t('fitLimit')}
            value={typed.limit}
            onChange={(e) => change({ limit: e.target.value.replace(/[^\d.,]/g, '') })}
          />
          <Dropdown<Unit>
            value={typed.unit}
            ariaLabel={t('fitLimit')}
            options={[
              { value: 'KB', label: 'KB' },
              { value: 'MB', label: 'MB' },
            ]}
            onPick={(unit) => change({ unit })}
          />
        </div>
      )}
    </div>
  )
}

export function DetailsField({
  keep,
  onChange,
}: {
  keep: boolean
  onChange(keep: boolean): void
}): ReactElement {
  const { t } = useI18n()
  return (
    <label className="im-check">
      <input type="checkbox" checked={!keep} onChange={(e) => onChange(!e.target.checked)} />
      <span>
        {t('dropMetadata')}
        <small>{t('dropMetadataHint')}</small>
      </span>
    </label>
  )
}
