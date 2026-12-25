import { useState } from 'react'
import {
  ARROW_SHAPES,
  BOUNDARY_SHAPES,
  BRANCH_LINE_SHAPES,
  LINE_PATTERNS,
  RELATIONSHIP_SHAPES,
  SUMMARY_SHAPES,
  themeLook,
} from '@genoffice/xmind-engine'
import type { MapNode } from '../../../../../mindmap/src/renderer/document/convert'
import type { MapController } from '../../../../../mindmap/src/renderer/map/controller'
import { FONT_SIZE_POINTS } from '../../../../../mindmap/src/renderer/map/text-format'
import type {
  ArrowShape,
  BoundaryShape,
  BranchLineShape,
  LinePattern,
  RelationshipShape,
  SummaryShape,
  TextAlign,
  TextTransform,
} from '../../../../../mindmap/src/renderer/map/style-values'
import { safeFontFamily } from '../../../../../mindmap/src/renderer/map/style-values'
import { formatModel } from '../../../../../mindmap/src/renderer/components/format-model'
import { documentFontChoices, fontChoiceStrings } from '../../assets/fonts/fontChoices'
import { IconBold, IconClose, IconItalic, IconUnderline } from '../../components/MobileIcons'
import {
  IconMindmapAlignCenter,
  IconMindmapAlignLeft,
  IconMindmapAlignRight,
  IconMindmapPainter,
  IconMindmapStrike,
} from '../../components/icons/mindmap'
import { Sheet } from '../../components/Sheet'
import { Button, ChoiceGroup, IconButton, Stepper, Swatch, iconPx } from '../../ds'
import { FontChoices } from '../../ds/FontChoices'
import { useMobileLocale } from '../../i18n'
import type { MobileStringKey } from '../../i18n/strings'

export interface FormatSheetProps {
  readonly open: boolean
  readonly docked: boolean
  readonly controller: MapController | null
  readonly version: number
  readonly onClose: () => void
  readonly onChanged: () => void
}

type FormatTab = 'text' | 'line'

const LINE_WIDTHS = [1, 2, 3, 4, 6] as const

/** Standard document palette matching desktop `ColorPicker` (document content colors, not chrome). */
const STANDARD_DOC_COLORS = [
  '#111827',
  '#475569',
  '#dc2626',
  '#ea580c',
  '#ca8a04',
  '#16a34a',
  '#0d9488',
  '#2563eb',
  '#7c3aed',
  '#db2777',
] as const

const BRANCH_SHAPE_LABELS: Readonly<Record<BranchLineShape, MobileStringKey>> = {
  curve: 'mindmapShapeCurve',
  straight: 'mindmapShapeStraight',
  elbow: 'mindmapShapeElbow',
  roundedElbow: 'mindmapShapeRoundedElbow',
  arrowedCurve: 'mindmapShapeArrowedCurve',
  none: 'mindmapShapeNoLine',
}

const PATTERN_LABELS: Readonly<Record<LinePattern, MobileStringKey>> = {
  solid: 'mindmapPatternSolid',
  dash: 'mindmapPatternDash',
  dot: 'mindmapPatternDot',
  'dash-dot': 'mindmapPatternDashDot',
  'dash-dot-dot': 'mindmapPatternDashDotDot',
  'round-dot': 'mindmapPatternRoundDot',
}

const SUMMARY_LABELS: Readonly<Record<SummaryShape, MobileStringKey>> = {
  curly: 'mindmapSummaryCurly',
  angle: 'mindmapSummaryAngle',
  square: 'mindmapSummarySquare',
  round: 'mindmapSummaryRound',
  bracket: 'mindmapSummaryBracket',
  sharp: 'mindmapSummarySharp',
  fold: 'mindmapSummaryFold',
  straight: 'mindmapSummaryStraight',
}

