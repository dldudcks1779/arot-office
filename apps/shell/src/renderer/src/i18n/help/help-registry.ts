// Modified for arot-office from IeumOffice / GenOffice (Apache-2.0).
/**
 * The in-app manual's topic registry (issue #1520).
 *
 * Each topic is one markdown file per language under ./topics (`<id>.zh.md`,
 * `<id>.en.md`), bundled at build time via import.meta.glob(?raw). A topic is
 * discovered by listing it here — the registry is what search indexes and the
 * sidebar renders, so a feature without a manual entry is a visible gap in
 * this list rather than an invisible one.
 */

import { imageEditorOffered } from '../../../../shared/image-editor-query'
import { voiceNotesOffered } from '../../../../shared/voice-notes-query'
import { brandText, LANGS, PRODUCT_WEBSITE } from '@genoffice/i18n'
import { topicTitle } from './help-titles'

export type HelpGroupId = 'start' | 'apps' | 'ai' | 'manage'

export interface HelpGroup {
  id: HelpGroupId
}

export const HELP_GROUPS: HelpGroup[] = [
  { id: 'start' },
  { id: 'apps' },
  { id: 'ai' },
  { id: 'manage' },
]

export interface HelpTopicMeta {
  id: string
  group: HelpGroupId
  /** within-group sort key */
  order: number
  /** search terms beyond the title (both languages welcome) */
  keywords: string[]
}

