// Mobile design system parts (docs/plans/mobile-v1/DSN.md). Parts hold no text of their
// own: every name, label and message comes from the caller's strings. Importing this
// module loads ds.css, which only styles ds-* classes.
import './ds.css'

export { ICON_SIZE, iconPx, PROGRESS_DELAY_MS, type IconSize } from './sizes'
export { Icon, type IconProps } from './Icon'
export {
  Button,
  IconButton,
  Chip,
  type ButtonProps,
  type ButtonVariant,
  type IconButtonProps,
  type ChipProps,
} from './Buttons'
export {
  ChoiceGroup,
  Swatch,
  type ChoiceGroupProps,
  type ChoiceOption,
  type SwatchProps,
} from './Choices'
export {
  Switch,
  SwitchRow,
  SettingsGroup,
  ListRow,
  ActionList,
  type SwitchProps,
  type SwitchRowProps,
  type SettingsGroupProps,
  type ListRowProps,
  type ActionItem,
  type ActionListProps,
} from './Lists'
export {
  ScreenHeader,
  EmptyState,
  StickyActions,
  InlineNotice,
  type ScreenHeaderProps,
  type EmptyStateProps,
  type InlineNoticeProps,
} from './Layout'
export {
  FloatingRow,
  useFloatingRow,
  type FloatingRowProps,
  type FloatingRowState,
  type FloatingVisibility,
} from './FloatingRow'
export {
  fitsWidth,
  FLOATING_TUNING,
  floatingHideReducer,
  floatingVisibility,
  INITIAL_FLOATING_HIDE,
  type FloatingEnvironment,
  type FloatingHideEvent,
  type FloatingHideState,
} from './floatingVisibility'
export {
  FloatingFreeze,
  FloatingSurface,
  FloatingVisibilityProvider,
  useFloatingReporter,
  useFloatingSurface,
  type FloatingReporter,
  type FloatingVisibilityProviderProps,
} from './FloatingHide'
export type { FloatingProgress, FloatingSurfaceOptions } from './floatingSurface'
export {
  floatingRowLayout,
  type FloatingRowDecision,
  type FloatingRowInput,
} from './floatingRowLayout'
export { FloatingTools, type FloatingToolItem, type FloatingToolsProps } from './FloatingTools'
export { PageIndicator, type PageIndicatorProps, type PageStep } from './PageIndicator'
export {
  ActionTiles,
  EditBar,
  EditBarButton,
  type ActionTile,
  type EditBarButtonItem,
  type EditBarItem,
  type EditBarProps,
} from './EditBar'
export {
  SelectionHandles,
  SelectionLayer,
  SelectionMenu,
  type SelectionEdgeName,
  type SelectionHandle,
  type SelectionHandlesProps,
  type SelectionMenuAction,
  type SelectionMenuIconAction,
  type SelectionMenuProps,
} from './Selection'
export { Stepper, type StepperProps } from './Stepper'
export { PageThumbGrid, type PageThumbGridProps } from './PageThumbGrid'
export { PageThumbList, type PageThumbListProps } from './PageThumbList'
export {
  Spinner,
  LinearProgress,
  DocSkeleton,
  useDelayedVisible,
  type SpinnerProps,
  type LinearProgressProps,
  type DocSkeletonProps,
  type WaitStart,
} from './Progress'
export { canShowTip, boxesOverlap, pickTipBox, type TipScreenState, type Box } from './tips'
