/**
 * The sheets the edit toolbar opens (lazy chunk): one non-modal sheet per
 * group (the grid stays usable above it), the pickers inside them (font,
 * size, number format), Find and Replace, and the desktop's full-load offer
 * before a sort or filter of a streamed workbook.
 *
 * Every button sends the desktop ribbon's command string through the
 * desktop dispatcher (runRibbon.ts); toggles echo the selection the way the
 * desktop ribbon does (selection-format.ts `toSelectionFormat`). Labels the
 * desktop ribbon has come from the desktop's strings (22 languages).
 */
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type PointerEvent,
  type ReactNode,
} from 'react'
import type { Lang } from '@genoffice/i18n'
import { fontChoiceStrings } from '../../../assets/fonts/fontChoices'
import { Sheet } from '../../../components/Sheet'
import { IconChevronNext, IconChevronPrevious } from '../../../components/icons/sheets'
import {
  Button,
  ChoiceGroup,
  IconButton,
  iconPx,
  ListRow,
  Spinner,
  Swatch,
  SwitchRow,
  type ChoiceOption,
} from '../../../ds'
import { FontChoices } from '../../../ds/FontChoices'
import { translateMobile, type MobileStringKey } from '../../../i18n'
import type { EditorHost } from '../../editorKind'
import { tFor, type StringKey } from '../../../../../../sheets/src/renderer/i18n/locale'
import {
  categoryOptionForPattern,
  NUMBER_FORMAT_LABEL,
} from '../../../../../../sheets/src/renderer/number-format'
import {
  selectionFormatEquals,
  toSelectionFormat,
  type SelectionFormat,
} from '../../../../../../sheets/src/renderer/selection-format'
import type { MobileGrid } from '../grid/mobileGrid'
import { toastUnlessStatus } from '../journal/statusLines'
import type { SheetsGridAccess } from '../workspace/slots'
import { countSelectionCfRules } from './cfModel'
import { ConditionalFormatSheet } from './ConditionalFormatSheet'
import { findInWorkbook, replaceHits, revealHit, type FindHit, type FindOptions } from './find'
import {
  colorCommand,
  fontFamilyChoices,
  fontFamilyCommand,
  fontSizeCommand,
  numberFormatChoices,
  RIBBON_FONT_SIZES,
  TOOLBAR_SWATCHES,
  toolbarGroups,
  type ToolbarGroup,
  type ToolbarItem,
  type ToolbarPicker,
  type ToolbarSection,
} from './groups'
import type { ToolbarPanel } from './panels'
import { createToolbarCommands, type FullLoadPrompt, type ToolbarCommands } from './runRibbon'

export interface ToolbarSheetsProps {
  readonly panel: ToolbarPanel
  readonly host: EditorHost
  readonly grid: SheetsGridAccess
  readonly lang: Lang
  /** Edit mode: Find offers Replace only then. */
  readonly editing: boolean
  readonly t: (key: MobileStringKey) => string
  readonly onOpen: (panel: ToolbarPanel) => void
  readonly onClose: () => void
}

type Label = ToolbarItem['label']

/** Watches the selection's format (the desktop ribbon's echo), coalesced per frame. */
export function useSelectionFormat(grid: MobileGrid | null): SelectionFormat | null {
  const [format, setFormat] = useState<SelectionFormat | null>(null)
  useEffect(() => {
    if (!grid) return
    const api = grid.runtime.univerAPI
    let frame = 0
    const read = () => {
      frame = 0
      let next: SelectionFormat | null = null
      try {
        const range = api.getActiveWorkbook()?.getActiveRange()
        if (range) next = toSelectionFormat(range.getCellStyleData() ?? {}, range.getNumberFormat())
      } catch {
        // A sheet switch briefly keeps a selection the new sheet rejects; the next event reads again.
        return
      }
      setFormat((previous) => (selectionFormatEquals(previous, next) ? previous : next))
    }
    const schedule = () => {
      if (frame === 0) frame = requestAnimationFrame(read)
    }
    read()
    const selection = api.addEvent(api.Event.SelectionChanged, schedule)
    const executed = api.addEvent(api.Event.CommandExecuted, schedule)
    return () => {
      selection.dispose()
      executed.dispose()
      if (frame !== 0) cancelAnimationFrame(frame)
    }
  }, [grid])
  return format
}

