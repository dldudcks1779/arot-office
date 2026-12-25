/** Runs the image engine away from the page: one call can take seconds on a large photo. */
import {
  ImageEngineError,
  ImageSession,
  initImageEngine,
  type ImageCommand,
  type ImageFile,
  type Pixels,
} from '@genoffice/image-engine'
import type {
  Drawn,
  EngineCalls,
  EngineReply,
  EngineRequest,
  GlancedPhoto,
  PictureState,
  SaveChoice,
} from './protocol'

/** `self` is typed as a window here; in a worker it has these two. */
const scope = self as unknown as {
  postMessage(reply: EngineReply, transfer?: Transferable[]): void
  onmessage: (event: MessageEvent<EngineRequest>) => void
}
const ready = initImageEngine()

let session: ImageSession | null = null

function current(): ImageSession {
  if (!session) throw new Error('no picture is open')
  return session
}

/** Canvas bitmaps keep colour multiplied by opacity; the engine's own pixels stay exact. */
function bitmapOf({ data, width, height }: Pixels): Promise<ImageBitmap> {
  return createImageBitmap(new ImageData(data, width, height))
}

async function state(): Promise<PictureState> {
  return { info: current().info(), frame: await bitmapOf(current().composite()) }
}

/** Commands name a drawn bitmap by its place in `drawn`. */
function applyTo(
  target: ImageSession,
  label: string,
  commands: readonly ImageCommand[],
  drawn: readonly Drawn[],
): void {
  const ids = drawn.map((pixels) => target.addResource(pixels))
  target.apply(
    label,
    commands.map((command) =>
      'resource' in command && command.resource !== undefined
        ? { ...command, resource: ids[command.resource] }
        : command,
    ),
  )
}

/** For one look at a file beside the open picture. Its pixels are gone again afterwards. */
async function withFile<T>(
  bytes: Uint8Array,
  use: (file: ImageSession) => T | Promise<T>,
): Promise<T> {
  const file = ImageSession.open(bytes)
  try {
    return await use(file)
  } finally {
    file.dispose()
  }
}

function fileOf(
  picture: ImageSession,
  { format, quality, maxBytes, keepMetadata }: SaveChoice,
): ImageFile {
  if (maxBytes !== null) return picture.encodeWithin(format, maxBytes, keepMetadata)
  const { width, height } = picture.info()
  return { bytes: picture.encode(format, { quality, keepMetadata }), width, height }
}

async function glanceAt(file: ImageSession, thumbSide: number): Promise<GlancedPhoto> {
  const { width, height } = file.info()
  const frame = await bitmapOf(file.preview([], thumbSide))
  return { width, height, source: file.source(), frame }
}

type Async<F> = F extends (...args: infer A) => infer R ? (...args: A) => R | Promise<R> : never

const calls: { [K in keyof EngineCalls]: Async<EngineCalls[K]> } = {
  async open(bytes) {
    session?.dispose()
    session = null
    session = ImageSession.open(bytes)
    return { source: session.source(), ...(await state()) }
  },
  apply(label, commands, drawn) {
    applyTo(current(), label, commands, drawn)
    return state()
  },
  undo() {
    current().undo()
    return state()
  },
  redo() {
    current().redo()
    return state()
  },
  preview: (commands, maxSide) => bitmapOf(current().preview(commands, maxSide)),
  isOpaque() {
    const { data } = current().composite()
    for (let i = 3; i < data.length; i += 4) if (data[i] !== 255) return false
    return true
  },
  encode: (choice) => fileOf(current(), choice),
  faces: () => current().faces(),
  glance: (bytes, thumbSide) => withFile(bytes, (file) => glanceAt(file, thumbSide)),
  scan: (bytes, thumbSide) =>
    withFile(bytes, async (file) => ({
      ...(await glanceAt(file, thumbSide)),
      faces: file.faces(),
    })),
  rewrite: (bytes, commands, drawn, choice) =>
    withFile(bytes, (file) => {
      if (commands.length > 0) applyTo(file, 'rewrite', commands, drawn)
      return fileOf(file, choice).bytes
    }),
}

function transfersOf(value: unknown): Transferable[] {
  if (value instanceof ImageBitmap) return [value]
  if (value instanceof Uint8Array) return [value.buffer as ArrayBuffer]
  const { frame, bytes } = (value ?? {}) as Partial<PictureState & ImageFile>
  if (bytes) return [bytes.buffer as ArrayBuffer]
  return frame ? [frame] : []
}

async function answer({ id, call, args }: EngineRequest): Promise<void> {
  try {
    await ready
    const value = await (calls[call] as (...args: unknown[]) => unknown)(...args)
    scope.postMessage({ id, value }, transfersOf(value))
  } catch (err) {
    const failure =
      err instanceof ImageEngineError
        ? { code: err.code, message: err.message, index: err.index }
        : { code: 'crashed' as const, message: err instanceof Error ? err.message : String(err) }
    scope.postMessage({ id, failure })
  }
}

// Some calls wait for a bitmap: the next one must not start in between.
let last = Promise.resolve()
scope.onmessage = (event) => {
  last = last.then(() => answer(event.data))
}
