/** Many photos on their way through the face finder. */
import { PLAIN_SAVE } from '../engine/protocol'
import { ownFormat, PhotoList, type OnStep, type SaveOutcome } from '../photos/photo-list'
import { coverEdit, marksOf, type Cover } from './face-marks'

export class FacePhotos extends PhotoList {
  protected override async look(bytes: Uint8Array, thumbSide: number) {
    const found = await this.engine.call('scan', bytes, thumbSide)
    const { width, height, source, faces, frame } = found
    return { width, height, source, thumb: frame, marks: marksOf(faces, { width, height }) }
  }

  save(cover: Cover, keepMetadata: boolean, onStep: OnStep): Promise<SaveOutcome> {
    return this.saveAll(({ marks, source }) => {
      const edit = coverEdit(marks, cover)
      if (edit.commands.length === 0 && keepMetadata) return null
      return { ...edit, choice: { ...PLAIN_SAVE, format: ownFormat(source!), keepMetadata } }
    }, onStep)
  }
}