/** Authoritative topic list. Body files live in ./topics/<id>.<lang>.md (./held for what is not released) */
const ALL_HELP_TOPICS: HelpTopicMeta[] = [
  {
    id: 'install',
    group: 'start',
    order: 1,
    keywords: [
      '安装',
      'install',
      '下载',
      'download',
      'windows',
      'exe',
      '更新',
      'update',
      '安装包',
      'mac',
      'macos',
      'dmg',
      'linux',
      'appimage',
      'smartscreen',
      'edge',
    ],
  },
  {
    id: 'getting-started',
    group: 'start',
    order: 2,
    keywords: ['界面', 'overview', '标签页', 'tab', '窗口', '保存', 'save', '快捷键', 'shortcuts'],
  },
  {
    id: 'home-screen',
    group: 'start',
    order: 3,
    keywords: [
      '最近',
      'recents',
      '收藏',
      'starred',
      '文件夹',
      'folders',
      '回收站',
      'trash',
      '搜索',
      'search',
    ],
  },
  {
    id: 'tabs-and-windows',
    group: 'start',
    order: 4,
    keywords: [
      '重命名',
      'rename',
      '双击',
      'double-click',
      '拖拽',
      'drag',
      '分离',
      'detach',
      '排序',
      'reorder',
    ],
  },
  {
    id: 'shortcuts',
    group: 'start',
    order: 5,
    keywords: [
      '快捷键',
      'shortcuts',
      '键盘',
      'keyboard',
      'hotkeys',
      '快捷方式',
      'command',
      'chord',
      'mac',
      'windows',
      'linux',
      'ctrl',
    ],
  },
  {
    id: 'docs',
    group: 'apps',
    order: 1,
    keywords: [
      '紧凑',
      'compact',
      'word',
      '文档',
      '样式',
      'styles',
      '表格',
      'table',
      '页眉',
      'header',
      '目录',
      'toc',
      '批注',
      'comments',
      'docx',
    ],
  },
  {
    id: 'sheets',
    group: 'apps',
    order: 2,
    keywords: ['excel', '表格', '公式', 'formula', 'xlsx', 'csv', 'tsv', 'sheet', '单元格', 'cell'],
  },
  {
    id: 'slides',
    group: 'apps',
    order: 3,
    keywords: [
      'ppt',
      'pptx',
      '幻灯片',
      '演示',
      '版式',
      'layout',
      '母版',
      'master',
      '图表',
      'chart',
    ],
  },
  {
    id: 'pdf',
    group: 'apps',
    order: 4,
    keywords: [
      '证书',
      'certificate',
      '数字签名',
      'digital signature',
      '高亮',
      'highlight',
      '便签',
      'note',
      '涂黑',
      'redact',
      '签名',
      'signature',
      '表单',
      'form',
      '合并',
      'merge',
      '拆分',
      'split',
    ],
  },
  {
    id: 'pdf-tools',
    group: 'apps',
    // right after the PDF editor
    order: 4.5,
    keywords: [
      'PDF 工具',
      'PDF tools',
      'PDF 도구',
      '合并',
      'merge',
      '双面打印',
      'two-sided',
      '空白页',
      'blank pages',
      '背景',
      'background',
      '注释',
      'annotations',
      '图片',
      'images',
      '文本',
      'text',
    ],
  },
  {
    id: 'markdown',
    group: 'apps',
    order: 5,
    keywords: [
      '源码',
      'source',
      '图床',
      'image host',
      'txt',
      'json',
      'md',
      'markdown',
      '预览',
      'preview',
      'gfm',
    ],
  },
  {
    id: 'html',
    group: 'apps',
    order: 6,
    keywords: ['网页', 'html', '预览', 'preview', '检查器', 'inspector'],
  },
  {
    id: 'epub',
    group: 'apps',
    order: 7,
    keywords: [
      'epub',
      '电子书',
      'e-book',
      'ebook',
      '전자책',
      '翻译',
      'translate',
      '번역',
      '双语',
      'bilingual',
      '대역',
      '目录',
      'contents',
      'drm',
    ],
  },
  {
    id: 'diagram',
    group: 'apps',
    order: 8,
    keywords: [
      'drawio',
      'draw.io',
      'dio',
      'diagram',
      '다이어그램',
      '图表',
      '绘图',
      'flowchart',
      '순서도',
      '流程图',
      'mermaid',
      'visio',
      'vsdx',
    ],
  },
  {
    id: 'whiteboard',
    group: 'apps',
    order: 9,
    keywords: [
      'whiteboard',
      '화이트보드',
      '白板',
      'ホワイトボード',
      'sticky',
      '포스트잇',
      'excalidraw',
      'pdf',
      'pen',
      'highlighter',
      'canvas',
    ],
  },
  {
    id: 'image',
    group: 'apps',
    order: 10,
    keywords: [
      'image',
      '이미지',
      '사진',
      '그림',
      '图片',
      '照片',
      '画像',
      '写真',
      'photo',
      'png',
      'jpg',
      'jpeg',
      'webp',
      'gif',
      'bmp',
      'crop',
      '자르기',
      'mosaic',
      '모자이크',
      '배경 제거',
      'background',
    ],
  },
  {
    id: 'voice',
    group: 'apps',
    order: 11,
    keywords: [
      'voice',
      'recording',
      'record',
      'microphone',
      'transcribe',
      'transcript',
      'speakers',
      'minutes',
      'voicenote',
      'm4a',
      'mp3',
      '녹음',
      '받아쓰기',
      '회의록',
      '화자',
      '마이크',
      '录音',
      '转文字',
      '会议纪要',
      '録音',
      '文字起こし',
      '議事録',
    ],
  },
  {
    id: 'hwp',
    group: 'apps',
    order: 11,
    keywords: [
      'hwp',
      'hwpx',
      'hangul',
      '한글',
      'workpane',
      '작업창',
      'outline',
      '개요',
      'find',
      '찾기',
      '바꾸기',
      'replace',
      'memo',
      '메모',
      'format copy',
      '모양 복사',
      'hanja',
      '한자',
      '大纲',
      '工作窗格',
      'アウトライン',
    ],
  },
  {
    id: 'ai-panel',
    group: 'ai',
    order: 1,
    keywords: [
      'ai',
      '助手',
      'assistant',
      '面板',
      'panel',
      '生成',
      'generate',
      '回滚',
      'rollback',
      '撤销',
    ],
  },
  {
    id: 'projects',
    group: 'ai',
    // right after the AI panel: the project picker sits below its input
    order: 1.5,
    keywords: [
      '프로젝트',
      'project',
      'projects',
      '项目',
      'プロジェクト',
      '폴더',
      'folder',
      '지침',
      'instructions',
      '기억',
      'memory',
      'ignore',
      '.ieumoffice',
      'AGENTS.md',
      'CLAUDE.md',
    ],
  },
  {
    id: 'subscription',
    group: 'ai',
    order: 2,
    keywords: [
      '订阅',
      'subscription',
      'claude',
      'codex',
      '连接',
      'connect',
      '登录',
      'login',
      'sign in',
      '额度',
      'usage',
      'limit',
    ],
  },
  {
    id: 'skills',
    group: 'ai',
    order: 2.5,
    keywords: [
      '스킬',
      'skill',
      'skills',
      '技能',
      'スキル',
      '/',
      '$',
      '양식',
      'template',
      '模板',
      'github',
      '깃허브',
      'SKILL.md',
    ],
  },
  {
    id: 'mcp-servers',
    group: 'ai',
    // right after skills: a skill can expect a server's tools
    order: 2.7,
    keywords: [
      'mcp',
      'MCP 서버',
      'MCP server',
      'MCP 服务器',
      '연결',
      'connect',
      '도구',
      'tools',
      '工具',
      '열쇠',
      'key',
      '로그인',
      'sign in',
      'npx',
      'uvx',
      'node',
      'python',
    ],
  },
  {
    id: 'agent-mode',
    group: 'ai',
    order: 3,
    keywords: [
      'agent',
      '智能体',
      '项目',
      'project',
      'folder',
      'skills',
      '技能',
      'claude code',
      'codex',
      'sandbox',
      '에이전트',
      '프로젝트',
      '스킬',
    ],
  },
  {
    id: 'ai-models',
    group: 'ai',
    order: 4,
    keywords: [
      '模型',
      'model',
      'provider',
      'key',
      'byok',
      '端点',
      'endpoint',
      '高级',
      'advanced',
      'api key',
    ],
  },
  {
    id: 'fonts',
    group: 'ai',
    order: 5,
    keywords: ['字体', 'font', 'cjk', '中文', '日文', '韩文', 'install', '安装', 'ttf', 'otf'],
  },
  {
    id: 'file-ops',
    group: 'manage',
    order: 1,
    keywords: [
      '重命名',
      'rename',
      '删除',
      'delete',
      '导出',
      'export',
      'pdf',
      '另存为',
      'save as',
      '复制',
      'duplicate',
    ],
  },
  {
    id: 'settings-integrations',
    group: 'manage',
    order: 2,
    keywords: [
      '重排',
      'rerank',
      'liquid',
      '设置',
      'settings',
      '语言',
      'language',
      '主题',
      'theme',
      '深色',
      'dark',
      'mcp',
      '默认应用',
      'default app',
    ],
  },
  {
    id: 'cli',
    group: 'manage',
    order: 3,
    keywords: ['命令行', 'cli', 'ieumoffice', 'convert', 'render', '命令行工具', '终端'],
  },
  {
    id: 'google-drive',
    group: 'manage',
    order: 5,
    keywords: [
      'google drive',
      'drive',
      '云端硬盘',
      '드라이브',
      'ドライブ',
      'google docs',
      'sync',
      '同步',
      'cloud',
    ],
  },
  {
    id: 'mcp',
    group: 'manage',
    order: 4,
    keywords: [
      'mcp',
      'model context protocol',
      '编程助手',
      'coding agent',
      'claude',
      'codex',
      'cursor',
      '智能体',
    ],
  },
]

