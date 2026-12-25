import { createI18n, defineStrings, type Lang } from '@genoffice/i18n'

/**
 * Names of the skills shipped with the app (apps/shell/resources/builtin-skills).
 * Must match the "name" entries of builtin-skills.json there.
 */
export const BUILTIN_SKILL_NAMES = [
  'meeting-minutes',
  'internal-comms',
  'humanizer',
  'copy-editing',
  'find-skills',
  'administration-report',
  'administration-report-draft',
  'docx',
  'pptx',
  'xlsx',
  'pdf',
  'hwp-document',
  'hwp-exam-paper',
  'hwp-worksheet',
  'school-documents',
  'hwp-official-prose',
  'hangeul-gosu',
  'mindmap',
  'drawio-design',
  'diagram',
  'whiteboard',
  'html-document',
  'general-report',
  'project-proposal',
  'public-notice',
  'presentation-deck',
  'table-summary',
] as const

export type BuiltinSkillName = (typeof BUILTIN_SKILL_NAMES)[number]

const zh = {
  'builtinSkillDesc.meeting-minutes': '把会议记录整理成列明决定事项和待办事项的会议纪要。',
  'builtinSkillDesc.internal-comms': '撰写公告、内部简报、进展汇报、常见问题解答等组织内部的文字。',
  'builtinSkillDesc.humanizer': '找出文本中带有 AI 痕迹的表达，在不改变内容的前提下改得更自然。',
  'builtinSkillDesc.copy-editing': '把已经写好的英文文本逐遍检查，改得更清楚、更简洁。',
  'builtinSkillDesc.find-skills': '仅在智能体窗口中可用，需要联网，用来查找所需技能并建议安装。',
  'builtinSkillDesc.administration-report':
    '按照韩国行政安全部的指南整理报告：叙述式语句、标准编号、通用字体、简洁的表格。',
  'builtinSkillDesc.administration-report-draft':
    '按行政安全部格式从头撰写行政文书：章节结构、Ⅰ·1·가 编号、叙述式语句、表题与通用字体。',
  'builtinSkillDesc.docx':
    '仅在智能体窗口中可用。运行脚本，在项目文件夹中创建、修改和读取 .docx 文件。Python 及其所用的软件包已随应用附带。部分步骤需要这台电脑上装有 LibreOffice、pandoc 等程序。',
  'builtinSkillDesc.pptx':
    '仅在智能体窗口中可用。运行脚本，在项目文件夹中创建、修改和读取 .pptx 文件。Python 及其所用的软件包已随应用附带。部分步骤需要这台电脑上装有 LibreOffice、Poppler 等程序。',
  'builtinSkillDesc.xlsx':
    '仅在智能体窗口中可用。运行脚本，在项目文件夹中创建和修改 .xlsx 文件，并重新计算公式。Python 及其所用的软件包已随应用附带。部分步骤需要这台电脑上装有 LibreOffice 等程序。',
  'builtinSkillDesc.pdf':
    '仅在智能体窗口中可用。运行脚本，在项目文件夹中读取、合并和拆分 .pdf 文件，并填写表单。Python 及其所用的软件包已随应用附带。部分步骤需要这台电脑上装有 Poppler、qpdf 等程序。',
  'builtinSkillDesc.hwp-document':
    '从头撰写 .hwp、.hwpx 文档：按报告、计划、通知、公文、会议记录选定结构，用公文语体撰写，最后进行检查。',
  'builtinSkillDesc.hwp-exam-paper':
    '按韩国学校提交的原稿格式出试卷：填写已打开的学校试卷模板，或新建 B4 双栏试卷，配有表头、分值和页码。',
  'builtinSkillDesc.hwp-worksheet':
    '用韩文文档制作形成性评价卷、学习单和小测验：每道题对应一个学习目标，错误选项反映常见误解，A4 版面带姓名栏和答题线，最后一页附答案并说明每个错误选项错在哪里。',
  'builtinSkillDesc.school-documents':
    '用韩文文档撰写学校行政文书：呈批件与公文、计划书、家长通知书、结果报告、会议记录等。询问所需事实，未知内容留作 ○○，按规定书写日期、时间、金额和附件，并核对预算表的计算。',
  'builtinSkillDesc.hwp-official-prose':
    '按照韩国行政安全部的《行政业务运营手册》撰写和润色公文、呈批件、通知、内部报告的文句与书写规范。',
  'builtinSkillDesc.hangeul-gosu':
    '制作韩文（.hwpx）文档：报告、计划书、公文、通知、简报、学习单等，排版讲究；也能填写收到的表格，并检查措辞、数字和打印效果。所需程序已随本应用附带，无需另外安装。',
  'builtinSkillDesc.mindmap':
    '根据主题或资料制作思维导图：均衡地设 3 到 7 个主分支，标题简短、说明放在备注里，最后检查结构。',
  'builtinSkillDesc.drawio-design':
    '绘制编辑级原生 .drawio 图表（52 种类型）：采用 4px 网格、正交连线与克制配色（1~2 个重点节点），支持结构检查和多种源格式导入。',
  'builtinSkillDesc.diagram':
    '绘制清晰易读的图表：选对图表类型，流向保持一个方向，文字简短、颜色少用，并检查重叠和孤立的图形。',
  'builtinSkillDesc.whiteboard':
    '在白板上组织便利贴、区域、卡片、连线和表格：先规划版面再一次落盘，保持留白清晰、文字简短，并在最后检查重叠。',
  'builtinSkillDesc.html-document':
    '制作屏幕上好读、打印也整洁的 HTML 文档：先确定读者、篇幅和纸张，再检查分页和内容。',
  'builtinSkillDesc.general-report':
    '按“先问清、再列纲、后撰写、最后检查”的流程撰写结构清晰的通用报告，结论先行并核对数据来源。',
  'builtinSkillDesc.project-proposal':
    '撰写涵盖背景问题、解决方案、范围边界、里程碑、风险与决策请求的完整项目策划与提案。',
  'builtinSkillDesc.public-notice':
    '撰写面向内部或外部读者的通知与公告，在开头突出对象、时间、影响范围、所需操作与联系方式。',
  'builtinSkillDesc.presentation-deck':
    '按周报、提案、讲义或产品介绍四种目标结构规划并制作演示文稿，控制单页信息量并支持演讲者备注。',
  'builtinSkillDesc.table-summary':
    '把零散记录或对比资料整理为带单位表头、统一格式与核心结论摘要的清晰表格。',
}

/**
 * One-line description of each built-in skill, shared by the shell (Settings →
 * Skills) and the editors' AI panel skill list; lists show the skill's name
 * itself. Keys are `builtinSkillDesc.<name>`; `zh` defines the key set.
 */
