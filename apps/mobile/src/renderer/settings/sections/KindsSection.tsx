// Owner: track T6. The document kinds in use: one switch per kind, in the order the [+] sheet lists
// them, and the order itself behind [Change order] (spec 3.10, 3.11).
import type { EditorKind } from '../../editors/editorKind'
import { EDITOR_KINDS } from '../../editors/registry'
import { HomeFrameToolsIcon } from '../../components/icons/home'
import { DocTypeIcon, IconChevronDown } from '../../components/MobileIcons'
import { IconButton, iconPx, ListRow, SettingsGroup, SwitchRow } from '../../ds'
import { useHomeRuntime } from '../../home/homeRuntime'
import { PDF_TOOLS_ID, updateHomePrefs } from '../../home/prefsStore'
import { useMobileLocale } from '../../i18n'
import {
  cardLabel,
  editorLabel,
  homeCardItemsOf,
  kindSwitchPatch,
  moveCardItem,
  visibleCardOrder,
  type HomeCardItem,
} from './homeSettingsModel'
import { useSettingsPrefs } from './settingsHooks'
import './homeSettings.css'

export interface KindsSectionProps {
  /** The order is being changed: up and down stand where the switches were. */
  readonly ordering?: boolean
  /** The registry's kinds; tests may pass their own. */
  readonly kinds?: readonly EditorKind[]
}

export function KindsSection({ ordering = false, kinds = EDITOR_KINDS }: KindsSectionProps) {
  const { t } = useMobileLocale()
  const runtime = useHomeRuntime()
  const { prefs, isEditorOn } = useSettingsPrefs()
  const items = homeCardItemsOf(kinds)
  const cardIds = items.map((item) => item.id)
  const order = visibleCardOrder(cardIds, prefs.homeKindsOrder, cardIds)
  const kindIds = kinds.map((kind) => kind.id)
  const readers = kinds.filter((kind) => !items.some((item) => item.kind.id === kind.id))

  const fail = () => runtime?.showToast({ message: t('homeSetFailed'), tone: 'error' })
  const onSwitch = (id: string, on: boolean) => {
    const cards = items.filter((item) => item.kind.id === id).map((item) => item.id)
    updateHomePrefs(kindSwitchPatch(prefs, kindIds, id, cards, on)).catch(fail)
  }
  const move = (id: string, delta: -1 | 1) => {
    const next = moveCardItem(cardIds, prefs.homeKindsOrder, cardIds, id, delta)
    if (next) updateHomePrefs({ homeKindsOrder: next }).catch(fail)
  }

  const cardRow = (item: HomeCardItem, index: number) => {
    const name = cardLabel(item, t)
    const icon = <DocTypeIcon format={item.format} size={iconPx('l')} />
    if (ordering) {
      return (
        <ListRow
          key={item.id}
          variant="settings"
          leading={icon}
          title={name}
          testId={`home-set-card-row-${item.id}`}
          trailing={
            <span className="home-set-row-controls">
              <IconButton
                label={t('homeSetCardUp', { name })}
                icon={<IconChevronDown size={iconPx('m')} className="home-set-icon-up" />}
                disabled={index === 0}
                onClick={() => move(item.id, -1)}
              />
              <IconButton
                label={t('homeSetCardDown', { name })}
                icon={<IconChevronDown size={iconPx('m')} />}
                disabled={index === order.length - 1}
                onClick={() => move(item.id, 1)}
              />
            </span>
          }
        />
      )
    }
    const on = isEditorOn(item.kind.id)
    return (
      <SwitchRow
        key={item.id}
        leading={icon}
        title={name}
        // left out of the [+] sheet by the switch earlier versions had; turning it on lists it
        hint={on && prefs.homeKindsHidden.includes(item.id) ? t('homeSetKindsUnlisted') : undefined}
        checked={on}
        onChange={(next) => onSwitch(item.kind.id, next)}
        testId={`home-set-editor-${item.kind.id}`}
      />
    )
  }

  return (
    <>
      <SettingsGroup title={t('homeSetKindsCreate')} note={t('homeSetEditorsHint')}>
        {order.map((id, index) => {
          const item = items.find((entry) => entry.id === id)
          return item ? cardRow(item, index) : null
        })}
      </SettingsGroup>
      {!ordering && (
        <SettingsGroup title={t('homeSetKindsRead')} note={t('homeSetKindsReadNote')}>
          {readers.map((kind) => (
            <SwitchRow
              key={kind.id}
              leading={<DocTypeIcon format={kind.formats[0]} size={iconPx('l')} />}
              title={editorLabel(kind, t)}
              checked={isEditorOn(kind.id)}
              onChange={(on) => onSwitch(kind.id, on)}
              testId={`home-set-editor-${kind.id}`}
            />
          ))}
          <SwitchRow
            leading={<HomeFrameToolsIcon size={iconPx('l')} />}
            title={editorLabel({ id: PDF_TOOLS_ID }, t)}
            checked={isEditorOn(PDF_TOOLS_ID)}
            onChange={(on) => onSwitch(PDF_TOOLS_ID, on)}
            testId={`home-set-editor-${PDF_TOOLS_ID}`}
          />
        </SettingsGroup>
      )}
    </>
  )
}