function isPressed(item: ToolbarItem, format: SelectionFormat | null): boolean | undefined {
  const toggle = item.toggle
  if (!toggle) return undefined
  if (!format) return false
  if (toggle.kind === 'flag') return format[toggle.flag]
  if (toggle.kind === 'horizontal') return format.horizontalAlignment === toggle.value
  return format.verticalAlignment === toggle.value
}

export default function ToolbarSheets(props: ToolbarSheetsProps) {
  const { host, grid, lang, t } = props
  const live = grid.grid
  const [prompt, setPrompt] = useState<FullLoadPrompt | null>(null)
  const commands = useMemo(
    () =>
      live
        ? createToolbarCommands({
            runtime: live.runtime,
            lazyWorkbookRef: live.lazyWorkbookRef,
            // The desktop's progress and per-click confirmations are not toasts (journal/statusLines.ts).
            setMessage: toastUnlessStatus((message) => host.showToast(message)),
            setPendingEdits: (count) => {
              if (count > 0) host.markDirty(true)
              host.contentChanged()
            },
            onFullLoadPrompt: setPrompt,
            held: live.isBusy ?? live.edits.held,
            onHeld: () => {
              if (live.refuseBusy) live.refuseBusy()
              else host.showToast({ message: host.translate('sheetsSaveBusy'), tone: 'error' })
            },
          })
        : null,
    [live, host],
  )
  const format = useSelectionFormat(live)
  const groups = useMemo(() => toolbarGroups(lang), [lang])
  const [cfRuleCount, setCfRuleCount] = useState(0)
  useEffect(() => {
    if (!live) return
    const readCount = () => {
      try {
        const workbook = live.runtime.univerAPI.getActiveWorkbook()
        const sheet = workbook?.getActiveSheet()
        const range = workbook?.getActiveRange()?.getRange() ?? null
        setCfRuleCount(sheet ? countSelectionCfRules(live.runtime, sheet.getSheetId(), range) : 0)
      } catch {
        setCfRuleCount(0)
      }
    }
    readCount()
    const api = live.runtime.univerAPI
    const sel = api.Event.SelectionChanged
      ? api.addEvent(api.Event.SelectionChanged, readCount)
      : null
    const cmd = api.Event.CommandExecuted
      ? api.addEvent(api.Event.CommandExecuted, readCount)
      : null
    return () => {
      sel?.dispose()
      cmd?.dispose()
    }
  }, [live])
  if (!live || !commands) return null
  const pcT = (key: StringKey, params?: Record<string, string | number>) => tFor(lang, key, params)

  return (
    <>
      {props.panel === 'find' ? (
        <FindSheet
          grid={live}
          host={host}
          editing={props.editing}
          pcT={pcT}
          t={t}
          onClose={props.onClose}
        />
      ) : props.panel === 'conditionalFormat' ? (
        <ConditionalFormatSheet grid={live} lang={lang} onClose={props.onClose} />
      ) : (
        <GroupSheet
          key={props.panel}
          group={groups.find((candidate) => candidate.id === props.panel) ?? groups[0]!}
          commands={commands}
          format={format}
          cfRuleCount={cfRuleCount}
          lang={lang}
          pcT={pcT}
          t={t}
          onOpen={props.onOpen}
          onClose={props.onClose}
        />
      )}
      {prompt && (
        <FullLoadSheet
          prompt={prompt}
          pcT={pcT}
          onCancel={() => setPrompt(null)}
          onStart={() => {
            setPrompt(null)
            let announced = false
            void commands
              .startFullLoad((message) => {
                // The first line says the load started; the rest is the desktop's progress chatter.
                if (announced) return
                announced = true
                host.showToast(message)
              })
              .then(() => host.showToast(t('sheetsToolbarFullLoaded')))
              .catch((error: unknown) => host.showToast({ message: String(error), tone: 'error' }))
          }}
        />
      )}
    </>
  )
}

type PcT = (key: StringKey, params?: Record<string, string | number>) => string

/** A press must not move the focus out of the grid (or a cell editor's caret away). */
function keepGridFocus(event: PointerEvent<HTMLElement>): void {
  if (event.target instanceof Element && event.target.closest('button')) event.preventDefault()
}

function labelText(label: Label, pcT: PcT, t: (key: MobileStringKey) => string): string {
  return 'pc' in label ? pcT(label.pc) : t(label.own)
}