const BOUNDARY_LABELS: Readonly<Record<BoundaryShape, MobileStringKey>> = {
  rect: 'mindmapBoundaryRect',
  roundedRect: 'mindmapBoundaryRoundedRect',
  scallops: 'mindmapBoundaryScallops',
  waves: 'mindmapBoundaryWaves',
  tension: 'mindmapBoundaryTension',
  polygon: 'mindmapBoundaryPolygon',
  roundedPolygon: 'mindmapBoundaryRoundedPolygon',
}

const RELATIONSHIP_LABELS: Readonly<Record<RelationshipShape, MobileStringKey>> = {
  curved: 'mindmapShapeCurve',
  straight: 'mindmapShapeStraight',
  angled: 'mindmapShapeElbow',
  zigzag: 'mindmapShapeZigzag',
}

const ARROW_LABELS: Readonly<Record<ArrowShape, MobileStringKey>> = {
  none: 'mindmapArrowNone',
  normal: 'mindmapArrowNormal',
  spearhead: 'mindmapArrowSpearhead',
  triangle: 'mindmapArrowTriangle',
  dot: 'mindmapArrowDot',
  square: 'mindmapArrowSquare',
  diamond: 'mindmapArrowDiamond',
  herringbone: 'mindmapArrowHerringbone',
}

function setTopicsFill(controller: MapController, color: string | null): void {
  const ids = controller.selectedTopicIds()
  if (ids.length === 0) return
  controller.commitEdit()
  controller.edit(
    (root) => {
      for (const id of ids) {
        const node = controller.mind.getObjById(id, root) as {
          metadata?: { style?: Record<string, unknown> }
        } | null
        if (!node) continue
        const meta = { ...(node.metadata ?? {}) }
        const style = { ...(meta.style ?? {}) }
        if (color === null) delete style.fill
        else style.fill = color
        node.metadata = { ...meta, style }
      }
    },
    { refilled: ids },
  )
}

function currentTopicFill(controller: MapController): string | null {
  const id = controller.selectedTopicIds()[0]
  if (!id) return null
  const node = controller.mind.getObjById(id, controller.mind.nodeData) as {
    metadata?: { style?: { fill?: unknown } }
  } | null
  const fill = node?.metadata?.style?.fill
  return typeof fill === 'string' ? fill.toLowerCase() : null
}

function MindmapFontField({
  controller,
  topicIds,
  onChanged,
}: {
  readonly controller: MapController
  readonly topicIds: readonly string[]
  readonly onChanged: () => void
}) {
  const { lang } = useMobileLocale()
  const labels = fontChoiceStrings(lang)
  const [open, setOpen] = useState(false)
  const families = topicIds.map((id) => {
    const topic = controller.mind.getObjById(id, controller.mind.nodeData) as MapNode | null
    return safeFontFamily(topic?.metadata?.style?.fontFamily)
  })
  const family = families[0] ?? null
  const mixed = families.some((name) => name !== family)
  const currentLabel = mixed ? labels.mixed : (family ?? labels.defaultFont)

  return (
    <div className="mindmap-section">
      <h3 className="mindmap-section-label">{labels.font}</h3>
      <Button
        aria-label={`${labels.font}: ${currentLabel}`}
        aria-expanded={open}
        disabled={topicIds.length === 0}
        onClick={() => setOpen((previous) => !previous)}
        data-testid="mindmap-font-current"
      >
        {currentLabel}
      </Button>
      {open && (
        <FontChoices
          label={labels.font}
          options={[
            { value: '', label: labels.defaultFont },
            ...documentFontChoices(
              mixed ? null : family,
              families.filter((name): name is string => name !== null),
            ),
          ]}
          value={mixed ? null : (family ?? '')}
          testId="mindmap-font-choices"
          onChange={(next) => {
            setOpen(false)
            if (controller.composing) return
            const selected = controller.selectedTopicIds()
            if (
              selected.length !== topicIds.length ||
              selected.some((id) => !topicIds.includes(id))
            ) {
              return
            }
            if (!mixed && next === (family ?? '')) return
            if (controller.formatText({ fontFamily: next || null })) onChanged()
          }}
        />
      )}
    </div>
  )
}

