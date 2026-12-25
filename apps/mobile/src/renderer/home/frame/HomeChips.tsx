import { HomeActStarIcon } from '../../components/icons/home'
import { Chip, iconPx } from '../../ds'
import { useMobileLocale } from '../../i18n'
import type { HomeChip } from './frameModel'
import './homeFrame.css'

type Translate = ReturnType<typeof useMobileLocale>['t']

/** The words on a chip: All, Favorites, the group's name, or the format family. */
export function chipLabel(chip: HomeChip, t: Translate): string {
  switch (chip.kind) {
    case 'all':
      return t('homeListAll')
    case 'favorites':
      return t('homeListFavorites')
    case 'group':
      return chip.name
    case 'family':
      if (chip.family === 'hwp') return t('homeListFamilyHwp')
      if (chip.family === 'md') return t('homeListFamilyMd')
      if (chip.family === 'xmind') return t('mindmapKindLabel')
      return chip.family.toUpperCase()
  }
}

export interface HomeChipsProps {
  readonly chips: readonly HomeChip[]
  readonly current: string
  readonly onSelect: (id: string) => void
}

/** One-choice filter chips over the list (spec 3.3); the chosen one is pressed. */
export function HomeChips({ chips, current, onSelect }: HomeChipsProps) {
  const { t } = useMobileLocale()
  return (
    <div
      className="home-frame-chips"
      role="group"
      aria-label={t('homeListChips')}
      data-testid="home-chips"
    >
      {chips.map((chip) => {
        const pressed = chip.id === current
        return (
          <Chip
            key={chip.id}
            selected={pressed}
            icon={
              chip.kind === 'favorites' ? (
                <HomeActStarIcon size={iconPx('s')} fill={pressed ? 'currentColor' : 'none'} />
              ) : undefined
            }
            data-testid={`home-chip-${chip.id.replace(':', '-')}`}
            onClick={() => onSelect(chip.id)}
          >
            {chipLabel(chip, t)}
          </Chip>
        )
      })}
    </div>
  )
}