function GroupSheet({
  group,
  commands,
  format,
  cfRuleCount,
  lang,
  pcT,
  t,
  onOpen,
  onClose,
}: {
  readonly group: ToolbarGroup
  readonly commands: ToolbarCommands
  readonly format: SelectionFormat | null
  readonly cfRuleCount: number
  readonly lang: Lang
  readonly pcT: PcT
  readonly t: (key: MobileStringKey) => string
  readonly onOpen: (panel: ToolbarPanel) => void
  readonly onClose: () => void
}) {
  const [picker, setPicker] = useState<ToolbarPicker | null>(null)
  const run = (command: string) => commands.run(command)
  let body: ReactNode
  if (picker === 'fontFamily' || picker === 'fontSize' || picker === 'numberFormat') {
    body = (
      <PickerList
        picker={picker}
        format={format}
        lang={lang}
        pcT={pcT}
        t={t}
        onBack={() => setPicker(null)}
        onPick={(command) => {
          run(command)
          setPicker(null)
        }}
      />
    )
  } else {
    body = (
      <div className="m-sheets-tb-panel">
        {group.sections.map((section) => (
          <SectionView
            key={section.id}
            section={section}
            format={format}
            cfRuleCount={cfRuleCount}
            lang={lang}
            pcT={pcT}
            t={t}
            run={run}
            onPicker={(next) => {
              if (next === 'find' || next === 'replace') onOpen('find')
              else if (next === 'conditionalFormat') onOpen('conditionalFormat')
              else setPicker(next)
            }}
          />
        ))}
        {(group.id === 'format' || group.id === 'insert') && (
          <p className="m-sheets-tb-note" data-testid="sheets-toolbar-view-only">
            {t('sheetsToolbarViewOnly')}
          </p>
        )}
      </div>
    )
  }
  return (
    <Sheet
      open
      title={t(group.title)}
      closeLabel={t('cancel')}
      onClose={onClose}
      modal={false}
      testId={`sheets-toolbar-sheet-${group.id}`}
    >
      <div onPointerDownCapture={keepGridFocus}>{body}</div>
    </Sheet>
  )
}

function pickerValue(
  picker: ToolbarPicker,
  format: SelectionFormat | null,
  cfRuleCount: number,
  lang: Lang,
  pcT: PcT,
): string {
  if (picker === 'fontFamily')
    return format ? (format.fontFamily ?? fontChoiceStrings(lang).defaultFont) : ''
  if (picker === 'fontSize') return String(format?.fontSize ?? 11)
  if (picker === 'numberFormat') {
    const current = categoryOptionForPattern(format?.numberFormat ?? '')
    const key = NUMBER_FORMAT_LABEL[current]
    return key ? pcT(key) : current
  }
  if (picker === 'conditionalFormat') {
    return cfRuleCount > 0 ? translateMobile(lang, 'sheetsCfRuleCount', { count: cfRuleCount }) : ''
  }
  return ''
}

const PICKER_LABEL: Record<ToolbarPicker, StringKey> = {
  fontFamily: 'appFontFamilyTip',
  fontSize: 'appFontSizeTip',
  numberFormat: 'appGroupNumber',
  conditionalFormat: 'appConditionalFormatting',
  find: 'appFind',
  replace: 'appReplace',
}

function SectionView({
  section,
  format,
  cfRuleCount,
  lang,
  pcT,
  t,
  run,
  onPicker,
}: {
  readonly section: ToolbarSection
  readonly format: SelectionFormat | null
  readonly cfRuleCount: number
  readonly lang: Lang
  readonly pcT: PcT
  readonly t: (key: MobileStringKey) => string
  readonly run: (command: string) => void
  readonly onPicker: (picker: ToolbarPicker) => void
}) {
  const title = labelText(section.title, pcT, t)
  const faced = section.items.filter((entry) => entry.face !== undefined)
  const labeled = section.items.filter((entry) => entry.face === undefined)
  const current = section.swatches?.command === 'fill' ? format?.fillColor : format?.fontColor
  return (
    <section className="m-sheets-tb-section" aria-label={title}>
      <h3 className="m-sheets-tb-section-title">{title}</h3>
      {section.pickers?.map((picker) => (
        <ListRow
          key={picker}
          title={pcT(PICKER_LABEL[picker])}
          trailing={
            <>
              <span className="m-sheets-tb-picker-value">
                {pickerValue(picker, format, cfRuleCount, lang, pcT)}
              </span>
              <IconChevronNext size={iconPx('m')} className="m-sheets-tb-chevron" />
            </>
          }
          onPress={() => onPicker(picker)}
          disabled={picker === 'fontFamily' && !format}
          testId={`sheets-tb-picker-${picker}`}
        />
      ))}
      {section.swatches && (
        <div className="m-sheets-tb-swatches" role="toolbar" aria-label={title}>
          <Button
            pressed={!current}
            onClick={() => run(section.swatches!.clear.command)}
            data-testid={`sheets-tb-${section.swatches.clear.id}`}
          >
            {labelText(section.swatches.clear.label, pcT, t)}
          </Button>
          {TOOLBAR_SWATCHES.map((swatch) => (
            <Swatch
              key={swatch.hex}
              label={swatch.name}
              color={swatch.hex}
              selected={current === swatch.hex}
              onSelect={() => run(colorCommand(section.swatches!.command, swatch.hex))}
            />
          ))}
        </div>
      )}
      {faced.length > 0 && (
        <div className="m-sheets-tb-keys" role="toolbar" aria-label={title}>
          {faced.map((entry) => (
            <ItemButton key={entry.id} entry={entry} format={format} pcT={pcT} t={t} run={run} />
          ))}
        </div>
      )}
      {labeled.length > 0 && (
        <div className="m-sheets-tb-list" role="toolbar" aria-label={title}>
          {labeled.map((entry) => (
            <ItemButton key={entry.id} entry={entry} format={format} pcT={pcT} t={t} run={run} />
          ))}
        </div>
      )}
    </section>
  )
}