/**
 * Non-modal mind map format panel: adapts to topics (`text | line`), summary bracket, boundary,
 * or existing relationship selection. Renders as a bottom Sheet on <840px and a 360px side panel
 * on >=840px.
 */
export function FormatSheet({
  open,
  docked,
  controller,
  version: _version,
  onClose,
  onChanged,
}: FormatSheetProps) {
  const { t } = useMobileLocale()
  const [tab, setTab] = useState<FormatTab>('text')

  if (!open || !controller) return null

  const model = formatModel(controller)
  const textFmt = model.kind === 'topics' ? controller.textFormat() : null
  const topicIds = textFmt ? controller.selectedTopicIds() : []
  const painter = controller.formatPainter
  const nothing = model.kind === 'none'
  const showLineTab = model.kind === 'topics' && model.line !== null
  const look = themeLook(controller.themeId)
  const themeSwatches = Array.from(
    new Set(
      [look.central.fill, ...look.branches.map((b) => b.color)].filter((c): c is string =>
        Boolean(c),
      ),
    ),
  ).slice(0, 6)
  const allSwatches = Array.from(
    new Set([...themeSwatches.map((c) => c.toLowerCase()), ...STANDARD_DOC_COLORS]),
  )

  const safeFormatText = (format: Parameters<MapController['formatText']>[0]) => {
    if (controller.composing) return
    controller.formatText(format)
    onChanged()
  }

  const safeToggleTextFormat = (key: Parameters<MapController['toggleTextFormat']>[0]) => {
    if (controller.composing) return
    controller.toggleTextFormat(key)
    onChanged()
  }

  const body = (
    <div
      className="mindmap-panel-stack"
      data-format-kind={model.kind}
      data-testid="mindmap-format-body"
    >
      {nothing && <p className="mindmap-field-hint">{t('mindmapFormatNoTopic')}</p>}

      <div className="mindmap-panel-row">
        <Button
          variant={painter.active ? 'primary' : 'secondary'}
          icon={<IconMindmapPainter size={iconPx('s')} />}
          disabled={nothing && !painter.active}
          onClick={() => {
            controller.toggleFormatPainter()
            onChanged()
          }}
          data-testid="mindmap-format-painter-btn"
        >
          {t('mindmapFormatPainter')}
        </Button>
        <Button
          variant="secondary"
          disabled={nothing}
          onClick={() => {
            controller.clearFormat()
            onChanged()
          }}
          data-testid="mindmap-format-clear-btn"
        >
          {t('mindmapFormatClear')}
        </Button>
      </div>

      {showLineTab && (
        <ChoiceGroup<FormatTab>
          label={t('mindmapFormatTitle')}
          layout="row"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'text', label: t('mindmapFormatText'), testId: 'mindmap-fmt-tab-text' },
            { value: 'line', label: t('mindmapFormatLine'), testId: 'mindmap-fmt-tab-line' },
          ]}
        />
      )}

      {model.kind === 'topics' && textFmt && (!showLineTab || tab === 'text') && (
        <>
          {controller.editingText && (
            <p className="mindmap-field-hint">{t('mindmapFormatEditingNote')}</p>
          )}

          <MindmapFontField
            key={JSON.stringify(topicIds)}
            controller={controller}
            topicIds={topicIds}
            onChanged={onChanged}
          />

          <div className="mindmap-section">
            <h3 className="mindmap-section-label">{t('mindmapFormatSize')}</h3>
            <Stepper
              label={t('mindmapFormatSize')}
              value={textFmt.fontSize}
              min={FONT_SIZE_POINTS.min}
              max={FONT_SIZE_POINTS.max}
              step={1}
              decreaseLabel={t('mindmapFormatSizeDown')}
              increaseLabel={t('mindmapFormatSizeUp')}
              formatValue={(v) => t('mindmapLineWidthPoints', { n: v })}
              onChange={(val) => safeFormatText({ fontSize: val })}
              testId="mindmap-font-size-stepper"
            />
          </div>

          <div className="mindmap-section">
            <h3 className="mindmap-section-label">{t('mindmapFormatStyle')}</h3>
            <div className="mindmap-toggle-row" onPointerDown={(e) => e.preventDefault()}>
              <button
                type="button"
                className="mindmap-toggle-btn"
                aria-label={t('mindmapBold')}
                aria-pressed={textFmt.bold}
                data-testid="mindmap-fmt-bold"
                onClick={() => safeToggleTextFormat('bold')}
              >
                <IconBold size={iconPx('m')} />
              </button>
              <button
                type="button"
                className="mindmap-toggle-btn"
                aria-label={t('mindmapItalic')}
                aria-pressed={textFmt.italic}
                data-testid="mindmap-fmt-italic"
                onClick={() => safeToggleTextFormat('italic')}
              >
                <IconItalic size={iconPx('m')} />
              </button>
              <button
                type="button"
                className="mindmap-toggle-btn"
                aria-label={t('mindmapUnderline')}
                aria-pressed={textFmt.underline}
                data-testid="mindmap-fmt-underline"
                onClick={() => safeToggleTextFormat('underline')}
              >
                <IconUnderline size={iconPx('m')} />
              </button>
              <button
                type="button"
                className="mindmap-toggle-btn"
                aria-label={t('mindmapStrike')}
                aria-pressed={textFmt.strike}
                data-testid="mindmap-fmt-strike"
                onClick={() => safeToggleTextFormat('strike')}
              >
                <IconMindmapStrike size={iconPx('m')} />
              </button>
            </div>
          </div>

          <div className="mindmap-section">
            <h3 className="mindmap-section-label">{t('mindmapFormatAlign')}</h3>
            <ChoiceGroup<TextAlign>
              label={t('mindmapFormatAlign')}
              layout="row"
              activation="manual"
              value={textFmt.align}
              onChange={(align) => safeFormatText({ align })}
              options={[
                {
                  value: 'left',
                  label: <IconMindmapAlignLeft size={iconPx('s')} />,
                  ariaLabel: t('mindmapAlignLeft'),
                },
                {
                  value: 'center',
                  label: <IconMindmapAlignCenter size={iconPx('s')} />,
                  ariaLabel: t('mindmapAlignCenter'),
                },
                {
                  value: 'right',
                  label: <IconMindmapAlignRight size={iconPx('s')} />,
                  ariaLabel: t('mindmapAlignRight'),
                },
              ]}
            />
          </div>

          <div className="mindmap-section">
            <h3 className="mindmap-section-label">{t('mindmapFormatColor')}</h3>
            <div className="mindmap-swatch-grid" onPointerDown={(e) => e.preventDefault()}>
              <Button
                variant={textFmt.color === null ? 'primary' : 'secondary'}
                onClick={() => safeFormatText({ color: null })}
              >
                {t('mindmapFormatColorAuto')}
              </Button>
              {allSwatches.map((hex) => (
                <Swatch
                  key={hex}
                  label={hex}
                  color={hex}
                  selected={textFmt.color?.toLowerCase() === hex}
                  onSelect={() => safeFormatText({ color: hex as `#${string}` })}
                />
              ))}
            </div>
          </div>

          <div className="mindmap-section">
            <h3 className="mindmap-section-label">{t('mindmapFormatCase')}</h3>
            <ChoiceGroup<TextTransform>
              label={t('mindmapFormatCase')}
              tiles="normal"
              activation="manual"
              value={textFmt.textCase}
              onChange={(textCase) =>
                safeFormatText({ textCase: textCase === 'none' ? null : textCase })
              }
              options={[
                { value: 'none', label: t('mindmapCaseNone') },
                { value: 'uppercase', label: t('mindmapCaseUpper') },
                { value: 'lowercase', label: t('mindmapCaseLower') },
                { value: 'capitalize', label: t('mindmapCaseCapitalize') },
              ]}
            />
          </div>
        </>
      )}

      {model.kind === 'topics' && model.line && tab === 'line' && (
        <>
          <div className="mindmap-section">
            <h3 className="mindmap-section-label">{t('mindmapLineShape')}</h3>
            {model.line.shapeLocked && (
              <p className="mindmap-field-hint">{t('mindmapLineShapeLocked')}</p>
            )}
            <div className="mindmap-shape-grid">
              {BRANCH_LINE_SHAPES.map((shape) => {
                const selected =
                  model.line!.shape.state === 'value' && model.line!.shape.value === shape
                return (
                  <button
                    key={shape}
                    type="button"
                    className="mindmap-shape-tile"
                    aria-pressed={selected}
                    disabled={model.line!.shapeLocked}
                    data-testid={`mindmap-line-shape-${shape}`}
                    onClick={() => {
                      controller.setBranchLine({ shape })
                      onChanged()
                    }}
                  >
                    <span>{t(BRANCH_SHAPE_LABELS[shape])}</span>
                  </button>
                )
              })}
            </div>
          </div>

          <div className="mindmap-section">
            <h3 className="mindmap-section-label">{t('mindmapLineWidth')}</h3>
            <ChoiceGroup<string>
              label={t('mindmapLineWidth')}
              layout="row"
              activation="manual"
              value={model.line.width.state === 'value' ? String(model.line.width.value) : null}
              onChange={(v) => {
                controller.setBranchLine({ width: Number(v) })
                onChanged()
              }}
              options={LINE_WIDTHS.map((pt) => ({
                value: String(pt),
                label: t('mindmapLineWidthPoints', { n: pt }),
              }))}
            />
          </div>

          <div className="mindmap-section">
            <h3 className="mindmap-section-label">{t('mindmapLinePattern')}</h3>
            <ChoiceGroup<LinePattern>
              label={t('mindmapLinePattern')}
              tiles="narrow"
              activation="manual"
              value={model.line.pattern.state === 'value' ? model.line.pattern.value : null}
              onChange={(pattern) => {
                controller.setBranchLine({ pattern })
                onChanged()
              }}
              options={LINE_PATTERNS.map((pattern) => ({
                value: pattern,
                label: t(PATTERN_LABELS[pattern]),
              }))}
            />
          </div>

          <div className="mindmap-section">
            <h3 className="mindmap-section-label">{t('mindmapLineColor')}</h3>
            <div className="mindmap-swatch-grid">
              <Button
                variant={
                  model.line.color.state === 'value' && model.line.color.value === null
                    ? 'primary'
                    : 'secondary'
                }
                onClick={() => {
                  controller.setBranchLine({ color: null })
                  onChanged()
                }}
              >
                {t('mindmapColorAuto')}
              </Button>
              {allSwatches.map((hex) => (
                <Swatch
                  key={hex}
                  label={hex}
                  color={hex}
                  selected={model.line!.color.state === 'value' && model.line!.color.value === hex}
                  onSelect={() => {
                    controller.setBranchLine({ color: hex })
                    onChanged()
                  }}
                />
              ))}
            </div>
          </div>

          <div className="mindmap-section">
            <h3 className="mindmap-section-label">{t('mindmapFillColor')}</h3>
            <div className="mindmap-swatch-grid">
              <Button
                variant={currentTopicFill(controller) === null ? 'primary' : 'secondary'}
                onClick={() => {
                  setTopicsFill(controller, null)
                  onChanged()
                }}
              >
                {t('mindmapFormatColorAuto')}
              </Button>
              {allSwatches.map((hex) => (
                <Swatch
                  key={hex}
                  label={hex}
                  color={hex}
                  selected={currentTopicFill(controller) === hex}
                  onSelect={() => {
                    setTopicsFill(controller, hex)
                    onChanged()
                  }}
                />
              ))}
            </div>
          </div>
        </>
      )}

      {model.kind === 'summary' && (
        <div className="mindmap-section">
          <h3 className="mindmap-section-label">{t('mindmapFormatSummary')}</h3>
          <div className="mindmap-shape-grid">
            {SUMMARY_SHAPES.map((shape) => {
              const selected = model.shape.state === 'value' && model.shape.value === shape
              return (
                <button
                  key={shape}
                  type="button"
                  className="mindmap-shape-tile"
                  aria-pressed={selected}
                  onClick={() => {
                    controller.setSummaryStyle({ shape })
                    onChanged()
                  }}
                >
                  <span>{t(SUMMARY_LABELS[shape])}</span>
                </button>
              )
            })}
          </div>
          <div className="mindmap-panel-row">
            <Button
              variant="danger"
              onClick={() => {
                void controller.removeSummary(model.id)
                onChanged()
              }}
            >
              {t('mindmapDelete')}
            </Button>
          </div>
        </div>
      )}

      {model.kind === 'boundary' && (
        <>
          <div className="mindmap-section">
            <h3 className="mindmap-section-label">{t('mindmapFormatBoundary')}</h3>
            <div className="mindmap-shape-grid">
              {BOUNDARY_SHAPES.map((shape) => {
                const selected =
                  model.format.shape.state === 'value' && model.format.shape.value === shape
                return (
                  <button
                    key={shape}
                    type="button"
                    className="mindmap-shape-tile"
                    aria-pressed={selected}
                    onClick={() => {
                      controller.setBoundaryStyle({ shape })
                      onChanged()
                    }}
                  >
                    <span>{t(BOUNDARY_LABELS[shape])}</span>
                  </button>
                )
              })}
            </div>
          </div>

          <div className="mindmap-section">
            <h3 className="mindmap-section-label">{t('mindmapBoundaryLineColor')}</h3>
            <div className="mindmap-swatch-grid">
              <Button
                variant={
                  model.format.color.state === 'value' && model.format.color.value === null
                    ? 'primary'
                    : 'secondary'
                }
                onClick={() => {
                  controller.setBoundaryStyle({ color: null })
                  onChanged()
                }}
              >
                {t('mindmapColorAuto')}
              </Button>
              {allSwatches.map((hex) => (
                <Swatch
                  key={hex}
                  label={hex}
                  color={hex}
                  selected={
                    model.format.color.state === 'value' && model.format.color.value === hex
                  }
                  onSelect={() => {
                    controller.setBoundaryStyle({ color: hex })
                    onChanged()
                  }}
                />
              ))}
            </div>
          </div>

          <div className="mindmap-section">
            <h3 className="mindmap-section-label">{t('mindmapBoundaryFill')}</h3>
            <div className="mindmap-swatch-grid">
              <Button
                variant={
                  model.format.fill.state === 'value' && model.format.fill.value === null
                    ? 'primary'
                    : 'secondary'
                }
                onClick={() => {
                  controller.setBoundaryStyle({ fill: null })
                  onChanged()
                }}
              >
                {t('mindmapColorAuto')}
              </Button>
              <Button
                variant={
                  model.format.fill.state === 'value' && model.format.fill.value === 'none'
                    ? 'primary'
                    : 'secondary'
                }
                onClick={() => {
                  controller.setBoundaryStyle({ fill: 'none' })
                  onChanged()
                }}
              >
                {t('mindmapBoundaryFillNone')}
              </Button>
              {allSwatches.map((hex) => (
                <Swatch
                  key={hex}
                  label={hex}
                  color={hex}
                  selected={model.format.fill.state === 'value' && model.format.fill.value === hex}
                  onSelect={() => {
                    controller.setBoundaryStyle({ fill: hex })
                    onChanged()
                  }}
                />
              ))}
            </div>
          </div>

          <div className="mindmap-panel-row">
            <Button
              variant="secondary"
              onClick={() => {
                controller.editBoundaryTitle(model.id)
                onChanged()
              }}
            >
              {t('mindmapEditTitle')}
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                controller.removeBoundary(model.id)
                onChanged()
              }}
            >
              {t('mindmapRemoveBoundary')}
            </Button>
          </div>
        </>
      )}

      {model.kind === 'relationship' && (
        <>
          <div className="mindmap-section">
            <h3 className="mindmap-section-label">{t('mindmapFormatRelationship')}</h3>
            <ChoiceGroup<RelationshipShape>
              label={t('mindmapLineShape')}
              tiles="narrow"
              activation="manual"
              value={model.format.shape.state === 'value' ? model.format.shape.value : null}
              onChange={(shape) => {
                controller.setRelationshipStyle({ shape })
                onChanged()
              }}
              options={RELATIONSHIP_SHAPES.map((shape) => ({
                value: shape,
                label: t(RELATIONSHIP_LABELS[shape]),
              }))}
            />
          </div>

          <div className="mindmap-section">
            <h3 className="mindmap-section-label">{t('mindmapRelBegin')}</h3>
            <ChoiceGroup<ArrowShape>
              label={t('mindmapRelBegin')}
              tiles="narrow"
              activation="manual"
              value={model.format.begin.state === 'value' ? model.format.begin.value : null}
              onChange={(begin) => {
                controller.setRelationshipStyle({ begin })
                onChanged()
              }}
              options={ARROW_SHAPES.map((arrow) => ({
                value: arrow,
                label: t(ARROW_LABELS[arrow]),
              }))}
            />
          </div>

          <div className="mindmap-section">
            <h3 className="mindmap-section-label">{t('mindmapRelEnd')}</h3>
            <ChoiceGroup<ArrowShape>
              label={t('mindmapRelEnd')}
              tiles="narrow"
              activation="manual"
              value={model.format.end.state === 'value' ? model.format.end.value : null}
              onChange={(end) => {
                controller.setRelationshipStyle({ end })
                onChanged()
              }}
              options={ARROW_SHAPES.map((arrow) => ({
                value: arrow,
                label: t(ARROW_LABELS[arrow]),
              }))}
            />
          </div>

          <div className="mindmap-section">
            <h3 className="mindmap-section-label">{t('mindmapLineColor')}</h3>
            <div className="mindmap-swatch-grid">
              <Button
                variant={
                  model.format.color.state === 'value' && model.format.color.value === null
                    ? 'primary'
                    : 'secondary'
                }
                onClick={() => {
                  controller.setRelationshipStyle({ color: null })
                  onChanged()
                }}
              >
                {t('mindmapColorAuto')}
              </Button>
              {allSwatches.map((hex) => (
                <Swatch
                  key={hex}
                  label={hex}
                  color={hex}
                  selected={
                    model.format.color.state === 'value' && model.format.color.value === hex
                  }
                  onSelect={() => {
                    controller.setRelationshipStyle({ color: hex })
                    onChanged()
                  }}
                />
              ))}
            </div>
          </div>

          <div className="mindmap-panel-row">
            {controller.mind.currentArrow && (
              <Button
                variant="secondary"
                onClick={() => {
                  if (controller.mind.currentArrow) {
                    controller.mind.editArrowLabel(controller.mind.currentArrow)
                  }
                }}
              >
                {t('mindmapEditTitle')}
              </Button>
            )}
            {model.format.hasCurve && (
              <Button
                variant="secondary"
                onClick={() => {
                  controller.resetRelationshipCurve()
                  onChanged()
                }}
              >
                {t('mindmapRelCurveAuto')}
              </Button>
            )}
          </div>
        </>
      )}
    </div>
  )

  if (docked) {
    return (
      <aside
        className="mindmap-side-panel"
        aria-label={t('mindmapFormatTitle')}
        data-testid="mindmap-format-panel"
      >
        <header className="mindmap-side-panel-header">
          <h2 className="mindmap-side-panel-title">{t('mindmapFormatTitle')}</h2>
          <IconButton
            label={t('cancel')}
            icon={<IconClose size={iconPx('m')} />}
            onClick={onClose}
          />
        </header>
        <div className="mindmap-side-panel-body">{body}</div>
      </aside>
    )
  }

  return (
    <Sheet
      open={open}
      title={t('mindmapFormatTitle')}
      closeLabel={t('cancel')}
      onClose={onClose}
      modal={false}
      initialDetent="medium"
      testId="mindmap-format-sheet"
    >
      {body}
    </Sheet>
  )
}
