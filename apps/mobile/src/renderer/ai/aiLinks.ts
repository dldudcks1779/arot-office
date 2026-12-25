// Links to a place in the open document, as the desktop's tools teach the model to write them
// ([B12](sheetnav://B12)). One the open document can follow is a link; any other is only its words.
import type { EditorAiLinks } from '../editors/editorKind'

// A model now and then makes up the scheme ([F5](sheet-1://F5)): only its words too. Web
// addresses stay as they are written.
const PLACE_LINK = /\[([^\]\n]+)\]\(((?!https?:)[a-z][\w+.-]*:\/\/(?:[^\s()]|\([^\s()]*\))*)\)/gi

export function readableAiText(text: string, links?: Pick<EditorAiLinks, 'scheme'>): string {
  return text.replace(PLACE_LINK, (whole: string, label: string, href: string) =>
    links && href.startsWith(links.scheme) ? whole : label,
  )
}