function ItemButton({
  entry,
  format,
  pcT,
  t,
  run,
}: {
  readonly entry: ToolbarItem
  readonly format: SelectionFormat | null
  readonly pcT: PcT
  readonly t: (key: MobileStringKey) => string
  readonly run: (command: string) => void
}) {
  const label = labelText(entry.label, pcT, t)
  const shared = {
    pressed: isPressed(entry, format),
    'data-command': entry.command,
    'data-testid': `sheets-tb-${entry.id}`,
    onClick: () => run(entry.command),
  }
  if (entry.face === undefined) {
    return <Button {...shared}>{label}</Button>
  }
  return (
    <IconButton
      className="m-sheets-tb-key"
      label={label}
      icon={
        <span className="m-sheets-tb-face" data-face={entry.id}>
          {entry.face}
        </span>
      }
      {...shared}
    />
  )
}

function PickerList({
  picker,
  format,
  lang,
  pcT,
  t,
  onBack,
  onPick,
}: {
  readonly picker: 'fontFamily' | 'fontSize' | 'numberFormat'
  readonly format: SelectionFormat | null
  readonly lang: Lang
  readonly pcT: PcT
  readonly t: (key: MobileStringKey) => string
  readonly onBack: () => void
  readonly onPick: (command: string) => void
}) {
  let choices: {
    key: string
    label: string
    detail?: string
    checked: boolean
    command: string
  }[] = []
  if (picker === 'fontSize') {
    const current = format?.fontSize ?? 11
    const sizes = RIBBON_FONT_SIZES.includes(current)
      ? RIBBON_FONT_SIZES
      : [...RIBBON_FONT_SIZES, current].sort((a, b) => a - b)
    choices = sizes.map((size) => ({
      key: String(size),
      label: String(size),
      checked: size === current,
      command: fontSizeCommand(size),
    }))
  } else if (picker === 'numberFormat') {
    const current = categoryOptionForPattern(format?.numberFormat ?? '')
    choices = numberFormatChoices(lang).map((choice) => {
      const key = NUMBER_FORMAT_LABEL[choice.label]
      return {
        key: choice.label,
        label: key ? pcT(key) : choice.label,
        detail: choice.command.slice('format:'.length),
        checked: choice.label === current,
        command: choice.command,
      }
    })
  }
  const title = pcT(PICKER_LABEL[picker])
  return (
    <div className="m-sheets-tb-panel" data-testid={`sheets-tb-list-${picker}`}>
      <div className="m-sheets-tb-back">
        <Button
          variant="ghost"
          icon={<IconChevronPrevious size={iconPx('m')} className="m-sheets-tb-chevron" />}
          onClick={onBack}
        >
          {t('back')}
        </Button>
        <span className="m-sheets-tb-back-title">{title}</span>
      </div>
      <div className="m-sheets-tb-choices" data-picker={picker}>
        {picker === 'fontFamily' ? (
          format && (
            <FontChoices
              label={title}
              options={fontFamilyChoices(format.fontFamily)}
              value={format.fontFamily}
              onChange={(family) => onPick(fontFamilyCommand(family))}
            />
          )
        ) : (
          <ChoiceGroup
            label={title}
            activation="manual"
            tiles={picker === 'fontSize' ? 'compact' : 'list'}
            value={choices.find((choice) => choice.checked)?.key ?? null}
            options={choices.map((choice): ChoiceOption<string> => ({
              value: choice.key,
              label: (
                <>
                  <span>{choice.label}</span>
                  {choice.detail !== undefined && (
                    <span className="m-sheets-tb-choice-detail">{choice.detail}</span>
                  )}
                </>
              ),
            }))}
            onChange={(key) => {
              const choice = choices.find((candidate) => candidate.key === key)
              if (choice) onPick(choice.command)
            }}
          />
        )}
      </div>
    </div>
  )
}

