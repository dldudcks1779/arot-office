/** Split only top-level selectors; commas in :is(), attributes, or escaped names stay put. */
export function scopeSelectors(selector: string, scope: string): string {
  const parts: string[] = []
  let start = 0
  let depth = 0
  let quote = ''
  for (let i = 0; i < selector.length; i++) {
    const char = selector[i]!
    if (char === '\\') {
      i += 1
    } else if (quote) {
      if (char === quote) quote = ''
    } else if (char === '"' || char === "'") {
      quote = char
    } else if (char === '(' || char === '[') {
      depth += 1
    } else if (char === ')' || char === ']') {
      depth -= 1
    } else if (char === ',' && depth === 0) {
      parts.push(selector.slice(start, i))
      start = i + 1
    }
  }
  parts.push(selector.slice(start))
  return parts
    .map((part) => {
      const item = part.trim()
      const root = /^(?:html|body|:root)(?![\w-])/u
      return root.test(item) ? item.replace(root, scope) : `${scope} ${item}`
    })
    .join(', ')
}

/** Parse the PC stylesheet without activating it, then keep its selectors inside the page view. */
export function scopedStyles(document: Document, css: string, scope: string): string {
  const source = document.createElement('style')
  source.media = 'not all'
  source.textContent = css
  document.head.append(source)
  const rules = (list: CSSRuleList): string =>
    Array.from(list, (rule) => {
      if ('selectorText' in rule && 'style' in rule) {
        const style = rule as CSSStyleRule
        return `${scopeSelectors(style.selectorText, scope)} { ${style.style.cssText} }`
      }
      if ('conditionText' in rule && 'cssRules' in rule) {
        const group = rule as CSSConditionRule
        const prelude = group.cssText.slice(0, group.cssText.indexOf('{'))
        if (prelude.trim() === '@media print') return ''
        return `${prelude} { ${rules(group.cssRules)} }`
      }
      return ''
    }).join('\n')
  try {
    return source.sheet ? rules(source.sheet.cssRules) : ''
  } finally {
    source.remove()
  }
}
