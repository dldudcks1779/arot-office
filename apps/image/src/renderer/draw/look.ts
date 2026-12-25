import type { ImageCommand } from '@genoffice/image-engine'

/** Where the colour sliders stand. */
export interface Look {
  brightness: number
  contrast: number
  saturation: number
  hue: number
  temperature: number
  gamma: number
  sharpen: number
  blur: number
}

export const PLAIN_LOOK: Look = {
  brightness: 0,
  contrast: 0,
  saturation: 0,
  hue: 0,
  temperature: 0,
  gamma: 1,
  sharpen: 0,
  blur: 0,
}

/** Only what differs from the untouched picture. */
export function lookCommands(look: Look): ImageCommand[] {
  const { brightness, contrast, saturation, hue, temperature, gamma, sharpen, blur } = look
  const commands: (ImageCommand | false)[] = [
    (brightness !== 0 || contrast !== 0) && { op: 'brightnessContrast', brightness, contrast },
    temperature !== 0 && { op: 'temperature', amount: temperature },
    (hue !== 0 || saturation !== 0) && { op: 'hueSaturation', hue, saturation },
    gamma !== 1 && { op: 'gamma', value: gamma },
    blur !== 0 && { op: 'blur', radius: blur },
    sharpen !== 0 && { op: 'sharpen', amount: sharpen },
  ]
  return commands.filter((command) => command !== false)
}
