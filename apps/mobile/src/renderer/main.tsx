import './polyfills'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/mobile-tokens.css'
import { MobileApp } from './App'
import { attachWheelPan } from './editors/wheelScroll'

// Prevent WebKit (iOS WKWebView) from pinch-zooming the whole page chrome;
// document areas handle two-finger zoom inside their own viewports.
const blockPageGesture = (event: Event) => {
  event.preventDefault()
}
document.addEventListener('gesturestart', blockPageGesture, { passive: false })
document.addEventListener('gesturechange', blockPageGesture, { passive: false })

// Trackpad and mouse wheels move the app's own scroll boxes instead of the viewport/frame
// (the app root is `overflow: clip`). WKWebView cannot be trusted to route a two-finger
// gesture to the right box on iPad, so every screen decides here: see `attachWheelPan`.
attachWheelPan(document)

const rootEl = document.getElementById('root')
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <MobileApp />
    </StrictMode>,
  )
}