export const BUILTIN_SKILL_STRINGS = defineStrings({
  zh,
  en: {
    'builtinSkillDesc.meeting-minutes':
      'Turns meeting notes into minutes that show the decisions and action items.',
    'builtinSkillDesc.internal-comms':
      'Writes announcements, newsletters, progress updates, FAQs and other internal messages.',
    'builtinSkillDesc.humanizer':
      'Finds phrasing that sounds AI-written and makes it natural without changing what it says.',
    'builtinSkillDesc.copy-editing':
      'Goes over English text you have already written and makes it clearer and tighter.',
    'builtinSkillDesc.find-skills':
      'Works only in the agent window and needs internet access to find skills and suggest installing them.',
    'builtinSkillDesc.administration-report':
      'Brings a report in line with the Ministry of the Interior and Safety guideline: prose, standard numbering, fonts that open anywhere, simple tables.',
    'builtinSkillDesc.administration-report-draft':
      'Writes an administrative report from scratch in the ministry format: sections, the Ⅰ·1·가 numbering, prose, table titles and compatible fonts.',
    'builtinSkillDesc.docx':
      'Works only in the agent window. Runs scripts to create, edit and read .docx files in the project folder. Python and the packages it uses come with the app. Some steps need LibreOffice or pandoc installed on this PC.',
    'builtinSkillDesc.pptx':
      'Works only in the agent window. Runs scripts to create, edit and read .pptx files in the project folder. Python and the packages it uses come with the app. Some steps need LibreOffice or Poppler installed on this PC.',
    'builtinSkillDesc.xlsx':
      'Works only in the agent window. Runs scripts to create and edit .xlsx files in the project folder and recalculate their formulas. Python and the packages it uses come with the app. Some steps need LibreOffice installed on this PC.',
    'builtinSkillDesc.pdf':
      'Works only in the agent window. Runs scripts to read, merge and split .pdf files in the project folder and fill in forms. Python and the packages it uses come with the app. Some steps need Poppler or qpdf installed on this PC.',
    'builtinSkillDesc.hwp-document':
      'Writes a new .hwp or .hwpx document from scratch: picks the parts for a report, plan, notice, official letter or minutes, writes it in document style, and checks it at the end.',
    'builtinSkillDesc.hwp-exam-paper':
      'Writes a test paper the way Korean schools hand it in: fills the school form that is open, or builds a B4 paper in two columns with a head table, points and page numbers.',
    'builtinSkillDesc.hwp-worksheet':
      'Makes a formative quiz, worksheet or quiz sheet in Hangul: questions tied to learning goals, wrong choices that reveal misunderstandings, an A4 layout with a name line and answer lines, and an answer page that explains each wrong choice.',
    'builtinSkillDesc.school-documents':
      'Writes school office documents in Hangul (drafts and official letters, plans, letters to parents, result reports, minutes): asks for the facts each needs, leaves unknowns as ○○, writes dates, times, sums and attachments by the official rules and checks budget sums.',
    'builtinSkillDesc.hwp-official-prose':
      'Writes and polishes the wording and notation of Korean official documents (official letters, drafts, notices, internal reports) by the Ministry of the Interior and Safety handbook.',
    'builtinSkillDesc.hangeul-gosu':
      'Makes Hangul (.hwpx) documents with a designed layout: reports, plans, official letters, notices, newsletters and worksheets. It also fills in forms you received and checks wording, numbers and print. Everything it needs comes with the app, so there is nothing else to install.',
    'builtinSkillDesc.mindmap':
      'Builds a mind map from a topic or material: three to seven balanced main branches, short titles with the detail in notes, and a structure check at the end.',
    'builtinSkillDesc.drawio-design':
      'Draws editorial, native editable .drawio diagrams across 52 types using a 4px grid, orthogonal routing, restrained accent colour (1–2 focal nodes), structural checks, and source-format extraction.',
    'builtinSkillDesc.diagram':
      'Draws a clear diagram: picks the type that fits, keeps one direction, short labels and few colours, and checks for overlaps and loose shapes.',
    'builtinSkillDesc.whiteboard':
      'Organizes sticky notes, zones, cards, connectors and tables on a whiteboard: plans a clear layout, keeps labels short and whitespace clean, and checks for overlaps.',
    'builtinSkillDesc.html-document':
      'Makes an HTML document that reads well on screen and prints cleanly: settles the reader, length and paper first, then checks the pages and the content.',
    'builtinSkillDesc.general-report':
      'Writes a clear workplace report in four steps (ask, outline, draft, verify) with conclusion first and grounded facts.',
    'builtinSkillDesc.project-proposal':
      'Drafts a structured project proposal covering problem, approach, scope, timeline, risks, and the decision ask.',
    'builtinSkillDesc.public-notice':
      'Writes a clear notice or announcement highlighting who is affected, when it happens, required actions, and contacts upfront.',
    'builtinSkillDesc.presentation-deck':
      'Plans and builds a presentation deck for weekly reports, proposals, lectures, or product overviews with clean hierarchy and speaker notes.',
    'builtinSkillDesc.table-summary':
      'Turns raw notes or multi-source records into a scannable comparison or summary table with units and a concise takeaway.',
  },
  ja: {
    'builtinSkillDesc.meeting-minutes':
      '会議のメモを、決定事項とやることが分かる議事録にまとめます。',
    'builtinSkillDesc.internal-comms':
      'お知らせ、社内報、進捗報告、よくある質問など、組織内の文章を書きます。',
    'builtinSkillDesc.humanizer':
      '文章から AI が書いたように見える表現を探し、内容を変えずに自然に直します。',
    'builtinSkillDesc.copy-editing': '書き上げた英語の文章を何度か見直し、より明確で簡潔にします。',
    'builtinSkillDesc.find-skills':
      'エージェントのウィンドウでのみ使え、インターネットにつないで必要なスキルを探し、インストールを提案します。',
    'builtinSkillDesc.administration-report':
      '行政安全部のガイドラインに合わせて報告書を整えます。叙述式の文章、標準の番号、どの環境でも開けるフォント、単純な表。',
    'builtinSkillDesc.administration-report-draft':
      '行政文書を最初から行政安全部の形式で書きます。節構成、Ⅰ・1・가の番号、叙述式の文章、表の題名と通用するフォント。',
    'builtinSkillDesc.docx':
      'エージェントのウィンドウでのみ使えます。スクリプトを実行して、プロジェクトのフォルダーの .docx ファイルを作成・編集・読み取りします。Python と使うパッケージはアプリに含まれています。一部の手順では、この PC に LibreOffice、pandoc などのプログラムが入っている必要があります。',
    'builtinSkillDesc.pptx':
      'エージェントのウィンドウでのみ使えます。スクリプトを実行して、プロジェクトのフォルダーの .pptx ファイルを作成・編集・読み取りします。Python と使うパッケージはアプリに含まれています。一部の手順では、この PC に LibreOffice、Poppler などのプログラムが入っている必要があります。',
    'builtinSkillDesc.xlsx':
      'エージェントのウィンドウでのみ使えます。スクリプトを実行して、プロジェクトのフォルダーの .xlsx ファイルを作成・編集し、数式を再計算します。Python と使うパッケージはアプリに含まれています。一部の手順では、この PC に LibreOffice などのプログラムが入っている必要があります。',
    'builtinSkillDesc.pdf':
      'エージェントのウィンドウでのみ使えます。スクリプトを実行して、プロジェクトのフォルダーの .pdf ファイルを読み取り、結合・分割し、フォームに入力します。Python と使うパッケージはアプリに含まれています。一部の手順では、この PC に Poppler、qpdf などのプログラムが入っている必要があります。',
    'builtinSkillDesc.hwp-document':
      '.hwp・.hwpx の文書を最初から書きます。報告書・計画書・案内文・公文書・議事録に合った構成を選び、文書の文体で書き、最後に点検します。',
    'builtinSkillDesc.hwp-exam-paper':
      '韓国の学校が提出する原稿の形で試験用紙を作ります。開いている学校の様式に書き込むか、見出しの表・配点・ページ番号のある B4 二段組の用紙を新しく作ります。',
    'builtinSkillDesc.hwp-worksheet':
      '形成的評価シート・学習プリント・小テストをハングル文書で作ります。学習目標ごとに問題を置き、誤概念が分かる誤答選択肢を書き、氏名欄と解答線のある A4 紙面と、誤答の理由まで書いた解答ページを作ります。',
    'builtinSkillDesc.school-documents':
      '学校で作る起案文・公文書、計画書、家庭通信、結果報告書、会議録などをハングル文書で書きます。必要な事実を尋ね、分からない値は ○○ で空け、日付・時刻・金額・添付を規定どおりに書き、予算表の計算を確かめます。',
    'builtinSkillDesc.hwp-official-prose':
      '韓国行政安全部の「行政業務運営便覧」に沿って、公文・起案文・案内文・内部報告の文章と表記を書き、整えます。',
    'builtinSkillDesc.hangeul-gosu':
      '報告書・計画書・公文・お知らせ・学級通信・学習プリントなどのハングル文書（.hwpx）を、整ったレイアウトで作ります。受け取った様式への記入や、文章・数値・印刷の点検もします。必要なものはアプリに含まれているため、追加のインストールはいりません。',
    'builtinSkillDesc.mindmap':
      'テーマや資料からマインドマップを作ります。主な枝を 3〜7 本でバランスよく取り、タイトルは短く、説明はノートに置き、最後に構成を点検します。',
    'builtinSkillDesc.drawio-design':
      '編集デザインのネイティブ .drawio 図（52 種類）を作成します。4px グリッド、直交コネクタ、抑えたアクセント色（強調は 1〜2 か所）で整え、構成チェックと他形式からの読み込みにも対応します。',
    'builtinSkillDesc.diagram':
      '読みやすい図を描きます。合った種類を選び、流れは一方向に、文字は短く、色は少なくし、重なりや孤立した図形を点検します。',
    'builtinSkillDesc.whiteboard':
      'ホワイトボード上に付箋・エリア・カード・接続線・表を整理します。見やすい配置を先に組み立て、文字は短く余白を保ち、最後に重なりを点検します。',
    'builtinSkillDesc.html-document':
      '画面で読みやすく、印刷してもきれいな HTML 文書を作ります。読み手・分量・用紙を先に決め、ページ割りと内容を点検します。',
    'builtinSkillDesc.general-report':
      '確認・構成・執筆・点検の4段階で、結論を先に置き根拠を整えた実務報告書を作成します。',
    'builtinSkillDesc.project-proposal':
      '課題・解決策・範囲・スケジュール・リスク・承認依頼を整理した提案書・企画書を作成します。',
    'builtinSkillDesc.public-notice':
      '対象・日時・影響範囲・必要な対応・問い合わせ先を冒頭にまとめた分かりやすい案内文を作成します。',
    'builtinSkillDesc.presentation-deck':
      '週次報告・提案書・講義資料・製品紹介の4構成に合わせて、見やすいスライド資料を作成します。',
    'builtinSkillDesc.table-summary':
      '散らばったメモや比較情報を、単位と要約を備えた見やすい比較表・集計表に整理します。',
  },
  ko: {
    'builtinSkillDesc.meeting-minutes':
      '회의 메모를 결정 사항과 할 일이 보이는 회의록으로 정리합니다.',
    'builtinSkillDesc.internal-comms':
      '공지, 소식지, 진행 보고, 자주 묻는 질문 같은 조직 안의 글을 씁니다.',
    'builtinSkillDesc.humanizer':
      '글에서 AI가 쓴 티가 나는 표현을 찾아 내용은 그대로 두고 자연스럽게 고칩니다.',
    'builtinSkillDesc.copy-editing':
      '이미 쓴 영어 글을 여러 번 훑으며 더 분명하고 간결하게 다듬습니다.',
    'builtinSkillDesc.find-skills':
      '에이전트 창에서만 쓸 수 있으며, 인터넷에 연결해 필요한 스킬을 찾고 설치를 제안합니다.',
    'builtinSkillDesc.administration-report':
      '행안부 가이드라인에 맞게 보고서를 다듬습니다. 서술식 문장, 표준 번호, 호환 글꼴, 단순한 표.',
    'builtinSkillDesc.administration-report-draft':
      '행안부 형식으로 행정문서를 처음부터 씁니다. 절 구성, Ⅰ·1·가 번호, 서술식 문장, 표 제목과 호환 글꼴.',
    'builtinSkillDesc.docx':
      '에이전트 창에서만 쓸 수 있습니다. 스크립트를 실행해 프로젝트 폴더의 .docx 파일을 만들고 고치고 읽습니다. Python과 필요한 패키지는 앱에 들어 있습니다. 일부 단계는 이 PC에 LibreOffice, pandoc 같은 프로그램이 설치되어 있어야 합니다.',
    'builtinSkillDesc.pptx':
      '에이전트 창에서만 쓸 수 있습니다. 스크립트를 실행해 프로젝트 폴더의 .pptx 파일을 만들고 고치고 읽습니다. Python과 필요한 패키지는 앱에 들어 있습니다. 일부 단계는 이 PC에 LibreOffice, Poppler 같은 프로그램이 설치되어 있어야 합니다.',
    'builtinSkillDesc.xlsx':
      '에이전트 창에서만 쓸 수 있습니다. 스크립트를 실행해 프로젝트 폴더의 .xlsx 파일을 만들고 고치고 수식을 다시 계산합니다. Python과 필요한 패키지는 앱에 들어 있습니다. 일부 단계는 이 PC에 LibreOffice 같은 프로그램이 설치되어 있어야 합니다.',
    'builtinSkillDesc.pdf':
      '에이전트 창에서만 쓸 수 있습니다. 스크립트를 실행해 프로젝트 폴더의 .pdf 파일을 읽고 합치고 나누고 양식을 채웁니다. Python과 필요한 패키지는 앱에 들어 있습니다. 일부 단계는 이 PC에 Poppler, qpdf 같은 프로그램이 설치되어 있어야 합니다.',
    'builtinSkillDesc.hwp-document':
      '한글 문서(.hwp, .hwpx)를 처음부터 씁니다. 보고서·계획서·안내문·공문·회의록에 맞는 짜임을 고르고, 문서 문체로 쓴 뒤 마지막에 점검합니다.',
    'builtinSkillDesc.hwp-exam-paper':
      '학교 원안지 꼴로 시험지를 씁니다. 열린 학교 시험지 양식에 채우거나, 머리 표·배점·쪽 번호를 갖춘 B4 2단 시험지를 새로 만듭니다.',
    'builtinSkillDesc.hwp-worksheet':
      '형성평가지·학습지·퀴즈를 한글 문서로 만듭니다. 학습 목표마다 문항을 두고 오개념을 드러내는 오답 선지를 쓰며, 이름 칸과 답 줄을 갖춘 A4 지면과 오답 이유까지 적은 정답 쪽을 만듭니다.',
    'builtinSkillDesc.school-documents':
      '학교에서 쓰는 기안문·공문, 계획서, 가정통신문, 결과 보고서, 회의록 등을 한글 문서로 씁니다. 필요한 사실을 묻고, 모르는 값은 ○○로 비우며, 날짜·시각·금액·붙임을 규정대로 적고 예산표 셈을 점검합니다.',
    'builtinSkillDesc.hwp-official-prose':
      '행정안전부 「행정업무운영 편람」에 맞추어 공문·기안문·안내문·내부 보고서의 문장과 표기를 쓰고 다듬습니다.',
    'builtinSkillDesc.hangeul-gosu':
      '보고서·계획서·공문·안내문·소식지·활동지 같은 한글 문서(.hwpx)를 짜임새 있는 디자인으로 만듭니다. 받은 양식에 내용을 채우고, 문장·수치·인쇄까지 점검합니다. 필요한 프로그램이 앱에 들어 있어 따로 설치할 것이 없습니다.',
    'builtinSkillDesc.mindmap':
      '주제나 자료로 마인드맵을 만듭니다. 큰 가지 3~7개를 고르게 잡고, 제목은 짧게 쓰고 설명은 메모에 두며, 마지막에 짜임을 점검합니다.',
    'builtinSkillDesc.drawio-design':
      '편집 디자인 감각의 네이티브 .drawio 다이어그램(52종)을 그립니다. 4px 격자, 직교 연결선, 절제된 강조색(핵심 1~2곳)을 쓰고, 구조 점검과 다른 형식 불러오기를 지원합니다.',
    'builtinSkillDesc.diagram':
      '읽기 쉬운 다이어그램을 그립니다. 알맞은 종류를 고르고, 흐름은 한 방향으로, 글은 짧게, 색은 적게 쓰며, 겹침과 떨어진 도형을 점검합니다.',
    'builtinSkillDesc.whiteboard':
      '화이트보드에 포스트잇·구역·카드·연결선·표를 정리합니다. 보기 좋은 배치를 먼저 짜고 글은 짧고 여백은 넉넉히 두며, 마지막에 겹침을 점검합니다.',
    'builtinSkillDesc.html-document':
      '화면에서 읽기 좋고 인쇄해도 깔끔한 HTML 문서를 만듭니다. 읽는 사람·분량·용지를 먼저 정하고, 쪽 나눔과 내용을 점검합니다.',
    'builtinSkillDesc.general-report':
      '묻고·짜고·쓰고·점검하는 4단계로 결론을 앞에 두고 근거를 맞춘 범용 실무 보고서를 작성합니다.',
    'builtinSkillDesc.project-proposal':
      '배경·문제, 해결 방안, 범위, 일정, 리스크, 의사결정 요청을 갖춘 제안서와 기획서를 작성합니다.',
    'builtinSkillDesc.public-notice':
      '대상·일시·변경 내용·필요 조치·문의처를 첫머리에 정리한 명확한 안내문과 공지문을 작성합니다.',
    'builtinSkillDesc.presentation-deck':
      '주간 보고·제안서·강의안·제품 소개 4가지 목적별 구조로 간결하고 균형 잡힌 발표 자료를 만듭니다.',
    'builtinSkillDesc.table-summary':
      '흩어진 메모나 비교 자료를 단위·정렬·핵심 요약 3줄이 갖춰진 깔끔한 비교·요약 표로 정리합니다.',
  },
  fr: {
    'builtinSkillDesc.meeting-minutes':
      'Transforme les notes de réunion en compte rendu qui fait ressortir les décisions et les actions.',
    'builtinSkillDesc.internal-comms':
      'Rédige annonces, lettres d’information, points d’avancement, FAQ et autres messages internes.',
    'builtinSkillDesc.humanizer':
      'Repère les tournures qui sonnent écrites par une IA et les rend naturelles sans changer le sens.',
    'builtinSkillDesc.copy-editing':
      'Relit en plusieurs passes un texte anglais déjà écrit pour le rendre plus clair et plus concis.',
    'builtinSkillDesc.find-skills':
      'Fonctionne uniquement dans la fenêtre Agent et demande une connexion Internet pour trouver des compétences et proposer de les installer.',
    'builtinSkillDesc.administration-report':
      "Aligne un rapport sur la directive du ministère coréen de l'Intérieur : phrases rédigées, numérotation normalisée, polices disponibles partout, tableaux simples.",
    'builtinSkillDesc.administration-report-draft':
      'Rédige un rapport administratif de zéro au format du ministère : sections, numérotation Ⅰ·1·가, phrases rédigées, titres de tableaux et polices disponibles partout.',
    'builtinSkillDesc.docx':
      'Fonctionne uniquement dans la fenêtre Agent. Exécute des scripts pour créer, modifier et lire des fichiers .docx dans le dossier du projet. Python et les paquets nécessaires sont fournis avec l’application. Certaines étapes demandent un programme comme LibreOffice ou pandoc installé sur ce PC.',
    'builtinSkillDesc.pptx':
      'Fonctionne uniquement dans la fenêtre Agent. Exécute des scripts pour créer, modifier et lire des fichiers .pptx dans le dossier du projet. Python et les paquets nécessaires sont fournis avec l’application. Certaines étapes demandent un programme comme LibreOffice ou Poppler installé sur ce PC.',
    'builtinSkillDesc.xlsx':
      'Fonctionne uniquement dans la fenêtre Agent. Exécute des scripts pour créer et modifier des fichiers .xlsx dans le dossier du projet et recalculer leurs formules. Python et les paquets nécessaires sont fournis avec l’application. Certaines étapes demandent un programme comme LibreOffice installé sur ce PC.',
    'builtinSkillDesc.pdf':
      'Fonctionne uniquement dans la fenêtre Agent. Exécute des scripts pour lire, fusionner et diviser des fichiers .pdf dans le dossier du projet et remplir des formulaires. Python et les paquets nécessaires sont fournis avec l’application. Certaines étapes demandent un programme comme Poppler ou qpdf installé sur ce PC.',
    'builtinSkillDesc.hwp-document':
      'Rédige un nouveau document .hwp ou .hwpx à partir de zéro : choisit la structure d’un rapport, d’un plan, d’un avis, d’une lettre officielle ou d’un compte rendu, écrit dans le style du document et vérifie le résultat.',
    'builtinSkillDesc.hwp-exam-paper':
      'Rédige un sujet d’examen dans la forme que les écoles coréennes remettent : remplit le modèle de l’école ouvert, ou crée une copie B4 sur deux colonnes avec un tableau d’en-tête, les points et les numéros de page.',
    'builtinSkillDesc.hwp-worksheet':
      'Crée en document Hangul une évaluation formative, une fiche d’exercices ou un quiz : des questions liées aux objectifs d’apprentissage, des distracteurs qui révèlent les erreurs de compréhension, une mise en page A4 avec ligne de nom et lignes de réponse, et une page de corrigé qui explique chaque mauvais choix.',
    'builtinSkillDesc.school-documents':
      'Rédige en document Hangul les documents administratifs d’une école (projets de décision et lettres officielles, plans, lettres aux parents, comptes rendus, procès-verbaux) : demande les faits nécessaires, laisse les inconnues en ○○, écrit dates, heures, montants et pièces jointes selon les règles officielles et vérifie les calculs du budget.',
    'builtinSkillDesc.hwp-official-prose':
      "Rédige et corrige le style et les conventions d'écriture des documents administratifs coréens (courriers officiels, projets, avis, rapports internes) selon le manuel du ministère coréen de l'Intérieur et de la Sécurité.",
    'builtinSkillDesc.hangeul-gosu':
      "Crée des documents Hangul (.hwpx) soigneusement mis en page : rapports, plans, courriers officiels, avis, bulletins et fiches d'activité. Remplit aussi les formulaires reçus et vérifie le texte, les chiffres et l'impression. Tout ce qu'il faut est fourni avec l'application : rien d'autre à installer.",
    'builtinSkillDesc.mindmap':
      'Construit une carte mentale à partir d’un sujet ou de documents : trois à sept branches principales équilibrées, des titres courts avec le détail dans les notes, et une vérification de la structure à la fin.',
    'builtinSkillDesc.drawio-design':
      'Crée des diagrammes .drawio natifs et soignés (52 types) sur une grille de 4 px, avec des connecteurs orthogonaux, une couleur d’accent sobre (1 à 2 nœuds), une vérification structurelle et l’import de sources.',
    'builtinSkillDesc.diagram':
      'Dessine un diagramme clair : choisit le type adapté, garde un seul sens de lecture, des libellés courts et peu de couleurs, puis vérifie les chevauchements et les formes isolées.',
    'builtinSkillDesc.whiteboard':
      'Organise post-its, zones, cartes, connecteurs et tableaux sur un tableau blanc : planifie une mise en page claire, garde des libellés courts et vérifie les chevauchements.',
    'builtinSkillDesc.html-document':
      'Crée un document HTML agréable à lire à l’écran et propre à l’impression : fixe d’abord le lecteur, la longueur et le papier, puis vérifie les pages et le contenu.',
    'builtinSkillDesc.general-report':
      'Rédige un rapport structuré en quatre étapes (questions, plan, rédaction, contrôle) avec la conclusion en tête.',
    'builtinSkillDesc.project-proposal':
      'Rédige une proposition de projet présentant problème, solution, périmètre, calendrier, risques et décision attendue.',
    'builtinSkillDesc.public-notice':
      'Rédige un avis ou une annonce claire mettant en avant le public, la date, les actions requises et le contact.',
    'builtinSkillDesc.presentation-deck':
      'Conçoit une présentation selon quatre structures (rapport hebdomadaire, proposition, cours, produit) avec une hiérarchie soignée.',
    'builtinSkillDesc.table-summary':
      'Transforme des notes éparses en tableau de synthèse ou de comparaison avec unités, totaux et résumé initial.',
  },
  de: {
    'builtinSkillDesc.meeting-minutes':
      'Macht aus Besprechungsnotizen ein Protokoll, das Beschlüsse und Aufgaben zeigt.',
    'builtinSkillDesc.internal-comms':
      'Schreibt Mitteilungen, Newsletter, Statusberichte, FAQs und andere interne Texte.',
    'builtinSkillDesc.humanizer':
      'Findet Formulierungen, die nach KI klingen, und macht sie natürlich, ohne den Inhalt zu ändern.',
    'builtinSkillDesc.copy-editing':
      'Geht einen fertigen englischen Text in mehreren Durchgängen durch und macht ihn klarer und knapper.',
    'builtinSkillDesc.find-skills':
      'Funktioniert nur im Agent-Fenster und braucht Internet, um Skills zu finden und ihre Installation vorzuschlagen.',
    'builtinSkillDesc.administration-report':
      'Bringt einen Bericht auf die Linie der Richtlinie des koreanischen Innenministeriums: Fließtext, einheitliche Nummerierung, überall verfügbare Schriften, einfache Tabellen.',
    'builtinSkillDesc.administration-report-draft':
      'Schreibt einen Verwaltungsbericht von Grund auf im Format des Ministeriums: Abschnitte, Nummerierung Ⅰ·1·가, Fließtext, Tabellenüberschriften und verfügbare Schriften.',
    'builtinSkillDesc.docx':
      'Funktioniert nur im Agent-Fenster. Führt Skripte aus, um .docx-Dateien im Projektordner zu erstellen, zu bearbeiten und zu lesen. Python und die nötigen Pakete sind in der App enthalten. Für manche Schritte werden Programme wie LibreOffice oder pandoc auf diesem PC benötigt.',
    'builtinSkillDesc.pptx':
      'Funktioniert nur im Agent-Fenster. Führt Skripte aus, um .pptx-Dateien im Projektordner zu erstellen, zu bearbeiten und zu lesen. Python und die nötigen Pakete sind in der App enthalten. Für manche Schritte werden Programme wie LibreOffice oder Poppler auf diesem PC benötigt.',
    'builtinSkillDesc.xlsx':
      'Funktioniert nur im Agent-Fenster. Führt Skripte aus, um .xlsx-Dateien im Projektordner zu erstellen und zu bearbeiten und ihre Formeln neu zu berechnen. Python und die nötigen Pakete sind in der App enthalten. Für manche Schritte werden Programme wie LibreOffice auf diesem PC benötigt.',
    'builtinSkillDesc.pdf':
      'Funktioniert nur im Agent-Fenster. Führt Skripte aus, um .pdf-Dateien im Projektordner zu lesen, zusammenzuführen und zu teilen und Formulare auszufüllen. Python und die nötigen Pakete sind in der App enthalten. Für manche Schritte werden Programme wie Poppler oder qpdf auf diesem PC benötigt.',
    'builtinSkillDesc.hwp-document':
      'Schreibt ein neues .hwp- oder .hwpx-Dokument von Grund auf: wählt den Aufbau für Bericht, Plan, Mitteilung, amtliches Schreiben oder Protokoll, schreibt im Dokumentstil und prüft das Ergebnis.',
    'builtinSkillDesc.hwp-exam-paper':
      'Schreibt eine Prüfungsarbeit in der Form, die koreanische Schulen einreichen: füllt die geöffnete Schulvorlage aus oder legt ein B4-Blatt in zwei Spalten mit Kopftabelle, Punkten und Seitenzahlen an.',
    'builtinSkillDesc.hwp-worksheet':
      'Erstellt eine formative Lernkontrolle, ein Arbeitsblatt oder ein Quiz als Hangul-Dokument: Aufgaben zu den Lernzielen, falsche Antworten, die Fehlvorstellungen zeigen, ein A4-Layout mit Namenszeile und Antwortlinien und eine Lösungsseite, die jede falsche Antwort erklärt.',
    'builtinSkillDesc.school-documents':
      'Schreibt Schulverwaltungsdokumente als Hangul-Dokument (Entwürfe und amtliche Schreiben, Pläne, Elternbriefe, Ergebnisberichte, Protokolle): fragt nach den nötigen Fakten, lässt Unbekanntes als ○○ stehen, schreibt Datum, Uhrzeit, Beträge und Anlagen nach den amtlichen Regeln und prüft die Rechnungen im Haushaltsplan.',
    'builtinSkillDesc.hwp-official-prose':
      'Schreibt und überarbeitet Sprache und Schreibweise koreanischer Amtsdokumente (amtliche Schreiben, Entwürfe, Mitteilungen, interne Berichte) nach dem Handbuch des koreanischen Innenministeriums.',
    'builtinSkillDesc.hangeul-gosu':
      'Erstellt Hangul-Dokumente (.hwpx) mit durchdachtem Layout: Berichte, Pläne, amtliche Schreiben, Mitteilungen, Rundbriefe und Arbeitsblätter. Füllt auch erhaltene Formulare aus und prüft Formulierungen, Zahlen und Druckbild. Alles Nötige ist in der App enthalten, es muss nichts zusätzlich installiert werden.',
    'builtinSkillDesc.mindmap':
      'Baut eine Mindmap aus einem Thema oder Material: drei bis sieben ausgewogene Hauptzweige, kurze Titel mit den Details in Notizen und am Ende eine Prüfung der Struktur.',
    'builtinSkillDesc.drawio-design':
      'Erstellt redaktionelle, nativ bearbeitbare .drawio-Diagramme in 52 Typen mit 4-px-Raster, orthogonalen Verbindungen, sparsamer Akzentfarbe (1–2 Schwerpunkte), Strukturprüfung und Quellimport.',
    'builtinSkillDesc.diagram':
      'Zeichnet ein klares Diagramm: wählt den passenden Typ, hält eine Leserichtung, kurze Beschriftungen und wenige Farben ein und prüft auf Überlappungen und lose Formen.',
    'builtinSkillDesc.whiteboard':
      'Ordnet Haftnotizen, Bereiche, Karten, Verbinder und Tabellen auf einem Whiteboard: plant ein klares Layout, hält Texte kurz und prüft am Ende auf Überlappungen.',
    'builtinSkillDesc.html-document':
      'Erstellt ein HTML-Dokument, das sich am Bildschirm gut liest und sauber druckt: legt zuerst Leser, Länge und Papier fest und prüft dann Seiten und Inhalt.',
    'builtinSkillDesc.general-report':
      'Schreibt einen klaren Bericht in vier Schritten (klären, gliedern, schreiben, prüfen) mit Fazit am Anfang.',
    'builtinSkillDesc.project-proposal':
      'Erstellt einen Projektvorschlag mit Problemstellung, Lösung, Umfang, Zeitplan, Risiken und Entscheidungsbitte.',
    'builtinSkillDesc.public-notice':
      'Verfasst eine klare Bekanntmachung mit Zielgruppe, Zeitraum, Auswirkungen, Handlungsbedarf und Kontakt ganz oben.',
    'builtinSkillDesc.presentation-deck':
      'Plant und erstellt Präsentationen für Wochenbericht, Vorschlag, Vortrag oder Produktübersicht mit klarer Gliederung.',
    'builtinSkillDesc.table-summary':
      'Ordnet lose Notizen in eine übersichtliche Vergleichs- oder Übersichtstabelle mit Einheiten und Kurzfazit.',
  },
  es: {
    'builtinSkillDesc.meeting-minutes':
      'Convierte las notas de una reunión en un acta que muestra las decisiones y las tareas.',
    'builtinSkillDesc.internal-comms':
      'Redacta avisos, boletines, informes de avance, preguntas frecuentes y otros textos internos.',
    'builtinSkillDesc.humanizer':
      'Busca las expresiones que suenan escritas por una IA y las vuelve naturales sin cambiar lo que dicen.',
    'builtinSkillDesc.copy-editing':
      'Repasa varias veces un texto en inglés ya escrito para hacerlo más claro y conciso.',
    'builtinSkillDesc.find-skills':
      'Solo funciona en la ventana del agente y necesita internet para buscar habilidades y proponer su instalación.',
    'builtinSkillDesc.administration-report':
      'Ajusta un informe a la guía del Ministerio del Interior y Seguridad de Corea: frases redactadas, numeración estándar, fuentes disponibles en cualquier equipo, tablas sencillas.',
    'builtinSkillDesc.administration-report-draft':
      'Escribe un informe administrativo desde cero con el formato del ministerio: secciones, numeración Ⅰ·1·가, frases redactadas, títulos de tablas y fuentes disponibles.',
    'builtinSkillDesc.docx':
      'Solo funciona en la ventana del agente. Ejecuta scripts para crear, editar y leer archivos .docx en la carpeta del proyecto. Python y los paquetes que usa vienen con la aplicación. Algunos pasos necesitan que este PC tenga instalado un programa como LibreOffice o pandoc.',
    'builtinSkillDesc.pptx':
      'Solo funciona en la ventana del agente. Ejecuta scripts para crear, editar y leer archivos .pptx en la carpeta del proyecto. Python y los paquetes que usa vienen con la aplicación. Algunos pasos necesitan que este PC tenga instalado un programa como LibreOffice o Poppler.',
    'builtinSkillDesc.xlsx':
      'Solo funciona en la ventana del agente. Ejecuta scripts para crear y editar archivos .xlsx en la carpeta del proyecto y recalcular sus fórmulas. Python y los paquetes que usa vienen con la aplicación. Algunos pasos necesitan que este PC tenga instalado un programa como LibreOffice.',
    'builtinSkillDesc.pdf':
      'Solo funciona en la ventana del agente. Ejecuta scripts para leer, combinar y dividir archivos .pdf en la carpeta del proyecto y rellenar formularios. Python y los paquetes que usa vienen con la aplicación. Algunos pasos necesitan que este PC tenga instalado un programa como Poppler o qpdf.',
    'builtinSkillDesc.hwp-document':
      'Redacta un documento .hwp o .hwpx nuevo desde cero: elige la estructura de un informe, plan, aviso, oficio o acta, escribe en el estilo del documento y revisa el resultado.',
    'builtinSkillDesc.hwp-exam-paper':
      'Redacta un examen con la forma que entregan las escuelas coreanas: rellena la plantilla escolar abierta o crea una hoja B4 a dos columnas con tabla de encabezado, puntos y números de página.',
    'builtinSkillDesc.hwp-worksheet':
      'Crea en documento Hangul una evaluación formativa, una ficha de trabajo o un cuestionario: preguntas ligadas a los objetivos de aprendizaje, opciones incorrectas que revelan errores de comprensión, un diseño A4 con línea para el nombre y líneas de respuesta, y una página de soluciones que explica cada opción incorrecta.',
    'builtinSkillDesc.school-documents':
      'Redacta en documento Hangul los documentos administrativos de una escuela (borradores y cartas oficiales, planes, circulares a las familias, informes de resultados, actas): pide los datos necesarios, deja lo desconocido como ○○, escribe fechas, horas, importes y anexos según las normas oficiales y comprueba las cuentas del presupuesto.',
    'builtinSkillDesc.hwp-official-prose':
      'Redacta y pule el estilo y la notación de los documentos oficiales coreanos (oficios, borradores, avisos, informes internos) según el manual del Ministerio del Interior y Seguridad de Corea.',
    'builtinSkillDesc.hangeul-gosu':
      'Crea documentos Hangul (.hwpx) con un diseño cuidado: informes, planes, oficios, avisos, boletines y fichas de actividades. También rellena los formularios recibidos y revisa la redacción, las cifras y la impresión. Todo lo necesario viene con la aplicación, así que no hay que instalar nada más.',
    'builtinSkillDesc.mindmap':
      'Construye un mapa mental a partir de un tema o de materiales: de tres a siete ramas principales equilibradas, títulos cortos con el detalle en las notas y una revisión de la estructura al final.',
    'builtinSkillDesc.drawio-design':
      'Crea diagramas .drawio nativos y editables de estilo editorial en 52 tipos, con cuadrícula de 4 px, conectores ortogonales, acento sobrio (1–2 nodos focales), comprobación estructural e importación de fuentes.',
    'builtinSkillDesc.diagram':
      'Dibuja un diagrama claro: elige el tipo adecuado, mantiene una sola dirección, etiquetas cortas y pocos colores, y revisa solapamientos y formas sueltas.',
    'builtinSkillDesc.whiteboard':
      'Organiza notas adhesivas, zonas, tarjetas, conectores y tablas en una pizarra: diseña una disposición clara, usa textos breves y revisa posibles solapamientos.',
    'builtinSkillDesc.html-document':
      'Crea un documento HTML que se lee bien en pantalla y se imprime limpio: define primero el lector, la extensión y el papel, y luego revisa las páginas y el contenido.',
    'builtinSkillDesc.general-report':
      'Redacta un informe claro en cuatro pasos (aclarar, esquematizar, redactar, revisar) con la conclusión al principio.',
    'builtinSkillDesc.project-proposal':
      'Elabora una propuesta de proyecto con problema, solución, alcance, cronograma, riesgos y solicitud de decisión.',
    'builtinSkillDesc.public-notice':
      'Redacta un aviso o comunicado claro destacando al inicio afectados, fechas, acciones requeridas y contacto.',
    'builtinSkillDesc.presentation-deck':
      'Planifica y crea presentaciones para informe semanal, propuesta, clase o producto con jerarquía limpia.',
    'builtinSkillDesc.table-summary':
      'Convierte notas dispersas en una tabla comparativa o resumen con unidades claras y conclusión inicial.',
  },
  th: {
    'builtinSkillDesc.meeting-minutes':
      'เรียบเรียงโน้ตการประชุมเป็นบันทึกการประชุมที่เห็นข้อตัดสินใจและงานที่ต้องทำ',
    'builtinSkillDesc.internal-comms':
      'เขียนประกาศ จดหมายข่าว รายงานความคืบหน้า คำถามที่พบบ่อย และข้อความภายในองค์กรอื่น ๆ',
    'builtinSkillDesc.humanizer':
      'หาสำนวนที่ฟังเหมือน AI เขียน แล้วปรับให้เป็นธรรมชาติโดยไม่เปลี่ยนเนื้อหา',
    'builtinSkillDesc.copy-editing':
      'อ่านทวนข้อความภาษาอังกฤษที่เขียนไว้แล้วหลายรอบ ให้ชัดเจนและกระชับขึ้น',
    'builtinSkillDesc.find-skills':
      'ใช้ได้เฉพาะในหน้าต่างเอเจนต์และต้องต่ออินเทอร์เน็ต เพื่อค้นหาสกิลและเสนอให้ติดตั้ง',
    'builtinSkillDesc.administration-report':
      'ปรับรายงานให้ตรงแนวทางของกระทรวงมหาดไทยและความมั่นคงเกาหลี: ประโยคบรรยาย ลำดับเลขมาตรฐาน ฟอนต์ที่เปิดได้ทุกเครื่อง และตารางเรียบง่าย',
    'builtinSkillDesc.administration-report-draft':
      'เขียนรายงานราชการตั้งแต่ต้นตามรูปแบบกระทรวง: โครง sections ลำดับเลข Ⅰ·1·가 ประโยคบรรยาย หัวตาราง และฟอนต์ที่ใช้ได้ทั่วไป',
    'builtinSkillDesc.docx':
      'ใช้ได้เฉพาะในหน้าต่างเอเจนต์ เรียกใช้สคริปต์เพื่อสร้าง แก้ไข และอ่านไฟล์ .docx ในโฟลเดอร์โปรเจกต์ Python และแพ็กเกจที่ใช้มาพร้อมกับแอปแล้ว บางขั้นตอนต้องติดตั้งโปรแกรมอย่าง LibreOffice หรือ pandoc ไว้ในพีซีเครื่องนี้',
    'builtinSkillDesc.pptx':
      'ใช้ได้เฉพาะในหน้าต่างเอเจนต์ เรียกใช้สคริปต์เพื่อสร้าง แก้ไข และอ่านไฟล์ .pptx ในโฟลเดอร์โปรเจกต์ Python และแพ็กเกจที่ใช้มาพร้อมกับแอปแล้ว บางขั้นตอนต้องติดตั้งโปรแกรมอย่าง LibreOffice หรือ Poppler ไว้ในพีซีเครื่องนี้',
    'builtinSkillDesc.xlsx':
      'ใช้ได้เฉพาะในหน้าต่างเอเจนต์ เรียกใช้สคริปต์เพื่อสร้างและแก้ไขไฟล์ .xlsx ในโฟลเดอร์โปรเจกต์ และคำนวณสูตรใหม่ Python และแพ็กเกจที่ใช้มาพร้อมกับแอปแล้ว บางขั้นตอนต้องติดตั้งโปรแกรมอย่าง LibreOffice ไว้ในพีซีเครื่องนี้',
    'builtinSkillDesc.pdf':
      'ใช้ได้เฉพาะในหน้าต่างเอเจนต์ เรียกใช้สคริปต์เพื่ออ่าน รวม และแยกไฟล์ .pdf ในโฟลเดอร์โปรเจกต์ และกรอกแบบฟอร์ม Python และแพ็กเกจที่ใช้มาพร้อมกับแอปแล้ว บางขั้นตอนต้องติดตั้งโปรแกรมอย่าง Poppler หรือ qpdf ไว้ในพีซีเครื่องนี้',
    'builtinSkillDesc.hwp-document':
      'เขียนเอกสาร .hwp หรือ .hwpx ใหม่ตั้งแต่ต้น โดยเลือกโครงสร้างให้เหมาะกับรายงาน แผนงาน ประกาศ หนังสือราชการ หรือรายงานการประชุม เขียนด้วยภาษาเอกสาร แล้วตรวจทานตอนท้าย',
    'builtinSkillDesc.hwp-exam-paper':
      'เขียนข้อสอบตามแบบต้นฉบับที่โรงเรียนเกาหลีใช้ส่ง: กรอกลงในแบบฟอร์มข้อสอบของโรงเรียนที่เปิดอยู่ หรือสร้างข้อสอบ B4 สองคอลัมน์พร้อมตารางหัว คะแนน และเลขหน้า',
    'builtinSkillDesc.hwp-worksheet':
      'สร้างแบบประเมินระหว่างเรียน ใบงาน หรือแบบทดสอบย่อยเป็นเอกสารฮันกึล มีข้อคำถามตามจุดประสงค์การเรียนรู้ ตัวลวงที่สะท้อนความเข้าใจผิด หน้ากระดาษ A4 พร้อมช่องชื่อและเส้นสำหรับตอบ และหน้าเฉลยที่อธิบายว่าตัวเลือกผิดแต่ละข้อผิดเพราะอะไร',
    'builtinSkillDesc.school-documents':
      'เขียนเอกสารงานธุรการของโรงเรียนเป็นเอกสารฮันกึล (ร่างเสนอและหนังสือราชการ แผนงาน จดหมายถึงผู้ปกครอง รายงานผล บันทึกการประชุม) ถามข้อเท็จจริงที่จำเป็น เว้นค่าที่ไม่รู้เป็น ○○ เขียนวันที่ เวลา จำนวนเงิน และสิ่งที่แนบตามระเบียบ และตรวจการคำนวณในตารางงบประมาณ',
    'builtinSkillDesc.hwp-official-prose':
      'เขียนและขัดเกลาสำนวนและการสะกดในหนังสือราชการเกาหลี (หนังสือราชการ ร่างหนังสือ ประกาศ รายงานภายใน) ตามคู่มือของกระทรวงมหาดไทยและความปลอดภัยของเกาหลี',
    'builtinSkillDesc.hangeul-gosu':
      'สร้างเอกสารฮันกึล (.hwpx) ที่จัดหน้าอย่างประณีต เช่น รายงาน แผนงาน หนังสือราชการ ประกาศ จดหมายข่าว และใบงาน กรอกแบบฟอร์มที่ได้รับ และตรวจถ้อยคำ ตัวเลข และการพิมพ์ สิ่งที่ต้องใช้มาพร้อมกับแอปแล้ว จึงไม่ต้องติดตั้งอะไรเพิ่ม',
    'builtinSkillDesc.mindmap':
      'สร้างแผนผังความคิดจากหัวข้อหรือเอกสาร โดยวางกิ่งหลัก 3 ถึง 7 กิ่งให้สมดุล ตั้งชื่อหัวข้อสั้น ๆ ใส่รายละเอียดไว้ในบันทึก แล้วตรวจโครงสร้างตอนท้าย',
    'builtinSkillDesc.drawio-design':
      'สร้างแผนภาพ .drawio แบบเนทีฟที่แก้ไขได้ในสไตล์งานบรรณาธิการ 52 ชนิด ด้วยกริด 4px เส้นตั้งฉาก สีเน้นแบบพอดี (1–2 จุดเด่น) พร้อมตัวตรวจโครงสร้างและการนำเข้าจากหลายรูปแบบ',
    'builtinSkillDesc.diagram':
      'วาดแผนภาพที่อ่านง่าย โดยเลือกชนิดให้เหมาะ ให้ทิศทางไหลไปทางเดียว ใช้ข้อความสั้นและสีน้อย แล้วตรวจการซ้อนทับและรูปร่างที่ไม่ได้เชื่อมต่อ',
    'builtinSkillDesc.whiteboard':
      'จัดระเบียบโพสต์อิท โซน การ์ด เส้นเชื่อม และตารางบนไวท์บอร์ด วางผังให้ชัดเจน ใช้ข้อความสั้น มีพื้นที่ว่างพอเหมาะ และตรวจการซ้อนทับตอนท้าย',
    'builtinSkillDesc.html-document':
      'สร้างเอกสาร HTML ที่อ่านง่ายบนจอและพิมพ์ออกมาเรียบร้อย โดยกำหนดผู้อ่าน ความยาว และกระดาษก่อน แล้วตรวจการแบ่งหน้าและเนื้อหา',
    'builtinSkillDesc.general-report':
      'เขียนรายงานการทำงานอย่างเป็นระบบใน 4 ขั้นตอน (ถาม วางโครง ร่าง ตรวจทาน) โดยสรุปประเด็นสำคัญไว้ตอนต้น',
    'builtinSkillDesc.project-proposal':
      'ร่างข้อเสนอโครงการที่ครอบคลุมปัญหา แนวทาง ขอบเขต กำหนดการ ความเสี่ยง และข้อเสนอเพื่ออนุมัติ',
    'builtinSkillDesc.public-notice':
      'เขียนประกาศหรือแจ้งเตือนที่ชัดเจน โดยระบุกลุ่มเป้าหมาย วันเวลา การดำเนินการที่ต้องทำ และช่องทางติดต่อไว้ด้านบน',
    'builtinSkillDesc.presentation-deck':
      'วางโครงและสร้างสไลด์นำเสนอตาม 4 รูปแบบหลัก (รายงานประจำสัปดาห์ ข้อเสนอ บทเรียน แนะนำผลิตภัณฑ์) อย่างกระชับ',
    'builtinSkillDesc.table-summary':
      'จัดระเบียบบันทึกหรือข้อมูลเปรียบเทียบให้เป็นตารางสรุปที่อ่านง่าย พร้อมหน่วยวัดและสรุปใจความสำคัญ',
  },
  id: {
    'builtinSkillDesc.meeting-minutes':
      'Mengubah catatan rapat menjadi notulen yang menampilkan keputusan dan tugas tindak lanjut.',
    'builtinSkillDesc.internal-comms':
      'Menulis pengumuman, buletin, laporan kemajuan, FAQ, dan pesan internal lainnya.',
    'builtinSkillDesc.humanizer':
      'Mencari ungkapan yang terdengar ditulis AI dan membuatnya wajar tanpa mengubah isinya.',
    'builtinSkillDesc.copy-editing':
      'Memeriksa ulang teks bahasa Inggris yang sudah ditulis beberapa kali agar lebih jelas dan ringkas.',
    'builtinSkillDesc.find-skills':
      'Hanya berfungsi di jendela agen dan memerlukan internet untuk mencari skill serta mengusulkan pemasangannya.',
    'builtinSkillDesc.administration-report':
      'Menyesuaikan laporan dengan pedoman Kementerian Dalam Negeri dan Keamanan Korea: kalimat naratif, penomoran baku, font yang tersedia di mana saja, tabel sederhana.',
    'builtinSkillDesc.administration-report-draft':
      'Menulis laporan administrasi dari nol dengan format kementerian: bagian, penomoran Ⅰ·1·가, kalimat naratif, judul tabel, dan font yang tersedia.',
    'builtinSkillDesc.docx':
      'Hanya berfungsi di jendela agen. Menjalankan skrip untuk membuat, mengedit, dan membaca file .docx di folder proyek. Python dan paket yang dipakainya sudah disertakan dalam aplikasi. Beberapa langkah memerlukan program seperti LibreOffice atau pandoc terpasang di PC ini.',
    'builtinSkillDesc.pptx':
      'Hanya berfungsi di jendela agen. Menjalankan skrip untuk membuat, mengedit, dan membaca file .pptx di folder proyek. Python dan paket yang dipakainya sudah disertakan dalam aplikasi. Beberapa langkah memerlukan program seperti LibreOffice atau Poppler terpasang di PC ini.',
    'builtinSkillDesc.xlsx':
      'Hanya berfungsi di jendela agen. Menjalankan skrip untuk membuat dan mengedit file .xlsx di folder proyek serta menghitung ulang rumusnya. Python dan paket yang dipakainya sudah disertakan dalam aplikasi. Beberapa langkah memerlukan program seperti LibreOffice terpasang di PC ini.',
    'builtinSkillDesc.pdf':
      'Hanya berfungsi di jendela agen. Menjalankan skrip untuk membaca, menggabungkan, dan memisahkan file .pdf di folder proyek serta mengisi formulir. Python dan paket yang dipakainya sudah disertakan dalam aplikasi. Beberapa langkah memerlukan program seperti Poppler atau qpdf terpasang di PC ini.',
    'builtinSkillDesc.hwp-document':
      'Menulis dokumen .hwp atau .hwpx baru dari awal: memilih susunan untuk laporan, rencana, pengumuman, surat resmi, atau notulen, menulis dengan gaya dokumen, lalu memeriksa hasilnya.',
    'builtinSkillDesc.hwp-exam-paper':
      'Menulis soal ujian dalam bentuk naskah yang diserahkan sekolah Korea: mengisi formulir sekolah yang terbuka, atau membuat lembar B4 dua kolom dengan tabel kepala, skor, dan nomor halaman.',
    'builtinSkillDesc.hwp-worksheet':
      'Membuat lembar penilaian formatif, lembar kerja, atau kuis dalam dokumen Hangul: soal yang terkait dengan tujuan pembelajaran, pilihan salah yang memperlihatkan miskonsepsi, tata letak A4 dengan baris nama dan garis jawaban, serta halaman kunci jawaban yang menjelaskan setiap pilihan yang salah.',
    'builtinSkillDesc.school-documents':
      'Menulis dokumen administrasi sekolah dalam dokumen Hangul (draf dan surat resmi, rencana, surat untuk orang tua, laporan hasil, notulen): menanyakan fakta yang diperlukan, membiarkan yang belum diketahui sebagai ○○, menulis tanggal, jam, jumlah uang, dan lampiran sesuai aturan resmi, serta memeriksa hitungan anggaran.',
    'builtinSkillDesc.hwp-official-prose':
      'Menulis dan merapikan bahasa serta penulisan dokumen resmi Korea (surat resmi, konsep surat, pengumuman, laporan internal) sesuai buku pedoman Kementerian Dalam Negeri dan Keselamatan Korea.',
    'builtinSkillDesc.hangeul-gosu':
      'Membuat dokumen Hangul (.hwpx) dengan tata letak yang rapi: laporan, rencana, surat resmi, pengumuman, buletin, dan lembar kerja. Juga mengisi formulir yang Anda terima serta memeriksa kalimat, angka, dan hasil cetak. Semua yang dibutuhkan sudah ada di aplikasi, jadi tidak perlu memasang apa pun lagi.',
    'builtinSkillDesc.mindmap':
      'Menyusun peta pikiran dari topik atau bahan: tiga sampai tujuh cabang utama yang seimbang, judul singkat dengan rincian di catatan, dan pemeriksaan struktur di akhir.',
    'builtinSkillDesc.drawio-design':
      'Membuat diagram .drawio asli yang dapat diedit bergaya editorial dalam 52 jenis, memakai kisi 4px, konektor ortogonal, aksen terbatas (1–2 simpul fokus), pemeriksa struktur, dan impor sumber.',
    'builtinSkillDesc.diagram':
      'Menggambar diagram yang jelas: memilih jenis yang sesuai, menjaga satu arah alur, label singkat dan sedikit warna, lalu memeriksa tumpang-tindih dan bentuk yang lepas.',
    'builtinSkillDesc.whiteboard':
      'Menata catatan tempel, zona, kartu, konektor, dan tabel di papan tulis: merancang tata letak yang jelas, label singkat, ruang lega, lalu memeriksa tumpang-tindih.',
    'builtinSkillDesc.html-document':
      'Membuat dokumen HTML yang enak dibaca di layar dan rapi saat dicetak: menetapkan pembaca, panjang, dan kertas lebih dulu, lalu memeriksa halaman dan isinya.',
    'builtinSkillDesc.general-report':
      'Menulis laporan kerja yang jelas dalam empat langkah (tanya, rangka, tulis, periksa) dengan kesimpulan di awal.',
    'builtinSkillDesc.project-proposal':
      'Menyusun proposal proyek berisi masalah, solusi, ruang lingkup, jadwal, risiko, dan permintaan keputusan.',
    'builtinSkillDesc.public-notice':
      'Menulis pengumuman yang jelas dengan menyoroti pihak terdampak, waktu, tindakan yang diperlukan, dan kontak.',
    'builtinSkillDesc.presentation-deck':
      'Merancang presentasi untuk laporan mingguan, proposal, materi ajar, atau pengenalan produk dengan tata letak rapi.',
    'builtinSkillDesc.table-summary':
      'Mengubah catatan mentah menjadi tabel perbandingan atau ringkasan yang rapi dengan satuan jelas dan inti utama.',
  },
  ru: {
    'builtinSkillDesc.meeting-minutes':
      'Превращает заметки со встречи в протокол, где видны решения и задачи.',
    'builtinSkillDesc.internal-comms':
      'Пишет объявления, рассылки, отчёты о ходе работ, ответы на частые вопросы и другие внутренние тексты.',
    'builtinSkillDesc.humanizer':
      'Находит обороты, похожие на написанные ИИ, и делает их естественными, не меняя смысла.',
    'builtinSkillDesc.copy-editing':
      'Несколько раз проходит по готовому английскому тексту и делает его яснее и короче.',
    'builtinSkillDesc.find-skills':
      'Работает только в окне агента и требует интернета, чтобы найти навыки и предложить их установить.',
    'builtinSkillDesc.administration-report':
      'Приводит отчёт в соответствие с руководством Министерства внутренних дел Кореи: связные предложения, единая нумерация, доступные шрифты, простые таблицы.',
    'builtinSkillDesc.administration-report-draft':
      'Пишет административный отчёт с нуля в формате министерства: разделы, нумерация Ⅰ·1·가, связные предложения, заголовки таблиц и доступные шрифты.',
    'builtinSkillDesc.docx':
      'Работает только в окне агента. Запускает скрипты, чтобы создавать, изменять и читать файлы .docx в папке проекта. Python и нужные пакеты входят в приложение. Для некоторых шагов на этом компьютере должна быть установлена программа вроде LibreOffice или pandoc.',
    'builtinSkillDesc.pptx':
      'Работает только в окне агента. Запускает скрипты, чтобы создавать, изменять и читать файлы .pptx в папке проекта. Python и нужные пакеты входят в приложение. Для некоторых шагов на этом компьютере должна быть установлена программа вроде LibreOffice или Poppler.',
    'builtinSkillDesc.xlsx':
      'Работает только в окне агента. Запускает скрипты, чтобы создавать и изменять файлы .xlsx в папке проекта и пересчитывать формулы. Python и нужные пакеты входят в приложение. Для некоторых шагов на этом компьютере должна быть установлена программа вроде LibreOffice.',
    'builtinSkillDesc.pdf':
      'Работает только в окне агента. Запускает скрипты, чтобы читать, объединять и разделять файлы .pdf в папке проекта и заполнять формы. Python и нужные пакеты входят в приложение. Для некоторых шагов на этом компьютере должна быть установлена программа вроде Poppler или qpdf.',
    'builtinSkillDesc.hwp-document':
      'Пишет новый документ .hwp или .hwpx с нуля: выбирает структуру для отчёта, плана, объявления, официального письма или протокола, пишет в стиле документа и проверяет результат.',
    'builtinSkillDesc.hwp-exam-paper':
      'Составляет контрольную работу в виде, принятом в корейских школах: заполняет открытый школьный бланк или создаёт лист B4 в две колонки с таблицей-шапкой, баллами и номерами страниц.',
    'builtinSkillDesc.hwp-worksheet':
      'Создаёт в документе Hangul формирующий тест, рабочий лист или короткую проверочную: вопросы по учебным целям, неверные варианты, которые выявляют типичные ошибки понимания, макет A4 со строкой для имени и линиями для ответов и страницу ответов с объяснением каждого неверного варианта.',
    'builtinSkillDesc.school-documents':
      'Составляет в документе Hangul школьные служебные документы (проекты решений и официальные письма, планы, письма родителям, отчёты о результатах, протоколы): спрашивает нужные сведения, оставляет неизвестное как ○○, пишет даты, время, суммы и приложения по официальным правилам и проверяет расчёты в смете.',
    'builtinSkillDesc.hwp-official-prose':
      'Пишет и выправляет язык и оформление корейских официальных документов (официальные письма, проекты, объявления, внутренние отчёты) по руководству Министерства внутренних дел и безопасности Кореи.',
    'builtinSkillDesc.hangeul-gosu':
      'Создаёт документы Hangul (.hwpx) с продуманной вёрсткой: отчёты, планы, официальные письма, объявления, бюллетени и рабочие листы. Заполняет полученные бланки и проверяет формулировки, числа и печать. Всё нужное уже входит в приложение, ничего дополнительно устанавливать не надо.',
    'builtinSkillDesc.mindmap':
      'Строит интеллект-карту по теме или материалам: от трёх до семи уравновешенных главных ветвей, короткие заголовки с подробностями в заметках и проверка структуры в конце.',
    'builtinSkillDesc.drawio-design':
      'Создаёт редакционные редактируемые диаграммы .drawio (52 типа): сетка 4px, ортогональные связи, сдержанный акцент (1–2 ключевых узла), проверка структуры и разбор исходных форматов.',
    'builtinSkillDesc.diagram':
      'Рисует понятную диаграмму: выбирает подходящий тип, держит одно направление, короткие подписи и мало цветов, проверяет наложения и несвязанные фигуры.',
    'builtinSkillDesc.whiteboard':
      'Организует стикеры, зоны, карточки, связи и таблицы на доске: продумывает чистую компоновку, короткие подписи и отступы, а затем проверяет наложения.',
    'builtinSkillDesc.html-document':
      'Создаёт HTML-документ, который удобно читать на экране и аккуратно печатать: сначала определяет читателя, объём и бумагу, затем проверяет страницы и содержание.',
    'builtinSkillDesc.general-report':
      'Пишет структурированный рабочий отчёт в четыре шага (уточнить, составить план, написать, проверить) с выводом в начале.',
    'builtinSkillDesc.project-proposal':
      'Готовит проектное предложение с описанием проблемы, решения, границ, сроков, рисков и запроса на согласование.',
    'builtinSkillDesc.public-notice':
      'Составляет понятное объявление, вынося наверх адресатов, сроки, необходимые действия и контакты.',
    'builtinSkillDesc.presentation-deck':
      'Планирует и собирает презентацию по четырём структурам (еженедельный отчёт, предложение, лекция, обзор продукта).',
    'builtinSkillDesc.table-summary':
      'Превращает разрозненные заметки в наглядную сводную или сравнительную таблицу с единицами измерения и кратким выводом.',
  },
  ar: {
    'builtinSkillDesc.meeting-minutes':
      'يحوّل ملاحظات الاجتماع إلى محضر يبيّن القرارات والمهام المطلوبة.',
    'builtinSkillDesc.internal-comms':
      'يكتب الإعلانات والنشرات وتقارير التقدّم والأسئلة الشائعة وغيرها من الرسائل الداخلية.',
    'builtinSkillDesc.humanizer':
      'يبحث عن العبارات التي تبدو مكتوبة بالذكاء الاصطناعي ويجعلها طبيعية دون تغيير معناها.',
    'builtinSkillDesc.copy-editing': 'يراجع نصًا إنجليزيًا مكتوبًا عدة مرات ليجعله أوضح وأوجز.',
    'builtinSkillDesc.find-skills':
      'يعمل في نافذة الوكيل فقط ويحتاج إلى الإنترنت للبحث عن المهارات واقتراح تثبيتها.',
    'builtinSkillDesc.administration-report':
      'يضبط التقرير وفق إرشادات وزارة الداخلية والسلامة الكورية: جمل سردية، ترقيم موحد، خطوط متوفرة في أي جهاز، وجداول بسيطة.',
    'builtinSkillDesc.administration-report-draft':
      'يكتب تقريراً إدارياً من الصفر بصيغة الوزارة: الأقسام، ترقيم Ⅰ·1·가، جمل سردية، عناوين الجداول وخطوط متوفرة.',
    'builtinSkillDesc.docx':
      'يعمل في نافذة الوكيل فقط. يشغّل نصوصًا برمجية لإنشاء ملفات .docx في مجلد المشروع وتعديلها وقراءتها. يأتي Python والحزم التي يستخدمها مع التطبيق. وتحتاج بعض الخطوات إلى برنامج مثل LibreOffice أو pandoc مثبت على هذا الكمبيوتر.',
    'builtinSkillDesc.pptx':
      'يعمل في نافذة الوكيل فقط. يشغّل نصوصًا برمجية لإنشاء ملفات .pptx في مجلد المشروع وتعديلها وقراءتها. يأتي Python والحزم التي يستخدمها مع التطبيق. وتحتاج بعض الخطوات إلى برنامج مثل LibreOffice أو Poppler مثبت على هذا الكمبيوتر.',
    'builtinSkillDesc.xlsx':
      'يعمل في نافذة الوكيل فقط. يشغّل نصوصًا برمجية لإنشاء ملفات .xlsx في مجلد المشروع وتعديلها وإعادة حساب صيغها. يأتي Python والحزم التي يستخدمها مع التطبيق. وتحتاج بعض الخطوات إلى برنامج مثل LibreOffice مثبت على هذا الكمبيوتر.',
    'builtinSkillDesc.pdf':
      'يعمل في نافذة الوكيل فقط. يشغّل نصوصًا برمجية لقراءة ملفات .pdf في مجلد المشروع ودمجها وتقسيمها وتعبئة النماذج. يأتي Python والحزم التي يستخدمها مع التطبيق. وتحتاج بعض الخطوات إلى برنامج مثل Poppler أو qpdf مثبت على هذا الكمبيوتر.',
    'builtinSkillDesc.hwp-document':
      'يكتب مستند .hwp أو .hwpx جديدًا من البداية: يختار بنية التقرير أو الخطة أو الإعلان أو الخطاب الرسمي أو محضر الاجتماع، ويكتب بأسلوب المستندات، ثم يراجع النتيجة.',
    'builtinSkillDesc.hwp-exam-paper':
      'يكتب ورقة اختبار بالشكل الذي تسلّمه المدارس الكورية: يملأ نموذج المدرسة المفتوح، أو ينشئ ورقة B4 في عمودين مع جدول رأس والدرجات وأرقام الصفحات.',
    'builtinSkillDesc.hwp-worksheet':
      'ينشئ في مستند هانغل اختبارًا تكوينيًا أو ورقة عمل أو اختبارًا قصيرًا: أسئلة مرتبطة بأهداف التعلّم، وخيارات خاطئة تكشف المفاهيم الخاطئة، وتخطيطًا بحجم A4 مع سطر للاسم وأسطر للإجابة، وصفحة إجابات تشرح سبب خطأ كل خيار.',
    'builtinSkillDesc.school-documents':
      'يكتب مستندات الإدارة المدرسية في مستند هانغل (مسودات القرارات والرسائل الرسمية، والخطط، ورسائل أولياء الأمور، وتقارير النتائج، ومحاضر الاجتماعات): يسأل عن الحقائق اللازمة، ويترك المجهول على شكل ○○، ويكتب التواريخ والأوقات والمبالغ والمرفقات وفق القواعد الرسمية، ويتحقق من حسابات جدول الميزانية.',
    'builtinSkillDesc.hwp-official-prose':
      'يكتب وينقّح أسلوب المستندات الرسمية الكورية وقواعد كتابتها (المراسلات الرسمية والمسودات والإعلانات والتقارير الداخلية) وفق دليل وزارة الداخلية والسلامة الكورية.',
    'builtinSkillDesc.hangeul-gosu':
      'ينشئ مستندات هانغول (.hwpx) بتصميم متقن: تقارير وخطط ومراسلات رسمية وإعلانات ونشرات وأوراق عمل. ويملأ النماذج التي تصلك ويتحقق من الصياغة والأرقام والطباعة. كل ما يحتاجه مضمّن في التطبيق، فلا حاجة إلى تثبيت أي شيء آخر.',
    'builtinSkillDesc.mindmap':
      'ينشئ خريطة ذهنية من موضوع أو مواد: من ثلاثة إلى سبعة فروع رئيسية متوازنة، وعناوين قصيرة مع وضع التفاصيل في الملاحظات، ثم يراجع البنية في النهاية.',
    'builtinSkillDesc.drawio-design':
      'ينشئ مخططات .drawio أصلية قابلة للتحرير بأسلوب تحريري (52 نوعًا)، على شبكة 4px وتوصيلات متعامدة ولون إبراز محدود (عقدة أو اثنتان)، مع فحص البنية واستيراد الصيغ المصدرية.',
    'builtinSkillDesc.diagram':
      'يرسم مخططًا واضحًا: يختار النوع المناسب، ويحافظ على اتجاه واحد وتسميات قصيرة وألوان قليلة، ثم يتحقق من التداخل والأشكال غير الموصولة.',
    'builtinSkillDesc.whiteboard':
      'ينظم الملاحظات اللاصقة والمناطق والبطاقات والروابط والجداول على السبورة: يخطط تخطيطًا واضحًا بعناوين قصيرة ومساحات مريحة ويتحقق من عدم التداخل.',
    'builtinSkillDesc.html-document':
      'ينشئ مستند HTML سهل القراءة على الشاشة ومرتبًا عند الطباعة: يحدد القارئ والطول والورق أولًا، ثم يراجع الصفحات والمحتوى.',
    'builtinSkillDesc.general-report':
      'يكتب تقرير عمل واضحًا في أربع خطوات (استيضاح، تخطيط، صياغة، مراجعة) مع تقديم الخلاصة أولًا وتدقيق الأرقام.',
    'builtinSkillDesc.project-proposal':
      'يصوغ مقترح مشروع متكاملًا يغطي المشكلة والحل والنطاق والجدول الزمني والمخاطر وطلب الاعتماد.',
    'builtinSkillDesc.public-notice':
      'يكتب إعلانًا أو تنويهًا واضحًا يبرز في بدايته الفئة المعنية والموعد والإجراء المطلوب وجهة التواصل.',
    'builtinSkillDesc.presentation-deck':
      'يخطط وينشئ عرضًا تقديميًا لأربعة أغراض (تقرير أسبوعي، مقترح، محاضرة، تعريف منتج) بتسلسل بصري متوازن.',
    'builtinSkillDesc.table-summary':
      'يحول الملاحظات المتفرقة إلى جدول مقارنة أو ملخص منظم بوحدات واضحة وخلاصة موجزة في الأعلى.',
  },
  pt: {
    'builtinSkillDesc.meeting-minutes':
      'Transforma anotações de reunião em uma ata que mostra as decisões e as tarefas.',
    'builtinSkillDesc.internal-comms':
      'Escreve avisos, boletins, relatórios de andamento, perguntas frequentes e outros textos internos.',
    'builtinSkillDesc.humanizer':
      'Encontra as expressões que parecem escritas por IA e as deixa naturais sem mudar o que dizem.',
    'builtinSkillDesc.copy-editing':
      'Revê em várias passadas um texto em inglês já escrito para deixá-lo mais claro e conciso.',
    'builtinSkillDesc.find-skills':
      'Funciona só na janela do agente e precisa de internet para encontrar habilidades e sugerir a instalação.',
    'builtinSkillDesc.administration-report':
      'Alinha um relatório à diretriz do Ministério do Interior e Segurança da Coreia: frases corridas, numeração padrão, fontes disponíveis em qualquer PC, tabelas simples.',
    'builtinSkillDesc.administration-report-draft':
      'Escreve um relatório administrativo do zero no formato do ministério: seções, numeração Ⅰ·1·가, frases corridas, títulos de tabelas e fontes disponíveis.',
    'builtinSkillDesc.docx':
      'Funciona só na janela do agente. Executa scripts para criar, editar e ler arquivos .docx na pasta do projeto. O Python e os pacotes que ele usa vêm com o aplicativo. Algumas etapas precisam de um programa como LibreOffice ou pandoc instalado neste PC.',
    'builtinSkillDesc.pptx':
      'Funciona só na janela do agente. Executa scripts para criar, editar e ler arquivos .pptx na pasta do projeto. O Python e os pacotes que ele usa vêm com o aplicativo. Algumas etapas precisam de um programa como LibreOffice ou Poppler instalado neste PC.',
    'builtinSkillDesc.xlsx':
      'Funciona só na janela do agente. Executa scripts para criar e editar arquivos .xlsx na pasta do projeto e recalcular as fórmulas. O Python e os pacotes que ele usa vêm com o aplicativo. Algumas etapas precisam de um programa como LibreOffice instalado neste PC.',
    'builtinSkillDesc.pdf':
      'Funciona só na janela do agente. Executa scripts para ler, juntar e dividir arquivos .pdf na pasta do projeto e preencher formulários. O Python e os pacotes que ele usa vêm com o aplicativo. Algumas etapas precisam de um programa como Poppler ou qpdf instalado neste PC.',
    'builtinSkillDesc.hwp-document':
      'Escreve um novo documento .hwp ou .hwpx do zero: escolhe a estrutura de relatório, plano, aviso, ofício ou ata, escreve no estilo do documento e confere o resultado.',
    'builtinSkillDesc.hwp-exam-paper':
      'Escreve uma prova no formato que as escolas coreanas entregam: preenche o modelo da escola que está aberto ou cria uma folha B4 em duas colunas com tabela de cabeçalho, pontos e números de página.',
    'builtinSkillDesc.hwp-worksheet':
      'Cria em documento Hangul uma avaliação formativa, uma ficha de trabalho ou um questionário: questões ligadas aos objetivos de aprendizagem, alternativas erradas que revelam equívocos, um layout A4 com linha para o nome e linhas de resposta, e uma página de gabarito que explica cada alternativa errada.',
    'builtinSkillDesc.school-documents':
      'Escreve em documento Hangul os documentos administrativos de uma escola (minutas e ofícios, planos, comunicados aos pais, relatórios de resultados, atas): pede os fatos necessários, deixa o desconhecido como ○○, escreve datas, horas, valores e anexos conforme as regras oficiais e confere as contas do orçamento.',
    'builtinSkillDesc.hwp-official-prose':
      'Escreve e aprimora a redação e a grafia de documentos oficiais coreanos (ofícios, minutas, avisos, relatórios internos) conforme o manual do Ministério do Interior e Segurança da Coreia.',
    'builtinSkillDesc.hangeul-gosu':
      'Cria documentos Hangul (.hwpx) com um layout bem cuidado: relatórios, planos, ofícios, avisos, boletins e fichas de atividades. Também preenche os formulários recebidos e verifica o texto, os números e a impressão. Tudo o que precisa já vem com o aplicativo, então não há mais nada para instalar.',
    'builtinSkillDesc.mindmap':
      'Monta um mapa mental a partir de um tema ou de materiais: de três a sete ramos principais equilibrados, títulos curtos com o detalhe nas notas e uma conferência da estrutura no final.',
    'builtinSkillDesc.drawio-design':
      'Cria diagramas .drawio nativos e editáveis com visual editorial em 52 tipos, usando grade de 4 px, conectores ortogonais, cor de destaque contida (1–2 nós), verificação estrutural e importação de fontes.',
    'builtinSkillDesc.diagram':
      'Desenha um diagrama claro: escolhe o tipo adequado, mantém uma só direção, rótulos curtos e poucas cores, e confere sobreposições e formas soltas.',
    'builtinSkillDesc.whiteboard':
      'Organiza notas adesivas, zonas, cartões, conectores e tabelas em um quadro branco: planeja um layout claro, usa rótulos curtos e verifica sobreposições.',
    'builtinSkillDesc.html-document':
      'Cria um documento HTML bom de ler na tela e limpo na impressão: define primeiro o leitor, o tamanho e o papel, depois confere as páginas e o conteúdo.',
    'builtinSkillDesc.general-report':
      'Escreve um relatório claro em quatro etapas (alinhar, estruturar, redigir, revisar) com a conclusão logo no início.',
    'builtinSkillDesc.project-proposal':
      'Elabora uma proposta de projeto com problema, solução, escopo, cronograma, riscos e pedido de decisão.',
    'builtinSkillDesc.public-notice':
      'Redige um aviso ou comunicado objetivo destacando no topo quem é afetado, datas, ações necessárias e contato.',
    'builtinSkillDesc.presentation-deck':
      'Planeja e monta apresentações para relatório semanal, proposta, aula ou produto com hierarquia visual limpa.',
    'builtinSkillDesc.table-summary':
      'Organiza anotações soltas em uma tabela de comparação ou resumo com unidades claras e síntese inicial.',
  },
  it: {
    'builtinSkillDesc.meeting-minutes':
      'Trasforma gli appunti di una riunione in un verbale che mostra decisioni e attività.',
    'builtinSkillDesc.internal-comms':
      'Scrive avvisi, newsletter, aggiornamenti sull’avanzamento, FAQ e altri testi interni.',
    'builtinSkillDesc.humanizer':
      'Trova le espressioni che sembrano scritte da un’IA e le rende naturali senza cambiarne il senso.',
    'builtinSkillDesc.copy-editing':
      'Rilegge più volte un testo in inglese già scritto per renderlo più chiaro e conciso.',
    'builtinSkillDesc.find-skills':
      'Funziona solo nella finestra dell’agente e richiede internet per trovare abilità e proporne l’installazione.',
    'builtinSkillDesc.administration-report':
      "Allinea una relazione alle linee guida del Ministero dell'Interno coreano: frasi discorsive, numerazione standard, caratteri disponibili ovunque, tabelle semplici.",
    'builtinSkillDesc.administration-report-draft':
      'Scrive una relazione amministrativa da zero nel formato del ministero: sezioni, numerazione Ⅰ·1·가, frasi discorsive, titoli delle tabelle e caratteri disponibili.',
    'builtinSkillDesc.docx':
      'Funziona solo nella finestra dell’agente. Esegue script per creare, modificare e leggere file .docx nella cartella del progetto. Python e i pacchetti che usa sono inclusi nell’app. Per alcuni passaggi su questo PC serve un programma come LibreOffice o pandoc.',
    'builtinSkillDesc.pptx':
      'Funziona solo nella finestra dell’agente. Esegue script per creare, modificare e leggere file .pptx nella cartella del progetto. Python e i pacchetti che usa sono inclusi nell’app. Per alcuni passaggi su questo PC serve un programma come LibreOffice o Poppler.',
    'builtinSkillDesc.xlsx':
      'Funziona solo nella finestra dell’agente. Esegue script per creare e modificare file .xlsx nella cartella del progetto e ricalcolarne le formule. Python e i pacchetti che usa sono inclusi nell’app. Per alcuni passaggi su questo PC serve un programma come LibreOffice.',
    'builtinSkillDesc.pdf':
      'Funziona solo nella finestra dell’agente. Esegue script per leggere, unire e dividere file .pdf nella cartella del progetto e compilare moduli. Python e i pacchetti che usa sono inclusi nell’app. Per alcuni passaggi su questo PC serve un programma come Poppler o qpdf.',
    'builtinSkillDesc.hwp-document':
      'Scrive da zero un nuovo documento .hwp o .hwpx: sceglie la struttura per relazione, piano, avviso, lettera ufficiale o verbale, scrive nello stile del documento e controlla il risultato.',
    'builtinSkillDesc.hwp-exam-paper':
      'Scrive una verifica nella forma che le scuole coreane consegnano: compila il modello della scuola aperto oppure crea un foglio B4 su due colonne con tabella di intestazione, punteggi e numeri di pagina.',
    'builtinSkillDesc.hwp-worksheet':
      'Crea in un documento Hangul una verifica formativa, una scheda di lavoro o un quiz: domande legate agli obiettivi di apprendimento, distrattori che rivelano gli errori di comprensione, un layout A4 con riga per il nome e righe per le risposte, e una pagina di soluzioni che spiega ogni scelta sbagliata.',
    'builtinSkillDesc.school-documents':
      'Scrive in un documento Hangul i documenti amministrativi di una scuola (bozze e lettere ufficiali, piani, comunicazioni ai genitori, relazioni sui risultati, verbali): chiede i fatti necessari, lascia le incognite come ○○, scrive date, orari, importi e allegati secondo le regole ufficiali e verifica i conti del bilancio.',
    'builtinSkillDesc.hwp-official-prose':
      "Scrive e rifinisce lo stile e le convenzioni di scrittura dei documenti ufficiali coreani (lettere ufficiali, bozze, avvisi, relazioni interne) secondo il manuale del Ministero dell'Interno e della Sicurezza coreano.",
    'builtinSkillDesc.hangeul-gosu':
      "Crea documenti Hangul (.hwpx) con un'impaginazione curata: relazioni, piani, lettere ufficiali, avvisi, notiziari e schede di attività. Compila anche i moduli ricevuti e controlla testo, numeri e stampa. Tutto ciò che serve è incluso nell'app, quindi non c'è altro da installare.",
    'builtinSkillDesc.mindmap':
      'Costruisce una mappa mentale da un argomento o da materiali: da tre a sette rami principali equilibrati, titoli brevi con i dettagli nelle note e un controllo della struttura alla fine.',
    'builtinSkillDesc.drawio-design':
      'Crea diagrammi .drawio nativi e modificabili in stile editoriale (52 tipi) con griglia da 4 px, connettori ortogonali, colore d’accento sobrio (1–2 nodi focali), controllo strutturale e importazione da sorgenti.',
    'builtinSkillDesc.diagram':
      'Disegna un diagramma chiaro: sceglie il tipo adatto, mantiene una sola direzione, etichette brevi e pochi colori, e controlla sovrapposizioni e forme isolate.',
    'builtinSkillDesc.whiteboard':
      'Organizza foglietti, aree, schede, connettori e tabelle su una lavagna: imposta un layout chiaro, usa testi brevi e controlla eventuali sovrapposizioni.',
    'builtinSkillDesc.html-document':
      'Crea un documento HTML piacevole da leggere a schermo e pulito in stampa: stabilisce prima lettore, lunghezza e carta, poi controlla le pagine e il contenuto.',
    'builtinSkillDesc.general-report':
      'Scrive un rapporto chiaro in quattro fasi (chiarire, strutturare, redigere, verificare) con conclusione in apertura.',
    'builtinSkillDesc.project-proposal':
      'Redige una proposta di progetto con problema, soluzione, ambito, tempi, rischi e richiesta di approvazione.',
    'builtinSkillDesc.public-notice':
      'Scrive un avviso chiaro mettendo subito in evidenza destinatari, date, azioni richieste e contatti.',
    'builtinSkillDesc.presentation-deck':
      'Progetta presentazioni per report settimanale, proposta, lezione o prodotto con gerarchia pulita e note relatore.',
    'builtinSkillDesc.table-summary':
      'Trasforma appunti sparsi in una tabella comparativa o riepilogativa con unità chiare e sintesi iniziale.',
  },
  pl: {
    'builtinSkillDesc.meeting-minutes':
      'Zamienia notatki ze spotkania w protokół, w którym widać decyzje i zadania.',
    'builtinSkillDesc.internal-comms':
      'Pisze ogłoszenia, biuletyny, raporty z postępów, FAQ i inne teksty wewnętrzne.',
    'builtinSkillDesc.humanizer':
      'Wyszukuje sformułowania brzmiące jak pisane przez AI i czyni je naturalnymi bez zmiany treści.',
    'builtinSkillDesc.copy-editing':
      'Kilka razy przechodzi przez gotowy tekst angielski, by był jaśniejszy i zwięźlejszy.',
    'builtinSkillDesc.find-skills':
      'Działa tylko w oknie agenta i wymaga internetu, aby znaleźć umiejętności i zaproponować ich instalację.',
    'builtinSkillDesc.administration-report':
      'Dopasowuje raport do wytycznych koreańskiego ministerstwa spraw wewnętrznych: zdania opisowe, stała numeracja, czcionki dostępne wszędzie, proste tabele.',
    'builtinSkillDesc.administration-report-draft':
      'Pisze raport administracyjny od zera w formacie ministerstwa: sekcje, numeracja Ⅰ·1·가, zdania opisowe, tytuły tabel i dostępne czcionki.',
    'builtinSkillDesc.docx':
      'Działa tylko w oknie agenta. Uruchamia skrypty, aby tworzyć, edytować i odczytywać pliki .docx w folderze projektu. Python i potrzebne pakiety są dołączone do aplikacji. Niektóre kroki wymagają zainstalowania na tym komputerze programu takiego jak LibreOffice lub pandoc.',
    'builtinSkillDesc.pptx':
      'Działa tylko w oknie agenta. Uruchamia skrypty, aby tworzyć, edytować i odczytywać pliki .pptx w folderze projektu. Python i potrzebne pakiety są dołączone do aplikacji. Niektóre kroki wymagają zainstalowania na tym komputerze programu takiego jak LibreOffice lub Poppler.',
    'builtinSkillDesc.xlsx':
      'Działa tylko w oknie agenta. Uruchamia skrypty, aby tworzyć i edytować pliki .xlsx w folderze projektu oraz przeliczać formuły. Python i potrzebne pakiety są dołączone do aplikacji. Niektóre kroki wymagają zainstalowania na tym komputerze programu takiego jak LibreOffice.',
    'builtinSkillDesc.pdf':
      'Działa tylko w oknie agenta. Uruchamia skrypty, aby odczytywać, scalać i dzielić pliki .pdf w folderze projektu oraz wypełniać formularze. Python i potrzebne pakiety są dołączone do aplikacji. Niektóre kroki wymagają zainstalowania na tym komputerze programu takiego jak Poppler lub qpdf.',
    'builtinSkillDesc.hwp-document':
      'Pisze od zera nowy dokument .hwp lub .hwpx: dobiera układ raportu, planu, ogłoszenia, pisma urzędowego lub protokołu, pisze stylem dokumentu i sprawdza wynik.',
    'builtinSkillDesc.hwp-exam-paper':
      'Pisze sprawdzian w formie, jaką oddają koreańskie szkoły: wypełnia otwarty szkolny formularz albo tworzy arkusz B4 w dwóch kolumnach z tabelą nagłówka, punktacją i numerami stron.',
    'builtinSkillDesc.hwp-worksheet':
      'Tworzy w dokumencie Hangul sprawdzian kształtujący, kartę pracy lub krótki quiz: pytania powiązane z celami nauki, błędne odpowiedzi ujawniające nieporozumienia, układ A4 z linią na imię i liniami na odpowiedzi oraz stronę z odpowiedziami, która wyjaśnia każdą błędną odpowiedź.',
    'builtinSkillDesc.school-documents':
      'Pisze w dokumencie Hangul dokumenty administracji szkolnej (projekty decyzji i pisma urzędowe, plany, listy do rodziców, sprawozdania z wyników, protokoły): pyta o potrzebne fakty, zostawia nieznane jako ○○, zapisuje daty, godziny, kwoty i załączniki według oficjalnych zasad oraz sprawdza obliczenia w budżecie.',
    'builtinSkillDesc.hwp-official-prose':
      'Pisze i poprawia styl oraz zapis koreańskich dokumentów urzędowych (pisma urzędowe, projekty, ogłoszenia, raporty wewnętrzne) według podręcznika koreańskiego Ministerstwa Spraw Wewnętrznych i Bezpieczeństwa.',
    'builtinSkillDesc.hangeul-gosu':
      'Tworzy dokumenty Hangul (.hwpx) ze starannym układem: raporty, plany, pisma urzędowe, ogłoszenia, biuletyny i karty pracy. Wypełnia też otrzymane formularze i sprawdza treść, liczby oraz wydruk. Wszystko, czego potrzebuje, jest w aplikacji, więc nie trzeba niczego doinstalowywać.',
    'builtinSkillDesc.mindmap':
      'Buduje mapę myśli z tematu lub materiałów: od trzech do siedmiu zrównoważonych głównych gałęzi, krótkie tytuły ze szczegółami w notatkach i sprawdzenie struktury na końcu.',
    'builtinSkillDesc.drawio-design':
      'Tworzy edytowalne diagramy .drawio w stylu redakcyjnym (52 typy): siatka 4 px, połączenia ortogonalne, oszczędny kolor akcentu (1–2 węzły), kontrola struktury i import z formatów źródłowych.',
    'builtinSkillDesc.diagram':
      'Rysuje czytelny diagram: dobiera właściwy typ, trzyma jeden kierunek, krótkie etykiety i niewiele kolorów, a potem sprawdza nakładanie się i luźne kształty.',
    'builtinSkillDesc.whiteboard':
      'Porządkuje karteczki, strefy, karty, łączniki i tabele na tablicy: planuje przejrzysty układ, krótkie etykiety i odstępy, a na końcu sprawdza nakładanie się.',
    'builtinSkillDesc.html-document':
      'Tworzy dokument HTML, który dobrze się czyta na ekranie i czysto drukuje: najpierw ustala czytelnika, długość i papier, potem sprawdza strony i treść.',
    'builtinSkillDesc.general-report':
      'Pisze przejrzysty raport w czterech krokach (doprecyzuj, zaplanuj, napisz, sprawdź) z wnioskiem na początku.',
    'builtinSkillDesc.project-proposal':
      'Tworzy propozycję projektu obejmującą problem, rozwiązanie, zakres, harmonogram, ryzyka i prośbę o decyzję.',
    'builtinSkillDesc.public-notice':
      'Redaguje klarowne ogłoszenie z wyróżnieniem odbiorców, terminu, wymaganych działań i kontaktu na samej górze.',
    'builtinSkillDesc.presentation-deck':
      'Planuje i buduje prezentację dla raportu tygodniowego, propozycji, wykładu lub przeglądu produktu.',
    'builtinSkillDesc.table-summary':
      'Zamienia luźne notatki w czytelną tabelę porównawczą lub podsumowującą z jednostkami i krótkim wnioskiem.',
  },
  cs: {
    'builtinSkillDesc.meeting-minutes':
      'Udělá z poznámek z porady zápis, ve kterém jsou vidět rozhodnutí a úkoly.',
    'builtinSkillDesc.internal-comms':
      'Píše oznámení, zpravodaje, zprávy o postupu, časté dotazy a další interní texty.',
    'builtinSkillDesc.humanizer':
      'Najde obraty, které působí jako psané AI, a upraví je přirozeně bez změny obsahu.',
    'builtinSkillDesc.copy-editing':
      'Projde hotový anglický text v několika krocích a udělá ho jasnějším a stručnějším.',
    'builtinSkillDesc.find-skills':
      'Funguje jen v okně agenta a potřebuje internet, aby našel dovednosti a navrhl jejich instalaci.',
    'builtinSkillDesc.administration-report':
      'Uvede zprávu do souladu se směrnicí korejského ministerstva vnitra: souvislé věty, jednotné číslování, dostupné písmo, jednoduché tabulky.',
    'builtinSkillDesc.administration-report-draft':
      'Píše správní zprávu od začátku ve formátu ministerstva: oddíly, číslování Ⅰ·1·가, souvislé věty, názvy tabulek a dostupné písmo.',
    'builtinSkillDesc.docx':
      'Funguje jen v okně agenta. Spouští skripty, které vytvářejí, upravují a čtou soubory .docx ve složce projektu. Python a potřebné balíčky jsou součástí aplikace. Některé kroky vyžadují, aby na tomto počítači byl nainstalován program jako LibreOffice nebo pandoc.',
    'builtinSkillDesc.pptx':
      'Funguje jen v okně agenta. Spouští skripty, které vytvářejí, upravují a čtou soubory .pptx ve složce projektu. Python a potřebné balíčky jsou součástí aplikace. Některé kroky vyžadují, aby na tomto počítači byl nainstalován program jako LibreOffice nebo Poppler.',
    'builtinSkillDesc.xlsx':
      'Funguje jen v okně agenta. Spouští skripty, které vytvářejí a upravují soubory .xlsx ve složce projektu a přepočítávají vzorce. Python a potřebné balíčky jsou součástí aplikace. Některé kroky vyžadují, aby na tomto počítači byl nainstalován program jako LibreOffice.',
    'builtinSkillDesc.pdf':
      'Funguje jen v okně agenta. Spouští skripty, které čtou, slučují a dělí soubory .pdf ve složce projektu a vyplňují formuláře. Python a potřebné balíčky jsou součástí aplikace. Některé kroky vyžadují, aby na tomto počítači byl nainstalován program jako Poppler nebo qpdf.',
    'builtinSkillDesc.hwp-document':
      'Napíše od začátku nový dokument .hwp nebo .hwpx: zvolí stavbu zprávy, plánu, oznámení, úředního dopisu nebo zápisu, píše stylem dokumentu a výsledek zkontroluje.',
    'builtinSkillDesc.hwp-exam-paper':
      'Napíše písemku v podobě, jakou odevzdávají korejské školy: vyplní otevřený školní formulář, nebo vytvoří list B4 ve dvou sloupcích s hlavičkovou tabulkou, body a čísly stránek.',
    'builtinSkillDesc.hwp-worksheet':
      'Vytvoří v dokumentu Hangul formativní test, pracovní list nebo krátký kvíz: otázky vázané na cíle učení, chybné možnosti, které odhalují mylné představy, rozvržení A4 s řádkem pro jméno a linkami pro odpovědi a stránku s řešením, která vysvětlí každou chybnou možnost.',
    'builtinSkillDesc.school-documents':
      'Píše v dokumentu Hangul školní úřední dokumenty (návrhy a úřední dopisy, plány, dopisy rodičům, zprávy o výsledcích, zápisy z jednání): ptá se na potřebná fakta, neznámé ponechá jako ○○, píše data, časy, částky a přílohy podle úředních pravidel a kontroluje výpočty v rozpočtu.',
    'builtinSkillDesc.hwp-official-prose':
      'Píše a upravuje jazyk a zápis korejských úředních dokumentů (úřední dopisy, návrhy, oznámení, interní zprávy) podle příručky korejského ministerstva vnitra a bezpečnosti.',
    'builtinSkillDesc.hangeul-gosu':
      'Vytváří dokumenty Hangul (.hwpx) s promyšlenou úpravou: zprávy, plány, úřední dopisy, oznámení, zpravodaje a pracovní listy. Vyplňuje také obdržené formuláře a kontroluje formulace, čísla a tisk. Vše potřebné je součástí aplikace, takže není třeba nic dalšího instalovat.',
    'builtinSkillDesc.mindmap':
      'Sestaví myšlenkovou mapu z tématu nebo podkladů: tři až sedm vyvážených hlavních větví, krátké názvy s podrobnostmi v poznámkách a na konci kontrola struktury.',
    'builtinSkillDesc.drawio-design':
      'Vytváří nativní upravitelné diagramy .drawio v redakčním stylu (52 typů): mřížka 4 px, pravoúhlé spojnice, střídmá akcentová barva (1–2 hlavní uzly), kontrola struktury a import zdrojů.',
    'builtinSkillDesc.diagram':
      'Nakreslí přehledný diagram: zvolí vhodný typ, drží jeden směr, krátké popisky a málo barev a zkontroluje překryvy a nepřipojené tvary.',
    'builtinSkillDesc.whiteboard':
      'Uspořádá lístečky, zóny, karty, spojnice a tabulky na tabuli: navrhne přehledné rozvržení, krátké popisky a čisté rozestupy a zkontroluje překryvy.',
    'builtinSkillDesc.html-document':
      'Vytvoří dokument HTML, který se dobře čte na obrazovce a čistě tiskne: nejdřív určí čtenáře, rozsah a papír, potom zkontroluje stránky a obsah.',
    'builtinSkillDesc.general-report':
      'Napíše přehlednou zprávu ve čtyřech krocích (upřesnit, rozvrhnout, napsat, zkontrolovat) se závěrem na začátku.',
    'builtinSkillDesc.project-proposal':
      'Připraví návrh projektu s problémem, řešením, rozsahem, harmonogramem, riziky a žádostí o rozhodnutí.',
    'builtinSkillDesc.public-notice':
      'Sepíše jasné oznámení, které hned v úvodu uvádí dotčené osoby, termín, potřebné kroky a kontakt.',
    'builtinSkillDesc.presentation-deck':
      'Navrhne a vytvoří prezentaci pro týdenní hlášení, návrh, přednášku nebo přehled produktu.',
    'builtinSkillDesc.table-summary':
      'Převede roztříštěné poznámky na přehlednou srovnávací nebo souhrnnou tabulku s jednotkami a krátkým shrnutím.',
  },
  nl: {
    'builtinSkillDesc.meeting-minutes':
      'Maakt van vergaderaantekeningen notulen waarin besluiten en actiepunten zichtbaar zijn.',
    'builtinSkillDesc.internal-comms':
      'Schrijft mededelingen, nieuwsbrieven, voortgangsrapporten, veelgestelde vragen en andere interne berichten.',
    'builtinSkillDesc.humanizer':
      'Zoekt formuleringen die naar AI klinken en maakt ze natuurlijk zonder de inhoud te veranderen.',
    'builtinSkillDesc.copy-editing':
      'Loopt een geschreven Engelse tekst een paar keer na en maakt hem duidelijker en bondiger.',
    'builtinSkillDesc.find-skills':
      'Werkt alleen in het agentvenster en heeft internet nodig om vaardigheden te vinden en installatie voor te stellen.',
    'builtinSkillDesc.administration-report':
      'Brengt een rapport in lijn met de richtlijn van het Koreaanse ministerie van Binnenlandse Zaken: lopende tekst, vaste nummering, overal beschikbare lettertypen, eenvoudige tabellen.',
    'builtinSkillDesc.administration-report-draft':
      'Schrijft een bestuurlijk rapport vanaf nul in het formaat van het ministerie: secties, nummering Ⅰ·1·가, lopende tekst, tabelkoppen en overal beschikbare lettertypen.',
    'builtinSkillDesc.docx':
      'Werkt alleen in het agentvenster. Voert scripts uit om .docx-bestanden in de projectmap te maken, te bewerken en te lezen. Python en de pakketten die het gebruikt zitten bij de app. Voor sommige stappen moet een programma zoals LibreOffice of pandoc op deze pc zijn geïnstalleerd.',
    'builtinSkillDesc.pptx':
      'Werkt alleen in het agentvenster. Voert scripts uit om .pptx-bestanden in de projectmap te maken, te bewerken en te lezen. Python en de pakketten die het gebruikt zitten bij de app. Voor sommige stappen moet een programma zoals LibreOffice of Poppler op deze pc zijn geïnstalleerd.',
    'builtinSkillDesc.xlsx':
      'Werkt alleen in het agentvenster. Voert scripts uit om .xlsx-bestanden in de projectmap te maken en te bewerken en de formules opnieuw te berekenen. Python en de pakketten die het gebruikt zitten bij de app. Voor sommige stappen moet een programma zoals LibreOffice op deze pc zijn geïnstalleerd.',
    'builtinSkillDesc.pdf':
      'Werkt alleen in het agentvenster. Voert scripts uit om .pdf-bestanden in de projectmap te lezen, samen te voegen en te splitsen en formulieren in te vullen. Python en de pakketten die het gebruikt zitten bij de app. Voor sommige stappen moet een programma zoals Poppler of qpdf op deze pc zijn geïnstalleerd.',
    'builtinSkillDesc.hwp-document':
      'Schrijft een nieuw .hwp- of .hwpx-document vanaf nul: kiest de opbouw voor een rapport, plan, mededeling, officiële brief of notulen, schrijft in documentstijl en controleert het resultaat.',
    'builtinSkillDesc.hwp-exam-paper':
      'Schrijft een toets in de vorm die Koreaanse scholen inleveren: vult het geopende schoolsjabloon in of maakt een B4-blad in twee kolommen met een koptabel, punten en paginanummers.',
    'builtinSkillDesc.hwp-worksheet':
      'Maakt in een Hangul-document een formatieve toets, een werkblad of een korte quiz: vragen bij de leerdoelen, foute antwoorden die misvattingen zichtbaar maken, een A4-opmaak met naamregel en antwoordlijnen, en een antwoordpagina die elk fout antwoord uitlegt.',
    'builtinSkillDesc.school-documents':
      'Schrijft schooladministratieve documenten in een Hangul-document (concepten en officiële brieven, plannen, ouderbrieven, resultaatverslagen, notulen): vraagt naar de benodigde feiten, laat onbekende waarden staan als ○○, schrijft datums, tijden, bedragen en bijlagen volgens de officiële regels en controleert de berekeningen in de begroting.',
    'builtinSkillDesc.hwp-official-prose':
      'Schrijft en verbetert de stijl en schrijfwijze van Koreaanse officiële documenten (officiële brieven, concepten, mededelingen, interne rapporten) volgens het handboek van het Koreaanse ministerie van Binnenlandse Zaken en Veiligheid.',
    'builtinSkillDesc.hangeul-gosu':
      'Maakt Hangul-documenten (.hwpx) met een verzorgde opmaak: rapporten, plannen, officiële brieven, mededelingen, nieuwsbrieven en werkbladen. Vult ook ontvangen formulieren in en controleert formulering, cijfers en afdruk. Alles wat nodig is zit in de app, dus u hoeft niets anders te installeren.',
    'builtinSkillDesc.mindmap':
      'Bouwt een mindmap uit een onderwerp of materiaal: drie tot zeven evenwichtige hoofdtakken, korte titels met de details in notities en aan het eind een controle van de structuur.',
    'builtinSkillDesc.drawio-design':
      'Maakt bewerkbare .drawio-diagrammen in redactionele stijl (52 typen) met een 4px-raster, haakse verbindingen, sobere accentkleur (1–2 hoofdknooppunten), structuurcontrole en bronimport.',
    'builtinSkillDesc.diagram':
      'Tekent een duidelijk diagram: kiest het passende type, houdt één richting aan, korte labels en weinig kleuren, en controleert op overlappingen en losse vormen.',
    'builtinSkillDesc.whiteboard':
      'Ordent plaknotities, zones, kaarten, verbindingslijnen en tabellen op een whiteboard: plant een heldere indeling, korte labels en controleert op overlappingen.',
    'builtinSkillDesc.html-document':
      'Maakt een HTML-document dat prettig leest op het scherm en netjes afdrukt: legt eerst lezer, lengte en papier vast en controleert daarna de pagina’s en de inhoud.',
    'builtinSkillDesc.general-report':
      'Schrijft een helder rapport in vier stappen (afstemmen, structureren, schrijven, controleren) met conclusie voorop.',
    'builtinSkillDesc.project-proposal':
      'Stelt een projectvoorstel op met probleem, aanpak, reikwijdte, planning, risico’s en beslisvraag.',
    'builtinSkillDesc.public-notice':
      'Schrijft een duidelijke aankondiging met doelgroep, tijdstip, vereiste actie en contactgegevens direct bovenaan.',
    'builtinSkillDesc.presentation-deck':
      'Ontwerpt een presentatie voor weekrapport, voorstel, les of productoverzicht met heldere structuur.',
    'builtinSkillDesc.table-summary':
      'Zet losse notities om in een overzichtelijke vergelijkings- of samenvattingstabel met eenheden en kernpunt.',
  },
  ms: {
    'builtinSkillDesc.meeting-minutes':
      'Menyusun nota mesyuarat menjadi minit yang menunjukkan keputusan dan tindakan susulan.',
    'builtinSkillDesc.internal-comms':
      'Menulis pengumuman, buletin, laporan kemajuan, soalan lazim dan mesej dalaman lain.',
    'builtinSkillDesc.humanizer':
      'Mencari ungkapan yang berbunyi seperti ditulis AI dan menjadikannya semula jadi tanpa mengubah maksud.',
    'builtinSkillDesc.copy-editing':
      'Menyemak teks bahasa Inggeris yang sudah ditulis beberapa kali supaya lebih jelas dan ringkas.',
    'builtinSkillDesc.find-skills':
      'Hanya berfungsi dalam tetingkap ejen dan memerlukan internet untuk mencari kemahiran serta mencadangkan pemasangannya.',
    'builtinSkillDesc.administration-report':
      'Menyesuaikan laporan dengan garis panduan Kementerian Dalam Negeri dan Keselamatan Korea: ayat naratif, penomboran piawai, fon yang ada di mana-mana, jadual ringkas.',
    'builtinSkillDesc.administration-report-draft':
      'Menulis laporan pentadbiran dari awal mengikut format kementerian: bahagian, penomboran Ⅰ·1·가, ayat naratif, tajuk jadual dan fon yang tersedia.',
    'builtinSkillDesc.docx':
      'Hanya berfungsi dalam tetingkap ejen. Menjalankan skrip untuk mencipta, mengedit dan membaca fail .docx dalam folder projek. Python dan pakej yang digunakannya disertakan dalam aplikasi. Sesetengah langkah memerlukan program seperti LibreOffice atau pandoc dipasang pada PC ini.',
    'builtinSkillDesc.pptx':
      'Hanya berfungsi dalam tetingkap ejen. Menjalankan skrip untuk mencipta, mengedit dan membaca fail .pptx dalam folder projek. Python dan pakej yang digunakannya disertakan dalam aplikasi. Sesetengah langkah memerlukan program seperti LibreOffice atau Poppler dipasang pada PC ini.',
    'builtinSkillDesc.xlsx':
      'Hanya berfungsi dalam tetingkap ejen. Menjalankan skrip untuk mencipta dan mengedit fail .xlsx dalam folder projek serta mengira semula formulanya. Python dan pakej yang digunakannya disertakan dalam aplikasi. Sesetengah langkah memerlukan program seperti LibreOffice dipasang pada PC ini.',
    'builtinSkillDesc.pdf':
      'Hanya berfungsi dalam tetingkap ejen. Menjalankan skrip untuk membaca, menggabungkan dan memisahkan fail .pdf dalam folder projek serta mengisi borang. Python dan pakej yang digunakannya disertakan dalam aplikasi. Sesetengah langkah memerlukan program seperti Poppler atau qpdf dipasang pada PC ini.',
    'builtinSkillDesc.hwp-document':
      'Menulis dokumen .hwp atau .hwpx baharu dari awal: memilih susunan untuk laporan, rancangan, notis, surat rasmi atau minit mesyuarat, menulis dalam gaya dokumen, kemudian menyemak hasilnya.',
    'builtinSkillDesc.hwp-exam-paper':
      'Menulis kertas ujian dalam bentuk yang diserahkan sekolah Korea: mengisi borang sekolah yang dibuka, atau membina kertas B4 dua lajur dengan jadual kepala, markah dan nombor halaman.',
    'builtinSkillDesc.hwp-worksheet':
      'Membuat lembaran pentaksiran formatif, lembaran kerja atau kuiz dalam dokumen Hangul: soalan yang dikaitkan dengan objektif pembelajaran, pilihan salah yang mendedahkan salah faham, susun atur A4 dengan baris nama dan garisan jawapan, serta halaman skema jawapan yang menerangkan setiap pilihan yang salah.',
    'builtinSkillDesc.school-documents':
      'Menulis dokumen pentadbiran sekolah dalam dokumen Hangul (draf dan surat rasmi, rancangan, surat kepada ibu bapa, laporan hasil, minit mesyuarat): bertanya fakta yang diperlukan, membiarkan yang tidak diketahui sebagai ○○, menulis tarikh, masa, amaun dan lampiran mengikut peraturan rasmi serta menyemak kiraan belanjawan.',
    'builtinSkillDesc.hwp-official-prose':
      'Menulis dan memurnikan bahasa serta ejaan dokumen rasmi Korea (surat rasmi, draf, notis, laporan dalaman) mengikut buku panduan Kementerian Dalam Negeri dan Keselamatan Korea.',
    'builtinSkillDesc.hangeul-gosu':
      'Membuat dokumen Hangul (.hwpx) dengan susun atur yang kemas: laporan, rancangan, surat rasmi, notis, buletin dan lembaran kerja. Turut mengisi borang yang diterima serta menyemak ayat, angka dan cetakan. Semua yang diperlukan sudah ada dalam aplikasi, jadi tiada apa-apa lagi yang perlu dipasang.',
    'builtinSkillDesc.mindmap':
      'Membina peta minda daripada topik atau bahan: tiga hingga tujuh cabang utama yang seimbang, tajuk ringkas dengan butiran dalam nota, dan semakan struktur pada akhirnya.',
    'builtinSkillDesc.drawio-design':
      'Mencipta rajah .drawio asli boleh edit bergaya editorial dalam 52 jenis dengan grid 4px, penyambung ortogon, warna aksen terhad (1–2 nod tumpuan), semakan struktur dan import sumber.',
    'builtinSkillDesc.diagram':
      'Melukis rajah yang jelas: memilih jenis yang sesuai, mengekalkan satu arah aliran, label ringkas dan sedikit warna, kemudian menyemak pertindihan dan bentuk yang terlepas.',
    'builtinSkillDesc.whiteboard':
      'Menyusun nota lekat, zon, kad, penyambung dan jadual di papan putih: merancang susun atur yang jelas, label ringkas dan menyemak pertindihan.',
    'builtinSkillDesc.html-document':
      'Membuat dokumen HTML yang selesa dibaca pada skrin dan kemas apabila dicetak: menetapkan pembaca, panjang dan kertas dahulu, kemudian menyemak halaman dan kandungannya.',
    'builtinSkillDesc.general-report':
      'Menulis laporan kerja yang jelas dalam empat langkah (tanya, rangka, tulis, semak) dengan kesimpulan di awal.',
    'builtinSkillDesc.project-proposal':
      'Menyediakan cadangan projek merangkumi masalah, penyelesaian, skop, jadual, risiko dan permintaan keputusan.',
    'builtinSkillDesc.public-notice':
      'Menulis notis atau pengumuman jelas yang menonjolkan pihak terlibat, masa, tindakan diperlukan dan rujukan.',
    'builtinSkillDesc.presentation-deck':
      'Merancang dan membina dek pembentangan bagi laporan mingguan, cadangan, kuliah atau pengenalan produk.',
    'builtinSkillDesc.table-summary':
      'Menyusun nota mentah menjadi jadual perbandingan atau ringkasan yang kemas dengan unit jelas dan rumusan awal.',
  },
  he: {
    'builtinSkillDesc.meeting-minutes': 'הופך רשימות מפגישה לסיכום שמציג את ההחלטות ואת המשימות.',
    'builtinSkillDesc.internal-comms':
      'כותב הודעות, עלוני מידע, דיווחי התקדמות, שאלות נפוצות ושאר טקסטים פנימיים.',
    'builtinSkillDesc.humanizer':
      'מאתר ניסוחים שנשמעים כאילו AI כתב אותם והופך אותם לטבעיים בלי לשנות את התוכן.',
    'builtinSkillDesc.copy-editing':
      'עובר כמה פעמים על טקסט באנגלית שכבר נכתב והופך אותו לבהיר ולתמציתי יותר.',
    'builtinSkillDesc.find-skills':
      'פועל רק בחלון הסוכן ודורש אינטרנט כדי למצוא מיומנויות ולהציע להתקין אותן.',
    'builtinSkillDesc.administration-report':
      'מתאים דוח להנחיות משרד הפנים והביטחון של קוריאה: משפטים רצופים, מספור אחיד, גופנים זמינים בכל מחשב וטבלאות פשוטות.',
    'builtinSkillDesc.administration-report-draft':
      'כותב דוח מנהלי מאפס בפורמט של המשרד: סעיפים, מספור Ⅰ·1·가, משפטים רצופים, כותרות טבלאות וגופנים זמינים.',
    'builtinSkillDesc.docx':
      'פועל רק בחלון הסוכן. מריץ סקריפטים כדי ליצור, לערוך ולקרוא קובצי .docx בתיקיית הפרויקט. Python והחבילות שהוא משתמש בהן מגיעים עם האפליקציה. לחלק מהשלבים צריך שתוכנה כמו LibreOffice או pandoc תהיה מותקנת במחשב הזה.',
    'builtinSkillDesc.pptx':
      'פועל רק בחלון הסוכן. מריץ סקריפטים כדי ליצור, לערוך ולקרוא קובצי .pptx בתיקיית הפרויקט. Python והחבילות שהוא משתמש בהן מגיעים עם האפליקציה. לחלק מהשלבים צריך שתוכנה כמו LibreOffice או Poppler תהיה מותקנת במחשב הזה.',
    'builtinSkillDesc.xlsx':
      'פועל רק בחלון הסוכן. מריץ סקריפטים כדי ליצור ולערוך קובצי .xlsx בתיקיית הפרויקט ולחשב מחדש את הנוסחאות. Python והחבילות שהוא משתמש בהן מגיעים עם האפליקציה. לחלק מהשלבים צריך שתוכנה כמו LibreOffice תהיה מותקנת במחשב הזה.',
    'builtinSkillDesc.pdf':
      'פועל רק בחלון הסוכן. מריץ סקריפטים כדי לקרוא, למזג ולפצל קובצי .pdf בתיקיית הפרויקט ולמלא טפסים. Python והחבילות שהוא משתמש בהן מגיעים עם האפליקציה. לחלק מהשלבים צריך שתוכנה כמו Poppler או qpdf תהיה מותקנת במחשב הזה.',
    'builtinSkillDesc.hwp-document':
      'כותב מסמך .hwp או .hwpx חדש מאפס: בוחר מבנה לדוח, לתוכנית, להודעה, למכתב רשמי או לפרוטוקול, כותב בסגנון של מסמך ובודק את התוצאה.',
    'builtinSkillDesc.hwp-exam-paper':
      'כותב מבחן בצורה שבתי ספר בקוריאה מגישים: ממלא את תבנית בית הספר הפתוחה, או יוצר דף B4 בשני טורים עם טבלת כותרת, ניקוד ומספרי עמודים.',
    'builtinSkillDesc.hwp-worksheet':
      'יוצר במסמך האנגול מבדק מעצב, דף עבודה או בוחן קצר: שאלות הקשורות למטרות הלמידה, מסיחים שחושפים תפיסות שגויות, עימוד A4 עם שורה לשם וקווים לתשובות, ועמוד תשובות שמסביר למה כל מסיח שגוי.',
    'builtinSkillDesc.school-documents':
      'כותב במסמך האנגול מסמכים של מזכירות בית הספר (טיוטות ומכתבים רשמיים, תוכניות, מכתבים להורים, דוחות תוצאות, פרוטוקולים): שואל על העובדות הנדרשות, משאיר את מה שלא ידוע כ־○○, כותב תאריכים, שעות, סכומים ונספחים לפי הכללים הרשמיים ובודק את חישובי התקציב.',
    'builtinSkillDesc.hwp-official-prose':
      'כותב ומלטש את הלשון ואת כללי הכתיבה של מסמכים רשמיים קוריאניים (מכתבים רשמיים, טיוטות, הודעות, דוחות פנימיים) לפי המדריך של משרד הפנים והבטיחות של קוריאה.',
    'builtinSkillDesc.hangeul-gosu':
      'יוצר מסמכי האנגול (.hwpx) בעימוד מוקפד: דוחות, תוכניות, מכתבים רשמיים, הודעות, עלונים ודפי עבודה. ממלא גם טפסים שקיבלתם ובודק ניסוח, מספרים והדפסה. כל מה שנדרש כלול באפליקציה, כך שאין צורך להתקין דבר נוסף.',
    'builtinSkillDesc.mindmap':
      'בונה מפת חשיבה מנושא או מחומרים: שלושה עד שבעה ענפים ראשיים מאוזנים, כותרות קצרות עם הפירוט בהערות, ובדיקת המבנה בסוף.',
    'builtinSkillDesc.drawio-design':
      'יוצר תרשימי .drawio מקוריים הניתנים לעריכה בסגנון עריכתי (52 סוגים): רשת של 4px, קווים אורתוגונליים, צבע הדגשה מאופק (1–2 צמתים מרכזיים), בדיקת מבנה וייבוא ממקורות.',
    'builtinSkillDesc.diagram':
      'משרטט תרשים ברור: בוחר את הסוג המתאים, שומר על כיוון אחד, תוויות קצרות ומעט צבעים, ובודק חפיפות וצורות שאינן מחוברות.',
    'builtinSkillDesc.whiteboard':
      'מארגן פתקים דביקים, אזורים, כרטיסים, חיבורים וטבלאות על לוח לבן: מתכנן פריסה ברורה, שומר על תוויות קצרות ורווחים נקיים ובודק חפיפות.',
    'builtinSkillDesc.html-document':
      'יוצר מסמך HTML שנוח לקרוא על המסך ונקי בהדפסה: קובע קודם את הקורא, האורך והנייר, ואז בודק את העמודים והתוכן.',
    'builtinSkillDesc.general-report':
      'כותב דוח עבודה ברור בארבעה שלבים (בירור, מתווה, כתיבה, בדיקה) כשהמסקנה בראש והנתונים מבוססים.',
    'builtinSkillDesc.project-proposal':
      'מנסח הצעת פרויקט הכוללת בעיה, פתרון, היקף, לוח זמנים, סיכונים ובקשת החלטה ברורה.',
    'builtinSkillDesc.public-notice':
      'כותב הודעה או עדכון ברור המדגיש מיד מי מושפע, מתי זה קורה, מה נדרש לעשות ופרטי קשר.',
    'builtinSkillDesc.presentation-deck':
      'מתכנן ובונה מצגת לארבע מטרות (דוח שבועי, הצעה, הרצאה, סקירת מוצר) בהיררכיה נקייה ועם הערות דובר.',
    'builtinSkillDesc.table-summary':
      'הופך רשימות מפוזרות לטבלת השוואה או סיכום ברורה עם יחידות מידה ותקציר ממוקד בראשה.',
  },
  hi: {
    'builtinSkillDesc.meeting-minutes':
      'बैठक के नोट्स को ऐसे कार्यवृत्त में बदलता है जिसमें निर्णय और करने के काम साफ़ दिखें।',
    'builtinSkillDesc.internal-comms':
      'सूचनाएँ, न्यूज़लेटर, प्रगति रिपोर्ट, सामान्य प्रश्न और दूसरे आंतरिक संदेश लिखता है।',
    'builtinSkillDesc.humanizer':
      'AI के लिखे जैसे लगने वाले वाक्यांश ढूँढता है और अर्थ बदले बिना उन्हें स्वाभाविक बनाता है।',
    'builtinSkillDesc.copy-editing':
      'पहले से लिखे अंग्रेज़ी पाठ को कई बार जाँचकर उसे ज़्यादा साफ़ और संक्षिप्त बनाता है।',
    'builtinSkillDesc.find-skills':
      'केवल एजेंट विंडो में काम करता है और कौशल खोजने व उन्हें इंस्टॉल करने का सुझाव देने के लिए इंटरनेट चाहिए।',
    'builtinSkillDesc.administration-report':
      'रिपोर्ट को कोरिया के आंतरिक एवं सुरक्षा मंत्रालय के दिशानिर्देश के अनुसार ढालता है: वर्णनात्मक वाक्य, मानक क्रमांकन, हर जगह उपलब्ध फ़ॉन्ट, सरल तालिकाएँ।',
    'builtinSkillDesc.administration-report-draft':
      'मंत्रालय के प्रारूप में प्रशासनिक रिपोर्ट शुरू से लिखता है: अनुभाग, Ⅰ·1·가 क्रमांकन, वर्णनात्मक वाक्य, तालिका शीर्षक और उपलब्ध फ़ॉन्ट।',
    'builtinSkillDesc.docx':
      'केवल एजेंट विंडो में काम करता है। स्क्रिप्ट चलाकर प्रोजेक्ट फ़ोल्डर में .docx फ़ाइलें बनाता, संपादित करता और पढ़ता है। Python और उसके पैकेज ऐप के साथ आते हैं। कुछ चरणों के लिए इस PC पर LibreOffice या pandoc जैसा प्रोग्राम इंस्टॉल होना चाहिए।',
    'builtinSkillDesc.pptx':
      'केवल एजेंट विंडो में काम करता है। स्क्रिप्ट चलाकर प्रोजेक्ट फ़ोल्डर में .pptx फ़ाइलें बनाता, संपादित करता और पढ़ता है। Python और उसके पैकेज ऐप के साथ आते हैं। कुछ चरणों के लिए इस PC पर LibreOffice या Poppler जैसा प्रोग्राम इंस्टॉल होना चाहिए।',
    'builtinSkillDesc.xlsx':
      'केवल एजेंट विंडो में काम करता है। स्क्रिप्ट चलाकर प्रोजेक्ट फ़ोल्डर में .xlsx फ़ाइलें बनाता और संपादित करता है और उनके फ़ॉर्मूले दोबारा गिनता है। Python और उसके पैकेज ऐप के साथ आते हैं। कुछ चरणों के लिए इस PC पर LibreOffice जैसा प्रोग्राम इंस्टॉल होना चाहिए।',
    'builtinSkillDesc.pdf':
      'केवल एजेंट विंडो में काम करता है। स्क्रिप्ट चलाकर प्रोजेक्ट फ़ोल्डर की .pdf फ़ाइलें पढ़ता, जोड़ता और बाँटता है और फ़ॉर्म भरता है। Python और उसके पैकेज ऐप के साथ आते हैं। कुछ चरणों के लिए इस PC पर Poppler या qpdf जैसा प्रोग्राम इंस्टॉल होना चाहिए।',
    'builtinSkillDesc.hwp-document':
      'नया .hwp या .hwpx दस्तावेज़ शुरू से लिखता है: रिपोर्ट, योजना, सूचना, सरकारी पत्र या बैठक के कार्यवृत्त के लिए ढाँचा चुनता है, दस्तावेज़ की शैली में लिखता है और अंत में जाँच करता है।',
    'builtinSkillDesc.hwp-exam-paper':
      'कोरियाई स्कूलों द्वारा जमा किए जाने वाले मूल प्रारूप में प्रश्नपत्र लिखता है: खुले हुए स्कूल फ़ॉर्म को भरता है, या शीर्ष तालिका, अंकों और पृष्ठ संख्याओं वाला दो कॉलम का B4 पत्र बनाता है।',
    'builtinSkillDesc.hwp-worksheet':
      'हांगुल दस्तावेज़ में रचनात्मक आकलन पत्र, वर्कशीट या छोटी क्विज़ बनाता है: सीखने के उद्देश्यों से जुड़े प्रश्न, ग़लत समझ को उजागर करने वाले ग़लत विकल्प, नाम की पंक्ति और उत्तर रेखाओं वाला A4 लेआउट, और हर ग़लत विकल्प का कारण बताने वाला उत्तर पृष्ठ।',
    'builtinSkillDesc.school-documents':
      'स्कूल कार्यालय के दस्तावेज़ हांगुल दस्तावेज़ में लिखता है (मसौदे और आधिकारिक पत्र, योजनाएँ, अभिभावकों को पत्र, परिणाम रिपोर्ट, बैठक कार्यवृत्त): ज़रूरी तथ्य पूछता है, अज्ञात मानों को ○○ छोड़ता है, तारीख़, समय, राशि और संलग्नक आधिकारिक नियमों के अनुसार लिखता है और बजट तालिका की गणना जाँचता है।',
    'builtinSkillDesc.hwp-official-prose':
      'कोरिया के गृह और सुरक्षा मंत्रालय की पुस्तिका के अनुसार कोरियाई सरकारी दस्तावेज़ों (आधिकारिक पत्र, मसौदे, सूचनाएँ, आंतरिक रिपोर्ट) की भाषा और लेखन-शैली लिखता और सँवारता है।',
    'builtinSkillDesc.hangeul-gosu':
      'रिपोर्ट, योजना, आधिकारिक पत्र, सूचना, न्यूज़लेटर और वर्कशीट जैसे हांगुल (.hwpx) दस्तावेज़ सुघड़ लेआउट के साथ बनाता है। मिले हुए फ़ॉर्म भरता है और भाषा, संख्याओं और छपाई की जाँच करता है। ज़रूरी सब कुछ ऐप के साथ आता है, इसलिए अलग से कुछ इंस्टॉल नहीं करना पड़ता।',
    'builtinSkillDesc.mindmap':
      'किसी विषय या सामग्री से माइंड मैप बनाता है: तीन से सात संतुलित मुख्य शाखाएँ, छोटे शीर्षक और ब्योरा नोट में, और अंत में ढाँचे की जाँच।',
    'builtinSkillDesc.drawio-design':
      '52 प्रकारों में संपादकीय शैली के मूल और संपादन-योग्य .drawio आरेख बनाता है: 4px ग्रिड, समकोण संयोजक, सीमित एक्सेंट रंग (1–2 मुख्य नोड), संरचना जाँच और स्रोत आयात।',
    'builtinSkillDesc.diagram':
      'साफ़ आरेख बनाता है: सही प्रकार चुनता है, प्रवाह एक ही दिशा में, लेबल छोटे और रंग कम रखता है, और ओवरलैप व बिना जुड़ी आकृतियों की जाँच करता है।',
    'builtinSkillDesc.whiteboard':
      'व्हाइटबोर्ड पर स्टिकी नोट्स, ज़ोन, कार्ड, कनेक्टर और तालिकाएँ व्यवस्थित करता है: स्पष्ट लेआउट बनाता है, लेबल छोटे रखता है और अंत में ओवरलैप जाँचता है।',
    'builtinSkillDesc.html-document':
      'ऐसा HTML दस्तावेज़ बनाता है जो स्क्रीन पर पढ़ने में अच्छा और छपने पर साफ़ हो: पहले पाठक, लंबाई और काग़ज़ तय करता है, फिर पृष्ठों और सामग्री की जाँच करता है।',
    'builtinSkillDesc.general-report':
      'चार चरणों (पूछें, रूपरेखा, लेखन, जाँच) में निष्कर्ष-प्रमुख और तथ्यों पर आधारित स्पष्ट कार्य रिपोर्ट लिखता है।',
    'builtinSkillDesc.project-proposal':
      'समस्या, समाधान, दायरा, समय-सीमा, जोखिम और निर्णय अनुरोध सहित संरचित परियोजना प्रस्ताव तैयार करता है।',
    'builtinSkillDesc.public-notice':
      'स्पष्ट सूचना या घोषणा लिखता है जिसमें प्रभावित लोग, समय, आवश्यक कार्रवाई और संपर्क विवरण सबसे ऊपर हों।',
    'builtinSkillDesc.presentation-deck':
      'साप्ताहिक रिपोर्ट, प्रस्ताव, व्याख्यान या उत्पाद परिचय के चार ढाँचों के अनुसार संतुलित स्लाइड डेक बनाता है।',
    'builtinSkillDesc.table-summary':
      'बिखरे नोट्स को स्पष्ट इकाइयों, सुसंगत प्रारूप और संक्षिप्त निष्कर्ष वाली तुलना या सारांश तालिका में बदलता है।',
  },
  'zh-TW': {
    'builtinSkillDesc.meeting-minutes': '把會議筆記整理成列明決議事項和待辦事項的會議紀錄。',
    'builtinSkillDesc.internal-comms': '撰寫公告、內部電子報、進度報告、常見問題等組織內部的文字。',
    'builtinSkillDesc.humanizer': '找出文字中帶有 AI 痕跡的說法，在不改變內容的前提下改得更自然。',
    'builtinSkillDesc.copy-editing': '把已經寫好的英文文字逐次檢查，改得更清楚、更簡潔。',
    'builtinSkillDesc.find-skills':
      '僅能在代理程式視窗中使用，需要連網，用來尋找所需技能並建議安裝。',
    'builtinSkillDesc.administration-report':
      '依照韓國行政安全部的指南整理報告：敘述式語句、標準編號、通用字體、簡潔的表格。',
    'builtinSkillDesc.administration-report-draft':
      '依行政安全部格式從頭撰寫行政文書：章節結構、Ⅰ·1·가 編號、敘述式語句、表題與通用字體。',
    'builtinSkillDesc.docx':
      '僅能在代理程式視窗中使用。執行指令碼，在專案資料夾中建立、修改和讀取 .docx 檔案。Python 及其使用的套件已隨應用程式附帶。部分步驟需要這台電腦上安裝 LibreOffice、pandoc 等程式。',
    'builtinSkillDesc.pptx':
      '僅能在代理程式視窗中使用。執行指令碼，在專案資料夾中建立、修改和讀取 .pptx 檔案。Python 及其使用的套件已隨應用程式附帶。部分步驟需要這台電腦上安裝 LibreOffice、Poppler 等程式。',
    'builtinSkillDesc.xlsx':
      '僅能在代理程式視窗中使用。執行指令碼，在專案資料夾中建立和修改 .xlsx 檔案，並重新計算公式。Python 及其使用的套件已隨應用程式附帶。部分步驟需要這台電腦上安裝 LibreOffice 等程式。',
    'builtinSkillDesc.pdf':
      '僅能在代理程式視窗中使用。執行指令碼，在專案資料夾中讀取、合併和分割 .pdf 檔案，並填寫表單。Python 及其使用的套件已隨應用程式附帶。部分步驟需要這台電腦上安裝 Poppler、qpdf 等程式。',
    'builtinSkillDesc.hwp-document':
      '從頭撰寫 .hwp、.hwpx 文件：依報告、計畫、通知、公文、會議紀錄選定架構，用公文語體撰寫，最後進行檢查。',
    'builtinSkillDesc.hwp-exam-paper':
      '依韓國學校繳交的原稿格式出試卷：填寫已開啟的學校試卷範本，或新建 B4 雙欄試卷，附表頭、配分與頁碼。',
    'builtinSkillDesc.hwp-worksheet':
      '用韓文文件製作形成性評量卷、學習單和小測驗：每道題對應一個學習目標，錯誤選項反映常見迷思，A4 版面附姓名欄與作答線，最後一頁附答案並說明每個錯誤選項錯在哪裡。',
    'builtinSkillDesc.school-documents':
      '用韓文文件撰寫學校行政文書：簽呈與公文、計畫書、家長通知書、成果報告、會議紀錄等。詢問所需事實，未知內容留作 ○○，依規定書寫日期、時間、金額與附件，並核對預算表的計算。',
    'builtinSkillDesc.hwp-official-prose':
      '依照韓國行政安全部《行政業務運營手冊》撰寫並潤飾公文、簽呈、通知與內部報告的文句和書寫規範。',
    'builtinSkillDesc.hangeul-gosu':
      '製作版面講究的韓文（.hwpx）文件：報告、計畫書、公文、通知、簡報刊物、學習單等；也能填寫收到的表格，並檢查文句、數字與列印效果。所需程式已隨本應用程式附帶，不必另外安裝。',
    'builtinSkillDesc.mindmap':
      '根據主題或資料製作心智圖：均衡地設 3 到 7 個主分支，標題簡短、說明放在備註裡，最後檢查架構。',
    'builtinSkillDesc.drawio-design':
      '繪製編輯級原生 .drawio 圖表（52 種類型）：採用 4px 網格、正交連線與克制配色（1~2 個重點節點），支援結構檢查和多種來源格式匯入。',
    'builtinSkillDesc.diagram':
      '繪製清楚易讀的圖表：選對圖表類型，流向保持同一方向，文字簡短、顏色少用，並檢查重疊和孤立的圖形。',
    'builtinSkillDesc.whiteboard':
      '在白板上整理便利貼、區域、卡片、連線與表格：先規劃版面再一次建立，保持留白清楚、文字簡短，最後檢查重疊。',
    'builtinSkillDesc.html-document':
      '製作在螢幕上好讀、列印也整潔的 HTML 文件：先確定讀者、篇幅和紙張，再檢查分頁和內容。',
    'builtinSkillDesc.general-report':
      '依「先釐清、再列綱、後撰寫、最後檢查」四步驟撰寫結構清楚的通用報告，結論先行並核對來源。',
    'builtinSkillDesc.project-proposal':
      '撰寫涵蓋問題背景、解決方案、範圍界線、時程、風險與決策請求的完整專案提案與企劃書。',
    'builtinSkillDesc.public-notice':
      '撰寫清楚明確的公告與通知，在開頭突出對象、時間、影響範圍、所需操作與聯絡方式。',
    'builtinSkillDesc.presentation-deck':
      '依週報、提案、講義或產品介紹四種目標架構規劃簡報，控制單頁資訊量並支援講者備忘稿。',
    'builtinSkillDesc.table-summary':
      '將零散筆記或比較資料整理為具備單位表頭、統一格式與核心摘要的清晰比較與彙整表。',
  },
  vi: {
    'builtinSkillDesc.meeting-minutes':
      'Biến ghi chú cuộc họp thành biên bản nêu rõ các quyết định và việc cần làm.',
    'builtinSkillDesc.internal-comms':
      'Viết thông báo, bản tin, báo cáo tiến độ, câu hỏi thường gặp và các văn bản nội bộ khác.',
    'builtinSkillDesc.humanizer':
      'Tìm những cách diễn đạt nghe như AI viết và sửa cho tự nhiên mà không đổi nội dung.',
    'builtinSkillDesc.copy-editing':
      'Rà lại nhiều lượt một văn bản tiếng Anh đã viết để nó rõ ràng và gọn hơn.',
    'builtinSkillDesc.find-skills':
      'Chỉ dùng được trong cửa sổ tác tử và cần internet để tìm kỹ năng và đề xuất cài đặt.',
    'builtinSkillDesc.administration-report':
      'Đưa báo cáo về đúng hướng dẫn của Bộ Nội vụ và An toàn Hàn Quốc: câu diễn đạt, đánh số chuẩn, phông chữ mở được mọi nơi, bảng đơn giản.',
    'builtinSkillDesc.administration-report-draft':
      'Viết báo cáo hành chính từ đầu theo định dạng của bộ: các phần, đánh số Ⅰ·1·가, câu diễn đạt, tiêu đề bảng và phông chữ phổ dụng.',
    'builtinSkillDesc.docx':
      'Chỉ dùng được trong cửa sổ tác tử. Chạy tập lệnh để tạo, sửa và đọc tệp .docx trong thư mục dự án. Python và các gói nó dùng đã có sẵn trong ứng dụng. Một số bước cần PC này cài sẵn chương trình như LibreOffice hoặc pandoc.',
    'builtinSkillDesc.pptx':
      'Chỉ dùng được trong cửa sổ tác tử. Chạy tập lệnh để tạo, sửa và đọc tệp .pptx trong thư mục dự án. Python và các gói nó dùng đã có sẵn trong ứng dụng. Một số bước cần PC này cài sẵn chương trình như LibreOffice hoặc Poppler.',
    'builtinSkillDesc.xlsx':
      'Chỉ dùng được trong cửa sổ tác tử. Chạy tập lệnh để tạo và sửa tệp .xlsx trong thư mục dự án và tính lại công thức. Python và các gói nó dùng đã có sẵn trong ứng dụng. Một số bước cần PC này cài sẵn chương trình như LibreOffice.',
    'builtinSkillDesc.pdf':
      'Chỉ dùng được trong cửa sổ tác tử. Chạy tập lệnh để đọc, gộp và tách tệp .pdf trong thư mục dự án và điền biểu mẫu. Python và các gói nó dùng đã có sẵn trong ứng dụng. Một số bước cần PC này cài sẵn chương trình như Poppler hoặc qpdf.',
    'builtinSkillDesc.hwp-document':
      'Viết mới tài liệu .hwp hoặc .hwpx từ đầu: chọn bố cục cho báo cáo, kế hoạch, thông báo, công văn hoặc biên bản họp, viết theo văn phong tài liệu rồi kiểm tra kết quả.',
    'builtinSkillDesc.hwp-exam-paper':
      'Soạn đề kiểm tra theo mẫu bản gốc mà các trường Hàn Quốc nộp: điền vào mẫu đề của trường đang mở, hoặc tạo tờ B4 hai cột có bảng đầu đề, điểm số và số trang.',
    'builtinSkillDesc.hwp-worksheet':
      'Tạo phiếu đánh giá thường xuyên, phiếu học tập hoặc bài kiểm tra ngắn trong tài liệu Hangul: câu hỏi gắn với mục tiêu học tập, phương án sai cho thấy những hiểu lầm thường gặp, bố cục A4 có dòng ghi tên và dòng trả lời, cùng trang đáp án giải thích vì sao từng phương án sai.',
    'builtinSkillDesc.school-documents':
      'Soạn văn bản hành chính của trường học trong tài liệu Hangul (tờ trình và công văn, kế hoạch, thư gửi phụ huynh, báo cáo kết quả, biên bản họp): hỏi các dữ kiện cần thiết, để trống giá trị chưa biết bằng ○○, ghi ngày, giờ, số tiền và tài liệu đính kèm theo quy định chính thức và kiểm tra phép tính trong bảng dự toán.',
    'builtinSkillDesc.hwp-official-prose':
      'Viết và trau chuốt câu chữ, cách trình bày của văn bản hành chính Hàn Quốc (công văn, dự thảo, thông báo, báo cáo nội bộ) theo sổ tay của Bộ Nội vụ và An toàn Hàn Quốc.',
    'builtinSkillDesc.hangeul-gosu':
      'Tạo tài liệu Hangul (.hwpx) với bố cục chỉn chu: báo cáo, kế hoạch, công văn, thông báo, bản tin và phiếu học tập. Điền vào biểu mẫu bạn nhận được và kiểm tra câu chữ, số liệu, bản in. Mọi thứ cần thiết đã có sẵn trong ứng dụng nên không phải cài thêm gì.',
    'builtinSkillDesc.mindmap':
      'Dựng sơ đồ tư duy từ một chủ đề hoặc tài liệu: ba đến bảy nhánh chính cân đối, tiêu đề ngắn với chi tiết đặt trong ghi chú, và kiểm tra cấu trúc ở cuối.',
    'builtinSkillDesc.drawio-design':
      'Vẽ sơ đồ .drawio gốc có thể chỉnh sửa theo phong cách biên tập (52 loại): lưới 4px, đường nối vuông góc, màu nhấn tiết chế (1–2 nút trọng tâm), kiểm tra cấu trúc và nhập nguồn.',
    'builtinSkillDesc.diagram':
      'Vẽ sơ đồ rõ ràng: chọn loại phù hợp, giữ một hướng đi, nhãn ngắn và ít màu, rồi kiểm tra chồng lấn và hình rời rạc.',
    'builtinSkillDesc.whiteboard':
      'Sắp xếp giấy nhớ, khu vực, thẻ, đường nối và bảng trên bảng trắng: bố cục rõ ràng, nhãn ngắn gọn, khoảng trống thoáng và kiểm tra chồng lấn.',
    'builtinSkillDesc.html-document':
      'Tạo tài liệu HTML dễ đọc trên màn hình và gọn gàng khi in: xác định người đọc, độ dài và khổ giấy trước, rồi kiểm tra các trang và nội dung.',
    'builtinSkillDesc.general-report':
      'Viết báo cáo công việc rõ ràng theo bốn bước (hỏi rõ, lập dàn ý, viết, kiểm tra) với kết luận đặt đầu tiên.',
    'builtinSkillDesc.project-proposal':
      'Soạn đề xuất dự án đầy đủ vấn đề, giải pháp, phạm vi, tiến độ, rủi ro và đề nghị phê duyệt.',
    'builtinSkillDesc.public-notice':
      'Viết thông báo rõ ràng nêu bật ngay đầu bài đối tượng ảnh hưởng, thời gian, hành động cần làm và liên hệ.',
    'builtinSkillDesc.presentation-deck':
      'Lập cấu trúc và tạo bài thuyết trình theo bốn mục tiêu (báo cáo tuần, đề xuất, bài giảng, giới thiệu sản phẩm).',
    'builtinSkillDesc.table-summary':
      'Chuyển ghi chú rời rạc thành bảng so sánh hoặc tóm tắt rõ đơn vị, nhất quán định dạng kèm tóm lược ngắn.',
  },
  tr: {
    'builtinSkillDesc.meeting-minutes':
      'Toplantı notlarını, kararları ve yapılacakları gösteren bir tutanağa dönüştürür.',
    'builtinSkillDesc.internal-comms':
      'Duyurular, bültenler, ilerleme raporları, SSS ve diğer kurum içi yazıları yazar.',
    'builtinSkillDesc.humanizer':
      'Metinde AI tarafından yazılmış gibi duran ifadeleri bulur ve içeriğini değiştirmeden doğal hale getirir.',
    'builtinSkillDesc.copy-editing':
      'Zaten yazılmış İngilizce metni birkaç kez gözden geçirip daha açık ve daha kısa hale getirir.',
    'builtinSkillDesc.find-skills':
      'Yalnızca ajan penceresinde çalışır ve beceri bulup yüklemeyi önermek için internet bağlantısı gerektirir.',
    'builtinSkillDesc.administration-report':
      'Bir raporu İçişleri ve Güvenlik Bakanlığı kılavuzuna uydurur: düz anlatım, standart numaralandırma, her yerde açılan yazı tipleri, sade tablolar.',
    'builtinSkillDesc.administration-report-draft':
      'Bakanlık biçiminde sıfırdan bir idari rapor yazar: bölümler, Ⅰ·1·가 numaralandırması, düz anlatım, tablo başlıkları ve uyumlu yazı tipleri.',
    'builtinSkillDesc.docx':
      'Yalnızca ajan penceresinde çalışır. Proje klasöründeki .docx dosyalarını oluşturmak, düzenlemek ve okumak için betik çalıştırır. Python ve kullandığı paketler uygulamayla birlikte gelir. Bazı adımlar için bu bilgisayarda LibreOffice veya pandoc gibi bir program kurulu olmalıdır.',
    'builtinSkillDesc.pptx':
      'Yalnızca ajan penceresinde çalışır. Proje klasöründeki .pptx dosyalarını oluşturmak, düzenlemek ve okumak için betik çalıştırır. Python ve kullandığı paketler uygulamayla birlikte gelir. Bazı adımlar için bu bilgisayarda LibreOffice veya Poppler gibi bir program kurulu olmalıdır.',
    'builtinSkillDesc.xlsx':
      'Yalnızca ajan penceresinde çalışır. Proje klasöründeki .xlsx dosyalarını oluşturmak ve düzenlemek, formüllerini yeniden hesaplamak için betik çalıştırır. Python ve kullandığı paketler uygulamayla birlikte gelir. Bazı adımlar için bu bilgisayarda LibreOffice gibi bir program kurulu olmalıdır.',
    'builtinSkillDesc.pdf':
      'Yalnızca ajan penceresinde çalışır. Proje klasöründeki .pdf dosyalarını okumak, birleştirmek ve bölmek, formları doldurmak için betik çalıştırır. Python ve kullandığı paketler uygulamayla birlikte gelir. Bazı adımlar için bu bilgisayarda Poppler veya qpdf gibi bir program kurulu olmalıdır.',
    'builtinSkillDesc.hwp-document':
      'Yeni bir .hwp veya .hwpx belgesini sıfırdan yazar: rapor, plan, duyuru, resmî yazı veya tutanak için bölümleri seçer, belge üslubuyla yazar ve sonunda denetler.',
    'builtinSkillDesc.hwp-exam-paper':
      'Kore okullarının teslim ettiği biçimde bir sınav kâğıdı yazar: açık olan okul şablonunu doldurur ya da başlık tablosu, puanlar ve sayfa numaraları olan iki sütunlu bir B4 kâğıdı oluşturur.',
    'builtinSkillDesc.hwp-worksheet':
      'Hangul belgesi olarak biçimlendirici değerlendirme kâğıdı, çalışma yaprağı veya kısa sınav hazırlar: öğrenme hedeflerine bağlı sorular, kavram yanılgılarını ortaya koyan yanlış seçenekler, ad satırı ve cevap çizgileri olan A4 düzeni ve her yanlış seçeneğin neden yanlış olduğunu açıklayan cevap sayfası.',
    'builtinSkillDesc.school-documents':
      'Okul yönetim belgelerini Hangul belgesi olarak yazar (onay taslakları ve resmî yazılar, planlar, velilere mektuplar, sonuç raporları, toplantı tutanakları): gereken bilgileri sorar, bilinmeyenleri ○○ olarak bırakır, tarih, saat, tutar ve ekleri resmî kurallara göre yazar ve bütçe tablosunun hesaplarını denetler.',
    'builtinSkillDesc.hwp-official-prose':
      'Kore İçişleri ve Güvenlik Bakanlığı el kitabına göre Kore resmî belgelerinin (resmî yazılar, taslaklar, duyurular, iç raporlar) dilini ve yazımını yazar ve düzeltir.',
    'builtinSkillDesc.hangeul-gosu':
      'Raporlar, planlar, resmî yazılar, duyurular, bültenler ve çalışma kâğıtları gibi Hangul (.hwpx) belgelerini özenli bir düzenle hazırlar. Aldığınız formları doldurur; ifadeleri, sayıları ve baskıyı denetler. Gereken her şey uygulamayla gelir, ayrıca bir şey kurmanız gerekmez.',
    'builtinSkillDesc.mindmap':
      'Bir konudan veya malzemeden zihin haritası kurar: üç ila yedi dengeli ana dal, ayrıntısı notlarda duran kısa başlıklar ve sonunda yapı denetimi.',
    'builtinSkillDesc.drawio-design':
      '52 türde editöryal, doğrudan düzenlenebilir .drawio diyagramları oluşturur: 4px ızgara, dik açılı bağlantılar, ölçülü vurgu rengi (1–2 odak düğümü), yapı denetimi ve kaynak içe aktarma.',
    'builtinSkillDesc.diagram':
      'Anlaşılır bir diyagram çizer: uygun türü seçer, tek yönü, kısa etiketleri ve az rengi korur, çakışmaları ve bağlantısız şekilleri denetler.',
    'builtinSkillDesc.whiteboard':
      'Beyaz tahtada yapışkan notları, bölgeleri, kartları, bağlantıları ve tabloları düzenler: net bir yerleşim kurar, etiketleri kısa tutar ve çakışmaları denetler.',
    'builtinSkillDesc.html-document':
      'Ekranda rahat okunan ve temiz basılan bir HTML belgesi hazırlar: önce okuru, uzunluğu ve kâğıdı belirler, sonra sayfaları ve içeriği denetler.',
    'builtinSkillDesc.general-report':
      'Dört adımda (netleştir, taslak çıkar, yaz, denetle) sonucu başa alan, kanıta dayalı net bir iş raporu yazar.',
    'builtinSkillDesc.project-proposal':
      'Sorun, çözüm, kapsam, zaman planı, riskler ve karar talebini içeren düzenli bir proje önerisi hazırlar.',
    'builtinSkillDesc.public-notice':
      'Kimlerin etkilendiğini, zamanı, gereken adımları ve iletişimi en üstte vurgulayan net bir duyuru yazar.',
    'builtinSkillDesc.presentation-deck':
      'Haftalık rapor, öneri, ders veya ürün tanıtımı için temiz hiyerarşili sunum destesi planlar ve oluşturur.',
    'builtinSkillDesc.table-summary':
      'Dağınık notları açık birimli, düzenli biçimli ve kısa özetli bir karşılaştırma veya özet tablosuna dönüştürür.',
  },
})

export type BuiltinSkillStringKey = keyof typeof zh

/** `builtinSkillText(lang, key)`: one built-in skill string in that language */
export const builtinSkillText: (lang: Lang, key: BuiltinSkillStringKey) => string =
  createI18n(BUILTIN_SKILL_STRINGS)

/** One-line description of a built-in skill in `lang` (key `builtinSkillDesc.<name>`) */
export function builtinSkillDesc(lang: Lang, name: BuiltinSkillName): string {
  return builtinSkillText(lang, `builtinSkillDesc.${name}`)
}

/** Narrows a skill name read from disk or settings to a built-in skill name */
export function isBuiltinSkillName(name: string): name is BuiltinSkillName {
  return (BUILTIN_SKILL_NAMES as readonly string[]).includes(name)
}
