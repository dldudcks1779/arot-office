// Icons of the voice notes: the set of the approved mock-up, on the 24-unit grid of SvgIcon.
import fileVoiceSvg from '../../editors/voice/assets/file-voice.svg'
import { SvgIcon, type IconProps } from './svgIcon'
import type { DocTypeIconMap } from './types'

export const voiceDocTypeIcons: DocTypeIconMap = {
  voicenote: fileVoiceSvg,
}

export function IconVoiceMic(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M12 3.5a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0v-5a3 3 0 0 1 3-3z" />
      <path d="M6 11a6 6 0 0 0 12 0M12 17v3.5" />
    </SvgIcon>
  )
}

export function IconVoicePause(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M8.5 5.5v13M15.5 5.5v13" />
    </SvgIcon>
  )
}

export function IconVoiceStop(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M7 7h10v10H7z" />
    </SvgIcon>
  )
}

export function IconVoiceFlag(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M6.5 20.5v-17M6.5 4.5h11l-2.5 4 2.5 4h-11" />
    </SvgIcon>
  )
}

export function IconVoicePen(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M4.5 19.5h3.8L19 8.8 15.2 5 4.5 15.7zM13 7.2l3.8 3.8" />
    </SvgIcon>
  )
}

export function IconVoiceTrash(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M4.5 6.5h15M9.5 6.5V4h5v2.5M6.5 6.5l1 13.5h9l1-13.5" />
    </SvgIcon>
  )
}

export function IconVoicePlay(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M8 5.5v13l10.5-6.5z" />
    </SvgIcon>
  )
}

export function IconVoiceBack(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M11.5 6l-6 6 6 6M18.5 6l-6 6 6 6" />
    </SvgIcon>
  )
}

export function IconVoiceForward(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M12.5 6l6 6-6 6M5.5 6l6 6-6 6" />
    </SvgIcon>
  )
}

export function IconVoicePeople(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M9 5.5a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM3.5 19c0-3 2.4-4.8 5.5-4.8s5.5 1.8 5.5 4.8M15.8 6a2.8 2.8 0 0 1 0 5.2M17.2 14.6c2 .6 3.3 2.1 3.3 4.4" />
    </SvgIcon>
  )
}

export function IconVoiceSplit(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M4.5 6h15M4.5 18h15M9 12h6" />
    </SvgIcon>
  )
}

export function IconVoiceAgain(props: IconProps) {
  return (
    <SvgIcon {...props}>
      <path d="M19 12a7 7 0 1 1-2-4.9M19 4v4h-4" />
    </SvgIcon>
  )
}
