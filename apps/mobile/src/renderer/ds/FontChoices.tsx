import { ChoiceGroup } from './Choices'

export interface FontChoice<T extends string = string> {
  readonly value: T
  readonly label: string
  readonly previewFamily?: string
  readonly testId?: string
}

interface FontChoicesProps<T extends string> {
  readonly label: string
  /** Choices allowed by the editor, including closed lists such as the PDF fonts. */
  readonly options: readonly FontChoice<T>[]
  /** A selected option or null. The trigger owns current, inherited, mixed and disabled states. */
  readonly value: T | null
  readonly onChange: (value: T) => void
  readonly layout?: 'list' | 'row'
  readonly testId?: string
}

export function FontChoices<T extends string>({
  label,
  options,
  value,
  onChange,
  layout = 'list',
  testId,
}: FontChoicesProps<T>) {
  return (
    <div className={layout === 'row' ? 'ds-font-choices-row' : undefined}>
      <ChoiceGroup
        label={label}
        options={options.map((option) => ({
          value: option.value,
          label: (
            <span className="ds-font-choice">
              <bdi>{option.label}</bdi>
              {option.previewFamily && (
                <span
                  aria-hidden="true"
                  dir="ltr"
                  className="ds-font-choice-sample"
                  style={{ fontFamily: option.previewFamily }}
                >
                  가나다 Aa
                </span>
              )}
            </span>
          ),
          ariaLabel: option.label,
          testId: option.testId,
        }))}
        value={value}
        onChange={onChange}
        layout={layout === 'row' ? 'row' : 'grid'}
        tiles={layout === 'list' ? 'list' : undefined}
        activation="manual"
        testId={testId}
      />
    </div>
  )
}
