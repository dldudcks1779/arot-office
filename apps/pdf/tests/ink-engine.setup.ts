// The handwriting engine is WebAssembly that the renderer loads by URL (`initInkEngine()`),
// which jsdom cannot fetch. Load it from the committed file before every test file so code
// under test can call `initInkEngine()` as it does in the app (it then does nothing).
import { ensureInkEngineSync } from '@genoffice/ink-engine/node'

ensureInkEngineSync()