/** The topics of this run: one that is held only where its editor is offered (decision 0249). */
export const HELP_TOPICS: HelpTopicMeta[] = ALL_HELP_TOPICS.filter(({ id }) => {
  if (id === 'image') return imageEditorOffered()
  if (id === 'voice') return voiceNotesOffered()
  return true
})

/**
 * The topic the manual opens at: the `topic` of its URL when that names a
 * registered topic (a help link next to a setting), otherwise the first one.
 */
export function initialHelpTopic(search: string): string {
  const wanted = new URLSearchParams(search).get('topic')
  return HELP_TOPICS.find((t) => t.id === wanted)?.id ?? HELP_TOPICS[0]!.id
}

/**
 * Topic bodies per language, keyed `<id>.<lang>`; missing pairs fall back to en.
 *
 * Lazy on purpose. Inlined eagerly, 294 markdown files pushed the shell
 * renderer's entry chunk from 1.36 MB to 2.63 MB, and Home parses that on
 * every launch to open a screen most sessions never reach. Each body is its
 * own chunk now, fetched when its topic is opened.
 */
const bodies = import.meta.glob<string>('./topics/*.md', {
  query: '?raw',
  import: 'default',
})

/** topics written for something not released yet; they move to ./topics with its release */
const heldBodies = import.meta.glob<string>('./held/*.md', {
  query: '?raw',
  import: 'default',
})

