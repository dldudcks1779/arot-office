import '../../src/renderer/styles/mobile-tokens.css'
import React from 'react'
import { createRoot } from 'react-dom/client'
import { FloatingRow, FloatingTools, FloatingVisibilityProvider } from '../../src/renderer/ds'
import { HtmlPreviewFrame } from '../../src/renderer/editors/html/HtmlPreviewFrame'
import { HtmlSourceView } from '../../src/renderer/editors/html/HtmlSourceView'
import { MobileLocaleProvider } from '../../src/renderer/i18n'
import { MarkdownFindSheet } from '../../src/renderer/editors/markdownFindSheet'
import { MarkdownHideSheet } from '../../src/renderer/editors/markdownHideSheet'
import { HtmlTextEditSheet } from '../../src/renderer/editors/html/HtmlTextEditSheet'
import '../../src/renderer/editors/html/htmlEditor.css'
const root = createRoot(document.querySelector('main')!)
const draw = (source: string, tools = true, raw = false) =>
  root.render(
    <FloatingVisibilityProvider
      wide={false}
      editing={false}
      hardwareKeyboard={false}
      screenReader={false}
      aiBusy={false}
    >
      {(visibility) => (
        <FloatingRow wide={false} visibility={visibility}>
          <div className="web-html-viewport">
            {raw ? (
              <HtmlSourceView readOnly value={source} label="source" onChange={() => {}} />
            ) : (
              <HtmlPreviewFrame srcDoc={source} title="preview" />
            )}
          </div>
          {tools && (
            <FloatingTools
              label="Tools"
              items={[{ id: 'sample', label: 'test', icon: null, onPress() {} }]}
            />
          )}
        </FloatingRow>
      )}
    </FloatingVisibilityProvider>,
  )
const noop = () => {}
const showSheet = (lang: 'de' | 'it', name: 'find' | 'hide' | 'text') =>
  root.render(
    <MobileLocaleProvider lang={lang}>
      {name === 'find' ? (
        <MarkdownFindSheet
          open
          mode="edit"
          canEdit
          text="abc"
          getEditor={() => null}
          onEnterEdit={noop}
          onClose={noop}
          notify={noop}
        />
      ) : name === 'hide' ? (
        <MarkdownHideSheet open defaultLabel="name" onConfirm={noop} onCancel={noop} />
      ) : (
        <HtmlTextEditSheet
          plan={{ kind: 'text', sid: 1, value: 'abc' }}
          onApply={noop}
          onCancel={noop}
          onEditInSource={noop}
        />
      )}
    </MobileLocaleProvider>,
  )

Object.assign(window, { draw, showSheet })