const FIND_DEFAULTS: FindOptions = {
  text: '',
  matchCase: false,
  entireCell: false,
  workbook: false,
  formulas: false,
}

function FindSheet({
  grid,
  host,
  editing,
  pcT,
  t,
  onClose,
}: {
  readonly grid: MobileGrid
  readonly host: EditorHost
  readonly editing: boolean
  readonly pcT: PcT
  readonly t: (key: MobileStringKey) => string
  readonly onClose: () => void
}) {
  const [options, setOptions] = useState<FindOptions>(FIND_DEFAULTS)
  const [replaceText, setReplaceText] = useState('')
  const [hits, setHits] = useState<readonly FindHit[] | null>(null)
  const [capped, setCapped] = useState(false)
  const [index, setIndex] = useState(0)
  const [busy, setBusy] = useState(false)
  const generation = useRef(0)
  useEffect(
    () => () => {
      generation.current += 1
    },
    [],
  )
  const setMessage = toastUnlessStatus((message) => host.showToast(message))

  const search = async (next: FindOptions = options): Promise<readonly FindHit[]> => {
    const mine = ++generation.current
    setBusy(true)
    try {
      const result = await findInWorkbook(
        grid.runtime,
        grid.lazyWorkbookRef,
        next,
        () => generation.current === mine,
      )
      if (generation.current !== mine) return []
      setHits(result.hits)
      setCapped(result.capped)
      setIndex(0)
      const first = result.hits[0]
      if (first) revealHit(grid.runtime, grid.lazyWorkbookRef, first, setMessage)
      return result.hits
    } catch (error: unknown) {
      host.showToast({ message: String(error), tone: 'error' })
      return []
    } finally {
      if (generation.current === mine) setBusy(false)
    }
  }

  const move = (step: 1 | -1) => {
    if (!hits || hits.length === 0) return
    const next = (index + step + hits.length) % hits.length
    setIndex(next)
    const hit = hits[next]
    if (hit) revealHit(grid.runtime, grid.lazyWorkbookRef, hit, setMessage)
  }

  /** Nothing is replaced while a save or validation check runs (editHold.ts / PR #734). */
  const saveRuns = () => {
    const busy = grid.isBusy ? grid.isBusy() : grid.edits.held()
    if (busy) {
      if (grid.refuseBusy) grid.refuseBusy()
      else host.showToast({ message: host.translate('sheetsSaveBusy'), tone: 'error' })
    }
    return busy
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!busy && options.text.trim().length > 0) void search()
  }

  const applyReplacements = async (targets: readonly FindHit[]) => {
    const mine = ++generation.current
    setBusy(true)
    try {
      return await replaceHits(
        grid.runtime,
        grid.lazyWorkbookRef,
        targets,
        options,
        replaceText,
        () => generation.current === mine && !saveRuns(),
      )
    } finally {
      if (generation.current === mine) setBusy(false)
    }
  }

  const replaceOne = async () => {
    const hit = hits?.[index]
    if (!hit || busy || saveRuns()) return
    const count = await applyReplacements([hit])
    if (count === null) return
    if (count === 0) {
      host.showToast(pcT('dlgFrReplaceFailed'))
      return
    }
    await search()
  }

  const replaceAll = async () => {
    if (busy || saveRuns()) return
    const pending = search()
    const mine = generation.current
    const all = await pending
    if (generation.current !== mine || saveRuns()) return
    const count = await applyReplacements(all)
    if (count === null) return
    host.showToast(pcT('dlgFrReplacedAll', { count }))
    await search()
  }

  const set = (patch: Partial<FindOptions>) => setOptions((current) => ({ ...current, ...patch }))
  const status =
    hits === null
      ? null
      : hits.length === 0
        ? pcT('dlgFrNoMatch')
        : pcT('dlgFrMatches', {
            position: index + 1,
            // Stopped at the desktop's match cap: there are more.
            count: capped ? `${hits.length}+` : hits.length,
          })

  return (
    <Sheet
      open
      title={pcT(editing ? 'dlgFrTitle' : 'appFind')}
      closeLabel={t('cancel')}
      onClose={onClose}
      modal={false}
      testId="sheets-toolbar-sheet-find"
    >
      <form className="m-sheets-tb-panel m-sheets-tb-find" onSubmit={submit}>
        <label className="m-sheets-tb-field">
          <span>{pcT('dlgFrFindWhat')}</span>
          <input
            className="mobile-input"
            type="search"
            enterKeyHint="search"
            value={options.text}
            onChange={(event) => set({ text: event.target.value })}
            data-testid="sheets-find-input"
          />
        </label>
        {editing && (
          <label className="m-sheets-tb-field">
            <span>{pcT('dlgFrReplaceWith')}</span>
            <input
              className="mobile-input"
              type="text"
              value={replaceText}
              onChange={(event) => setReplaceText(event.target.value)}
              data-testid="sheets-replace-input"
            />
          </label>
        )}
        <div className="mobile-set-card">
          <SwitchRow
            title={pcT('dlgFrMatchCase')}
            checked={options.matchCase}
            onChange={(matchCase) => set({ matchCase })}
          />
          <SwitchRow
            title={pcT('dlgFrMatchCell')}
            checked={options.entireCell}
            onChange={(entireCell) => set({ entireCell })}
          />
          <SwitchRow
            title={`${pcT('dlgFrScope')}: ${pcT('dlgFrScopeWorkbook')}`}
            checked={options.workbook}
            onChange={(workbook) => set({ workbook })}
          />
          <SwitchRow
            title={`${pcT('dlgFrLookIn')}: ${pcT('dlgFrLookInFormula')}`}
            checked={options.formulas}
            onChange={(formulas) => set({ formulas })}
          />
        </div>
        <p className="m-sheets-tb-find-status" role="status" aria-live="polite">
          {busy ? <Spinner label={pcT('appFind')} size="s" /> : status}
        </p>
        <div className="m-sheets-tb-actions">
          <Button variant="ghost" disabled={!hits || hits.length === 0} onClick={() => move(-1)}>
            {pcT('dlgFrFindPrev')}
          </Button>
          {hits && hits.length > 0 && !busy ? (
            <Button variant="primary" onClick={() => move(1)} data-testid="sheets-find-next">
              {pcT('dlgFrFindNext')}
            </Button>
          ) : (
            <Button
              type="submit"
              variant="primary"
              disabled={busy || options.text.trim().length === 0}
              data-testid="sheets-find-submit"
            >
              {pcT('appFind')}
            </Button>
          )}
        </div>
        {editing && (
          <div className="m-sheets-tb-actions">
            <Button
              variant="ghost"
              disabled={busy || !hits || hits.length === 0}
              onClick={() => void replaceOne()}
              data-testid="sheets-replace-one"
            >
              {pcT('dlgFrReplace')}
            </Button>
            <Button
              variant="ghost"
              disabled={busy || options.text.trim().length === 0}
              onClick={() => void replaceAll()}
              data-testid="sheets-replace-all"
            >
              {pcT('dlgFrReplaceAll')}
            </Button>
          </div>
        )}
      </form>
    </Sheet>
  )
}

function FullLoadSheet({
  prompt,
  pcT,
  onCancel,
  onStart,
}: {
  readonly prompt: FullLoadPrompt
  readonly pcT: PcT
  readonly onCancel: () => void
  readonly onStart: () => void
}) {
  return (
    <Sheet
      open
      title={pcT('appFullLoadFilterTitle')}
      closeLabel={pcT('appDialogCancel')}
      onClose={onCancel}
      testId="sheets-full-load-sheet"
    >
      <div className="m-sheets-tb-panel">
        <p className="m-sheets-tb-body">
          {pcT(prompt === 'ask' ? 'appFullLoadFilterBody' : 'appFullLoadTooLarge')}
        </p>
        <div className="m-sheets-tb-actions">
          <Button variant="ghost" onClick={onCancel}>
            {pcT('appDialogCancel')}
          </Button>
          {prompt === 'ask' && (
            <Button variant="primary" onClick={onStart} data-testid="sheets-full-load-start">
              {pcT('appFullLoadStart')}
            </Button>
          )}
        </div>
      </div>
    </Sheet>
  )
}