const bodyOf = (id: string, suffix: string): (() => Promise<string>) | undefined =>
  bodies[`./topics/${id}.${suffix}.md`] ?? heldBodies[`./held/${id}.${suffix}.md`]

/** screenshots referenced from topic bodies as ![alt](img/<name>.png) */
const images = import.meta.glob<string>('./topics/img/*.png', {
  query: '?url',
  import: 'default',
  eager: true,
})

/** screenshots of held topics; they move to ./topics/img with their topic */
const heldImages = import.meta.glob<string>('./held/img/*.png', {
  query: '?url',
  import: 'default',
  eager: true,
})

const imageAt = (name: string): string | undefined =>
  images[`./topics/img/${name}`] ?? heldImages[`./held/img/${name}`]

/**
 * Bundled asset URL for a topic image href, or undefined when absent.
 *
 * A body writes `img/<name>.png` and never names a language: the figures are
 * the running UI, so a body in a language with no figure of its own falls back
 * to the English one rather than to a broken image. Where a figure *was*
 * captured per language (`<name>.<lang>.png`) that one wins, so a reader whose
 * language has real UI in the shot is not shown the English chrome instead.
 */
export function helpImage(href: string, lang?: string): string | undefined {
  const name = href.replace(/^(\.\/)?img\//, '')
  const suffix = '.png'
  if (!name.endsWith(suffix)) return imageAt(name)
  const stem = name.slice(0, -suffix.length)
  const suffixLang = lang ? helpLangSuffix(lang) : null
  const localized = suffixLang && imageAt(`${stem}.${suffixLang}${suffix}`)
  return localized || (imageAt(`${stem}.en${suffix}`) ?? imageAt(name))
}

/**
 * The bundle suffix a UI language maps to.
 *
 * `zh-TW` is a real file suffix, not a `zh` variant: the two scripts are
 * written differently enough that one shared body would leave half of each
 * reading in the wrong orthography. Everything else is its own suffix, and an
 * unknown one falls through to English rather than to a file that is not there.
 */
export function helpLangSuffix(lang: string): string {
  return (LANGS as readonly string[]).includes(lang) ? lang : 'en'
}

/**
 * A topic's body in the reader's language, falling back to English.
 *
 * The one place a body leaves the registry (the reader and the search both
 * come through here), so it is where the product name is put in: the files
 * keep the upstream spelling and name the product of the language they are
 * written in.
 */
export async function helpBody(id: string, lang: string): Promise<string | null> {
  const own = helpLangSuffix(lang)
  const direct = bodyOf(id, own)
  const body = direct ?? bodyOf(id, 'en')
  if (!body) return null
  const markdown = (await body()) as string
  // Localized upstream installation guides must never direct arot-office
  // users to a different product's download.
  const text = id === 'install'
    ? markdown.replaceAll('https://github.com/pblsketch/ieumoffice/releases', PRODUCT_WEBSITE + '/releases')
    : markdown
  return brandText(text, direct ? own : 'en')
}

/** True when the topic has a body in this language rather than the English fallback. */
export function helpHasBody(id: string, lang: string): boolean {
  // the key is in the map without the file having been fetched, so this stays
  // synchronous where a caller only needs to know the pair exists
  return bodyOf(id, helpLangSuffix(lang)) !== undefined
}

/**
 * Topics whose title or body mentions the query (case-insensitive, both langs).
 *
 * Reads every body, so it is a real cost: it runs when the reader types, not on
 * mount, which is why the screen only calls it once the box has something in
 * it. The results are cached per language by the caller.
 */
export async function searchTopics(query: string, lang: string): Promise<Set<string>> {
  const q = query.trim().toLowerCase()
  if (!q) return new Set(HELP_TOPICS.map((t) => t.id))
  const hits = new Set<string>()
  await Promise.all(
    HELP_TOPICS.map(async (t) => {
      const [own, english] = await Promise.all([helpBody(t.id, lang), helpBody(t.id, 'en')])
      // both the reader's title and the English one, so a query typed in either
      // language finds the topic whichever body is on screen
      const hay = [
        topicTitle(t.id, lang),
        topicTitle(t.id, 'en'),
        ...t.keywords,
        own ?? '',
        english ?? '',
      ]
        .join('\n')
        .toLowerCase()
      if (hay.includes(q)) hits.add(t.id)
    }),
  )
  return hits
}
