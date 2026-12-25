# IeumOffice Privacy

Last updated: December 23, 2026

IeumOffice opens, edits and saves documents on your own PC. The project runs
no server of its own: nothing is sent to IeumOffice or to its maintainers, and
the app has no usage analytics or telemetry.

Data leaves your PC only in the situations listed below, and each time it goes
directly from your PC to the service named there. This page describes what the
app does; what each of those services does with what it receives is governed
by that service's own terms and by your account settings there.

## What leaves your PC

| When                                                                                                                                                                                             | What is sent                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Where it goes                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| You use AI with a connected Claude or Codex subscription (the default)                                                                                                                           | What you typed, the document content the request works on, the files and images you attached, the conversation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | **Anthropic** (Claude) or **OpenAI** (Codex), under your own account. The app hands the request to the Claude Code or Codex program installed on your PC, and that program sends it with the login you made there                                                                                                                                                 |
| You use AI (the AI panel or **Agent Mode**) with a connected **Google Antigravity** subscription (Settings → AI → Antigravity, decision 0170)                                                    | What you typed, the open document content or project files the session accesses, attached files and images, and the conversation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | **Google** (Antigravity), under your own Google account via the official unmodified `agy acp` CLI installed on your PC. Under Google terms, its employees and contractors may review what is sent, and Google may use it to improve its products and machine-learning technologies (changeable in Antigravity settings). Confidential material should not be sent |
| You use the AI panel with a connected **GitHub Copilot** plan that you picked yourself (Settings → AI → GitHub Copilot, on trial, decision 0267)                                                 | What you typed, the open document content the AI reads, attached files and images, and the conversation. Documents opened from Google Drive are not sent                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | **GitHub** (Copilot) and the model provider it uses, under your own GitHub account via the official unmodified `copilot` CLI installed on your PC. On individual plans GitHub may use what is sent to train models unless you turn that off in your GitHub settings. Confidential material should not be sent                                                     |
| You use AI with **ChatGPT connected in the app** (Settings → AI → ChatGPT, no program installed)                                                                                                 | What you typed, the document content the request works on, the files and images you attached, the conversation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | **OpenAI** (ChatGPT), under your own account and plan. The app sends the request itself, from your PC straight to `api.openai.com`, with the sign-in OpenAI gave this app. Signing in opens OpenAI's page in your browser; the app never sees your password                                                                                                       |
| You use AI with an API-key provider you set up under Settings → AI → Advanced, or a local AI server you added under Settings → AI → Local AI                                                     | The same content. The Local AI card reads the server's model list and tests the model without sending document content; a chat sends the document content and conversation like any other AI request. With an Anthropic key, requests to Anthropic's own address ask it to keep the conversation's opening in its prompt cache, so the next turn is cheaper (Anthropic keeps a cached prefix for a few minutes, for your organization only)                                                                                                                                                                                                                                                                                                                                                                                                     | The company, or your own server, whose key or address you entered. A local AI server is the address you chose on your PC or network; IeumOffice does not operate it and does not send it anywhere else                                                                                                                                                            |
| You send a message in the AI panel of the image editor                                                                                                                                           | Besides the message: a copy of the open picture as it is at that moment, shrunk to about 1.1 megapixels and without camera and place data, the picture's size, and the texts and shapes you put on it. No copy is sent when the chosen model cannot read pictures                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Wherever the AI you chose runs (the rows above)                                                                                                                                                                                                                                                                                                                   |
| You use AI beside a voice note, attach one in another AI panel, or Home's Ask AI finds and reads one among your files                                                                            | Besides the message: the length of the note, the speaker names you see, how many paragraphs and about how many characters there are, how many marks and memos, and how far it is written down; and, when the AI reads the note, its text, the times, your marks and memos, and where the recording was interrupted. A note that is attached or found gives only that text, besides its name and place in the file lists described below. Never the sound, and nothing about how a voice sounds                                                                                                                                                                                                                                                                                                                                                  | Wherever the AI you chose runs (the rows above)                                                                                                                                                                                                                                                                                                                   |
| You use AI with a free connection (Settings → AI → Use for free)                                                                                                                                 | The same content                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | **OpenRouter**, which passes it to the company that runs the free model, or **Google** (Gemini). On free plans these companies may use what you send to improve their AI                                                                                                                                                                                          |
| You press Connect in browser on the OpenRouter card                                                                                                                                              | Your browser opens OpenRouter's sign-in page. After you allow access, the app sends OpenRouter the one-time code it got back, to receive a key                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | **OpenRouter**. The app also asks OpenRouter for its list of free models (no key) and, while connected, how many free requests are left today (with your key)                                                                                                                                                                                                     |
| You paste a Gemini key and press Connect                                                                                                                                                         | The key, to check it by listing models (no free requests are used)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | **Google** (`generativelanguage.googleapis.com`)                                                                                                                                                                                                                                                                                                                  |
| You turn on Solar Free and use it (Settings → AI → Use for free, the first-run guide, or the first-send question)                                                                                | Your conversation (what you typed and the document content the request works on), the app install token, and your connection information (IP address)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | **Upstage**. Upstage keeps the conversations (1 year) only if you ticked both optional consents; otherwise it does not store them. Upstage keeps the connection information, the install token and service usage records for 1 year                                                                                                                               |
| You paste an Upstage API key on the Solar Free card and press Connect                                                                                                                            | The key, to check it by listing models (no model is called)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | **Upstage**                                                                                                                                                                                                                                                                                                                                                       |
| The app starts, you save a new key for an API-key provider (Settings → AI → Advanced, or a free connection), or the app has stayed open for a day since it last asked                            | The key, to ask that provider which models it offers to the key (no model is called, nothing you wrote is sent, and it costs nothing). Only providers that have a key are asked: once per start, again when the key changes, and once a day while the app stays open. The same answer tells the app which thinking-effort levels each model takes; for xAI the app also reads its full model list for that                                                                                                                                                                                                                                                                                                                                                                                                                                      | **The provider that key belongs to**, at the same address the chat uses                                                                                                                                                                                                                                                                                           |
| You start **AI page reading** in the PDF editor and confirm it                                                                                                                                   | An image of each page you chose, one page per request, with the reading instruction                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | The AI provider in use, as for chat                                                                                                                                                                                                                                                                                                                               |
| You start **Translate Document** in the PDF editor and confirm it                                                                                                                                | The whole text of the pages you chose (the whole document by default), in batches; link addresses stay on your PC                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | The AI provider in use, as for chat                                                                                                                                                                                                                                                                                                                               |
| In the PDF editor you ask for an **AI explanation** or **AI translation** of selected text (the `E` or `T` key, the chips under **Ask AI**, or **Regenerate** on a passage card)                 | The selected passage, up to 1,500 characters of the text around it on the same page, and the document title, once                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | The AI provider in use, as for chat                                                                                                                                                                                                                                                                                                                               |
| In the PDF editor's **Translation side by side** view you press **Translate this page**, **Translate the rest** or **Translate again** on a paragraph                                            | The text of that page's untranslated paragraphs, or of that one paragraph, as for document translation; link addresses stay on your PC. With a subscription one press sends it; on a route billed by usage the app asks once per tab first                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | The AI provider in use, as for chat                                                                                                                                                                                                                                                                                                                               |
| You start **AI highlights** in the PDF editor and confirm it                                                                                                                                     | The text of the pages you chose, in batches, with each paragraph's identifier and the category names                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | The AI provider in use, as for chat                                                                                                                                                                                                                                                                                                                               |
| You press **Create overview** (or **Regenerate**) in the PDF editor's AI panel                                                                                                                   | The text of the whole document (pages read by AI as read); a long document goes in parts after you confirm, followed by the partial summaries once more to combine them                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | The AI provider in use, as for chat                                                                                                                                                                                                                                                                                                                               |
| You press **Fill with AI** in the EPUB conversion window                                                                                                                                         | The text of the first pages (3 to at most 12 pages, up to 12,000 characters), once                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | The AI provider in use, as for chat                                                                                                                                                                                                                                                                                                                               |
| You start **Translate book** in the EPUB editor and confirm it                                                                                                                                   | The text of the chapters you chose (every chapter by default) with the book's title and table of contents labels, in batches; link addresses and pictures stay on your PC                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | The AI provider in use, as for chat                                                                                                                                                                                                                                                                                                                               |
| A terminal command or an MCP client runs `pdf ai-read`, `pdf translate` or `epub translate` (the MCP tools `pdf_ai_read`, `pdf_translate`, `epub_translate`) with `--yes`                        | The same as AI page reading, document translation or book translation above                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | The AI provider chosen for chat; a subscription only if you allowed automatic requests to use one, and a route billed by usage only with `--allow-paid`                                                                                                                                                                                                           |
| You send any request to AI from an AI panel while some skills are set to **AI decides** (Settings → Skills)                                                                                      | The list of those skills (in an editor, only the ones set for that editor), with every request: each one's identifier (where it is from and its name), title and description (up to 300 characters; past the first 100 skills, identifier and title only). Their text is not sent until it is used (next row)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | The AI provider that chat uses, as for chat                                                                                                                                                                                                                                                                                                                       |
| You call a skill with `/` or `$` in an AI panel, or the AI uses a skill that is turned on                                                                                                        | The skill's text (its `SKILL.md` and the list of its files), and any text file of the skill the AI reads; script files are never run in the AI panel                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | The AI provider that chat uses, as for chat                                                                                                                                                                                                                                                                                                                       |
| You attach files or documents in an AI panel (from this PC, Google Drive, **Attach from IeumOffice documents**, or by typing `@` in the input)                                                   | The attachment list with each attachment's file name, type and size, and an attachment's text when the AI reads it. When two attachments share a file name, the name of the folder each one sits in directly is added to its line (that one folder name only, never the full path; nothing for the app's own Drive copy folders)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | The AI provider that chat uses, as for chat                                                                                                                                                                                                                                                                                                                       |
| You pick a **project** (a folder on your PC) under an AI panel's input, or in Home's Ask AI, and send a request                                                                                  | With every request: the project's name, its instructions and memory (unless you chose **Use without instructions**), the `AGENTS.md` and `CLAUDE.md` at the top of the folder as instructions too (on by default; turn off **Also read AGENTS.md and CLAUDE.md at the top of the folder as instructions** on the project's page), and a list of the folder's files (path inside the folder, type, date changed; up to 500). When the AI searches the folder (in Home's Ask AI as well), each file found with its path and a short excerpt of its text from the home search index (no excerpt from a document open with unsaved changes). When the AI reads a file of the folder, that file's text, read the same way as an attachment (parts hidden from AI stay hidden). Other file contents are not sent unless the AI searches or reads them | The AI provider that chat uses, as for chat                                                                                                                                                                                                                                                                                                                       |
| You add a skill from a GitHub link (Settings → Skills → Add), confirm an install the agent proposes, or press **Check for updates** on a skill installed from GitHub                             | Requests for the public repository's current commit and an archive of it; no cookies and no sign-in data                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | **GitHub** (`github.com`, `api.github.com` and `codeload.github.com` only)                                                                                                                                                                                                                                                                                        |
| You press "Make" in the "Make a new document" window                                                                                                                                             | What you typed (or the default request) and the files listed as material                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | The AI provider in use, through the new document's AI panel like any request there. "Convert without AI" sends nothing                                                                                                                                                                                                                                            |
| The AI, or the `ieumoffice search` command, searches the web or looks for images                                                                                                                 | The search query                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | By default **Parallel**'s free search and **DuckDuckGo**, no key needed. If you chose a key-based search provider under Advanced (Serper, Serply, Tavily, Parallel, Exa or Firecrawl), that provider instead                                                                                                                                                      |
| In the Hangul editor, you use AI bibliography tools (`list_references`, `audit_citations`, `insert_citation`, `insert_bibliography`, `refresh_bibliography`, `switch_citation_style`)            | Relevant entries from your local reference library (`hwp-bibliography.json`: title, authors, year, container, tags, DOI, URL, and memo) needed for that AI request, just like chat and document content                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | The AI provider in use, as for chat                                                                                                                                                                                                                                                                                                                               |
| In the Hangul editor, you ask the AI to search for references (`search_references`, gated by **Let AI use internet tools**)                                                                      | The search query. Returned results go back into the conversation for the AI provider and are saved locally as **Unverified** candidates with the source URL in memo until you review and verify them                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | The configured web search provider (by default **Parallel**'s free search and **DuckDuckGo**, or the key-based search provider you chose), and the AI provider in use for the returned search results                                                                                                                                                             |
| In the Hangul editor, you press **Write with AI** in the Macro Editor                                                                                                                            | Only the task description you typed and the macro language/API reference (never the open document's content). The returned script draft is placed in the editor text box only and is never automatically saved or run                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | The AI provider in use, as for chat                                                                                                                                                                                                                                                                                                                               |
| A picture found by a search, or one the AI or an MCP client inserts by address, is put in your document                                                                                          | A download request for that picture                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | The website that hosts the picture                                                                                                                                                                                                                                                                                                                                |
| In the mind map's link dialog, you tick **Fetch the preview picture and title** and press OK                                                                                                     | A request for that web page (only its first part is read), then one for the picture the page names. No cookies are sent. The picture is kept inside the map file, so the page is not asked again when the map is opened                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | The site of that address, and the site that serves the picture it names                                                                                                                                                                                                                                                                                           |
| In the whiteboard's link card dialog, you tick **Fetch preview image and title** (off by default) and add the card                                                                               | A single request for that web page (metadata only, no cookies, private/loopback addresses blocked), then one for the preview image it names. The raster image is embedded inside the `.whiteboard` file so opening, editing, exporting, or printing the whiteboard never contacts the site again                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | The site of that address, and the site that serves the preview image it names                                                                                                                                                                                                                                                                                     |
| The AI, or the `ieumoffice read-url` command, reads a web page by address                                                                                                                        | A request for that address. The page text comes back and, in a chat, becomes part of the conversation. For a GitHub `blob` address the app reads the raw file; on a private repository it sends the read-only GitHub token                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | The website you named (for GitHub, `github.com`, `raw.githubusercontent.com` or `api.github.com`); the token only to **GitHub** (`api.github.com`). In a chat, the page text then goes to the AI provider in use, as for chat                                                                                                                                     |
| An image is generated                                                                                                                                                                            | The description of the image, and any reference pictures the AI passed for an edit (for example a picture to remove the background from; in the image editor, the part of the open picture to repaint with what surrounds it, without camera data). Only the pictures the AI named are sent. ChatGPT connected in the app cannot make pictures (OpenAI does not allow it), so nothing goes there                                                                                                                                                                                                                                                                                                                                                                                                                                                | **OpenAI** through the Codex program (the default), or **Google** through the Antigravity program, under your own account and plan; or the image provider whose key you entered                                                                                                                                                                                   |
| The AI is asked to look at a picture (one you attached, or one in the open document), a video or a sound file                                                                                    | That picture, video or sound file, and the question about it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Pictures: the AI provider in use, or the key-based analysis provider you chose. Video and sound: only a key-based provider that can analyse video                                                                                                                                                                                                                 |
| The installed app checks for a new version (at launch and every few hours, unless **Check for updates automatically** is off in Settings → About; always when you choose **Check for updates…**) | An ordinary request for the public release list; a new installer is downloaded when you accept an update                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | **GitHub** (the releases of `pblsketch/ieumoffice`)                                                                                                                                                                                                                                                                                                               |
| You press **Send feedback** (Help menu or Settings → About)                                                                                                                                      | A dialog shows the app version, the operating system and the UI language; the app copies that block to your clipboard and opens the survey in your browser. What you type into the survey is sent by Google. The app itself sends nothing, and document contents, file paths and account details are never included                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | **Google** (the survey form), in your browser under your own Google session                                                                                                                                                                                                                                                                                       |
| You press **See each step on screen** under the AI connect guide (shown while no AI is connected)                                                                                                | Nothing from the app. Your browser opens the connect help page of the IeumOffice website; the app adds only which way to connect you had picked (Claude, Codex or free) as the page section. The page loads like any website visit; it has no analytics                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | The IeumOffice website (`ieumoffice.com`, hosted by **Vercel**) and **Google Fonts** for its typeface, in your browser                                                                                                                                                                                                                                            |
| You set up an image upload host in the Markdown editor                                                                                                                                           | The pictures you paste or drop into a Markdown document                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | The host you configured: S3-compatible storage, SM.MS, or a GitHub repository. Nothing is uploaded when no host is configured; pictures are kept next to the document                                                                                                                                                                                             |
| You switched on reranking for the home screen's file search (off by default)                                                                                                                     | The search query and excerpts of the top 20 local matches                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | The reranking service you chose and entered a key for                                                                                                                                                                                                                                                                                                             |
| You connect Google Drive under Settings → Integrations                                                                                                                                           | Your browser opens Google's sign-in page. After you allow access, the app sends Google the one-time code it got back, with the app's own client identifier, to receive a sign-in token; while connected, the app renews that token with Google                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | **Google** (`accounts.google.com`, `oauth2.googleapis.com`)                                                                                                                                                                                                                                                                                                       |
| You press **Choose from Google Drive** on the home screen, or look at or search the files you chose                                                                                              | Google's file picker opens in your browser; the ids of the files you choose come back to this PC. Your search words, among the files you chose; a file you open is downloaded to this PC                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | **Google** (`accounts.google.com`, Drive at `www.googleapis.com`), under your account                                                                                                                                                                                                                                                                             |
| You save a document you opened from Google Drive                                                                                                                                                 | The saved file, to replace that Drive file, or as a new file beside it (a copy you chose, or the Office file made next to a Google document)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | **Google** Drive, under your account                                                                                                                                                                                                                                                                                                                              |
| The AI searches or reads the Drive files you chose (Settings → Integrations → **Let the AI find and read files in Drive**, on once you connect)                                                  | To Google: the AI's search words, and the files it reads, which are downloaded. To the AI provider: the list of files found and the text of the files read; parts hidden from AI stay hidden. Nothing is read while the AI in use is a free connection                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | **Google**, and the AI provider in use, as for chat                                                                                                                                                                                                                                                                                                               |
| You press **Attach from Google Drive** in an editor's AI panel and choose files                                                                                                                  | Google's file picker opens in your browser; the files you choose (up to 20) are downloaded to this PC. When you send the message, they go to the AI provider like any attached file. Not offered while the AI in use is a free connection                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | **Google**, then the AI provider in use, as for chat                                                                                                                                                                                                                                                                                                              |
| You disconnect Google Drive                                                                                                                                                                      | A request to revoke the app's access                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | **Google** (`oauth2.googleapis.com`)                                                                                                                                                                                                                                                                                                                              |
| You start a session in the **Agent** window and send it a message                                                                                                                                | What you typed, and whatever the program reads while it works: files in the project folder you chose (as they are on disk, hidden parts included), output of commands you allowed, documents open in the app that it reads through the app (hidden parts as their labels), and the skills it was given (the ones turned on in Settings → Skills and those in the project folder): the name and description of each with every message, and the text of those it reads. Commands you allow can also reach other websites on their own (Claude Code; Codex runs them without internet unless you turned on **Internet access for commands** for that project folder)                                                                                                                                                                              | **Anthropic** (Claude Code) or **OpenAI** (Codex), under your own account, as for chat                                                                                                                                                                                                                                                                            |
| In the **Agent** window, Claude Code searches the web or reads a web page (it asks you first), or Codex searches the web (**Saved results** by default; **Live** or **Off** per project folder)  | The search query; for a page read, a request for that address                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | The search goes through **Anthropic** (Claude Code) or **OpenAI** (Codex); a page read goes to that page's site                                                                                                                                                                                                                                                   |
| You add an MCP server under Settings → Integrations → **MCP servers** and press **Check connection**, or an AI window first uses that server after the app starts                                | The app's name and version and a request for the server's tool list and its guidance text. A server by address also gets the key or headers you entered, or the sign-in token the app holds for it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | **The server you added** (its address), or, for a server on this PC, the program the app starts on this PC                                                                                                                                                                                                                                                        |
| You press **Sign in with the browser** on an MCP server                                                                                                                                          | Your browser opens that server's sign-in page. The app asks the server where to sign in, registers itself there as a client each time (unless you entered a client ID), and sends the one-time code it got back to receive a sign-in token; while signed in, the app renews that token with the same sign-in service                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | **The sign-in service the server names**                                                                                                                                                                                                                                                                                                                          |
| The AI in an editor's AI window, Home's Ask AI or the Agent window calls a tool of an MCP server you added (after you allowed it, or at once for a tool set to **Always allow**)                 | What the AI wrote for that call. It can include content from the open document, attachments, files and earlier answers; parts hidden from AI stay hidden as their labels. What the server returns then goes to the AI provider in use, as for chat                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | **The server you added**; for a server on this PC, the program on this PC, which may itself reach other sites                                                                                                                                                                                                                                                     |
| You remove an MCP server you signed in to                                                                                                                                                        | A request to end the sign-in, if the server's sign-in service offers one                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | **The sign-in service the server names**                                                                                                                                                                                                                                                                                                                          |
| You press **Add** beside the video editor (Settings → Editors and AI; on trial, not in released versions)                                                                                        | A download request for the video editor's files, at the version fixed in this app version                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | This project's releases on GitHub (`github.com`)                                                                                                                                                                                                                                                                                                                  |
| You press **Download** when a server on this PC needs Node.js, uv or Python that this PC does not have, or a newer app version needs a newer copy of one you downloaded before                   | A download request for that program, at the version fixed in this app version                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | **Node.js** (`nodejs.org`), **uv** releases on GitHub (`github.com/astral-sh/uv`), and for Python the builds uv itself downloads (python-build-standalone, published on GitHub)                                                                                                                                                                                   |
| You agree to download the speech models, for a voice note, or for the captions of a video (the video editor is on trial, not in released versions)                                               | A download request for the model files (386 MB, and for voice notes another 109 MB), at the versions fixed in this app version. No sound and no text is sent: the writing down happens on this PC                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | **Hugging Face** (`huggingface.co` and the download servers it passes the request to); only when it does not answer or gives a file other than the expected one, the same request goes to **GitHub** (`github.com` and the download servers it passes the request to), which keeps a copy of the same files                                                       |
| You connect **Notion** or **Canva** under Settings → Integrations, or attach Notion pages from an editor's AI panel                                                                              | OAuth browser sign-in with Notion (`mcp.notion.com/mcp`) or Canva (`mcp.canva.com/mcp`). During chat or Notion page attach, search queries and selected text go to that service; returned page text enters the chat (or is saved as temporary `.md` snapshots in `<temp>/ieumoffice-notion-attach/` cleaned up after 7 days) and goes to the AI provider in use                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | **Notion** or **Canva**, and the AI provider in use, as for chat                                                                                                                                                                                                                                                                                                  |
| You connect an **Obsidian Vault** under Settings → Integrations or attach notes from it                                                                                                          | Nothing goes to Obsidian or any external server for vault indexing or file access: IeumOffice reads and edits local `.md` notes directly on your PC and creates no extra files inside your vault. Only the note titles/text returned to an AI chat (with Markdown hiding marks honoured on reads) go to the AI provider in use                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Your PC only for vault access; the AI provider in use for note content used in AI chat                                                                                                                                                                                                                                                                            |
| You connect **Korean Law MCP** or **kordoc MCP** under Settings → Integrations (after reviewing and allowing the local command)                                                                  | Korean Law MCP sends your `LAW_OC` identifier and law search queries to Korea's National Law Information Center API (`open.law.go.kr`). kordoc MCP runs locally on your PC and reads/writes HWP/HWPX files directly on disk (editor hiding marks do not apply to files read directly by kordoc); returned text goes to the AI provider in use                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | **Korean National Law Information Center** (`open.law.go.kr`) for Korean Law MCP; your PC for kordoc MCP; and the AI provider in use for returned results                                                                                                                                                                                                         |

**Antigravity.** Under Google's [Antigravity terms](https://antigravity.google/terms/), Google employees and contractors may access and review your Interactions, and Google may use them to improve its products and machine-learning technologies, so do not send confidential material. You can change the improvement choice in Antigravity settings (Settings → Account → **Enable Telemetry**, or `/config` in the Antigravity CLI; it is saved with your Google account); Google still uses the data to provide the service, process feedback and keep it safe. Antigravity is for ages 18 and over. Runs from this app do not spend Google AI credits (`useG1Credits` is off).

**GitHub Copilot.** The app starts the Copilot CLI you installed and never reads its sign-in; when you are signed in to the GitHub CLI, the Copilot CLI may use that sign-in. Each request spends the AI credits of your Copilot plan. When your account is set to go on past its allowance for money, the app asks you before using it. On individual plans, GitHub may use your interactions to train models unless you turn that off in your GitHub Copilot settings. The app turns the program's memory off.

Every one of these is a direct connection, so the receiving service sees your
public IP address, as any website you visit does.

Parts of a document that you marked as hidden from AI, in the editors that
offer that marking, are withheld from the request whichever provider is used.

The diagram editor (draw.io files: `.drawio`, `.dio`, `.drawio.svg`,
`.drawio.png`, and Visio `.vsdx` files it imports) sends nothing off your PC
by itself. The draw.io editor inside the tab runs from files shipped with the
app, with its cloud storage, web fonts, export server, plugins and its own AI
turned off, and the tab refuses every request that would leave the PC.
Pictures or fonts that a diagram points to on the internet are not loaded,
and importing a Visio file happens on your PC. When you use the diagram's AI
panel, the provider you chose receives the diagram as a text table (the
pages, and for each shape and connector its id, text, shape name, position
and connections, plus the ids of the shapes you have selected), like the
document content of any other editor. The diagram is not sent as a picture.
The same text table is what other editors' AI panels receive when you attach
a diagram or pick it with `@`.

The image editor opens, edits, saves and prints pictures on your PC. Finding
the faces in your photos happens on your PC too, with a small model that comes
with the app: it only finds where faces are, never whose they are, and nothing
about them is kept. Saving a picture keeps its camera and place data unless you
choose to save without them. Covering the faces of many photos at once leaves
those data out unless you choose to keep them. Pictures leave your PC only when
you use the AI panel, as the table above says.

The **PDF tools** window runs locally on your PC without AI and never sends
files to any service. One narrow exception matches normal editor PDF export:
when **Documents to PDF** or mixed-file **Merge PDF** converts a local HTML or
Markdown file that embeds remote `http://` or `https://` image URLs, the
hidden exporter window may fetch those referenced image URLs while rendering
the PDF.

When a local AI server's address is not this PC or a private-network IP
address, the Local AI card says where documents go: over `http://` it warns
that they are sent without encryption, and for a public IP address over
`https://` it notes that they are sent to that server. It only tells you; the
address is saved either way.

## Solar Free

Solar Free is a free AI run by **Upstage**, with no sign-in and no API key. It
is off until you turn it on under **Settings → AI**, and it is used only while
it is on and chosen as the AI. No other connection switches to it by itself.

- **When you turn it on**, the app asks Upstage's service once for an
  installation token. If the service asks for a proof of work, your PC
  computes it locally first. The token is kept in the app's data folder
  (`free-partner-token.json`), sealed the same way as API keys, and only the
  part of the app that sends requests reads it. It never appears in a window,
  a log or an error report. Turning Solar Free off keeps the token, so turning
  it on again does not ask for a new one.
- **Before you start**, every screen that turns it on (Settings, the first-run
  guide, the question on your first request) shows Upstage's notice and the
  two optional consents above its start button, and says that pressing that
  button accepts Upstage's Terms of Service
  (<https://www.upstage.ai/terms-of-service>). It also says that Solar Free is only
  for people aged 14 or over. Use under 14 needs the consent of a legal
  guardian. The app shows this and does not ask for your age.
- **Collected automatically by Upstage (a notice, not a consent):** connection
  information (IP), the app install token, and service usage records, for
  Solar Free authentication, managing the usage limit and preventing misuse,
  kept for 1 year. See Upstage's privacy policy
  (<https://www.upstage.ai/privacy-policy>). Once Solar Free is on, the notice
  stays in its card, folded.
- **When you use it**, the same content as any AI request goes to Upstage over
  HTTPS: your conversation, the parts of the document the request works on,
  and the token. Pictures are not sent on this path. Without the optional
  consents below, Upstage uses the conversation only to produce the answer
  and does not store it.
- **Only if you agree: Upstage may store your conversations.** Two optional
  boxes, both unticked at first, with a box that ticks both; starting never
  needs them. Your conversations are stored only with both ticked; then each
  Solar Free chat request carries the header `X-Data-Collection: allow`.
  Without both, no such header is sent at all. The quota check below never
  carries it.
  - [Optional] 1. Consent to the use of conversations: your conversations
    (requests and responses) are stored and used for service diagnosis, model
    evaluation and model training, for 1 year. Models the conversations were
    used to train are not deleted. See article 22 of Upstage's Terms of
    Service.
  - [Optional] 2. Consent to the collection and use of personal information:
    the personal information in your conversations, for service diagnosis,
    model evaluation and model training, for 1 year. Personal information such
    as phone numbers and email addresses is masked before it is stored.
  - You may refuse either; refusing does not limit your use of Solar Free. You
    can turn them off in Settings at any time: from then on nothing is stored,
    and the stored original data is deleted after 5 days.
  - **When you untick a box after both were ticked**, the app tells Upstage
    once that you withdrew (`POST /v1/data-collection/withdrawals`, with the
    install token and nothing else). This request uses none of today's free
    conversations. If it cannot be sent (no network, a server error), the app
    remembers it in its settings file and sends it again at the next start or
    before the next Solar Free request, until Upstage takes it. Nothing is sent
    if you never ticked both, if Solar Free never had a token, or when you
    only turn Solar Free off. The card then says that nothing is stored from
    now on and that the stored original data will be deleted in 5 days; while
    both are ticked it shows the day you agreed.
  - If the consent wording changes, earlier ticks no longer count: the boxes
    show unticked and nothing is stored until you tick them again.
  - While both consents are on, Google Drive files are not sent to Solar Free
    (see Google Drive below): attaching from Drive and the AI's Drive reading
    do not run, and a request from a document opened from Drive is refused.
    Turning either consent off allows them again from the next request.
  - The boxes ticked on a start screen are the same ones Settings shows. The
    app's settings file keeps the choice (`freePartnerDataConsent`: the two
    boxes, the version of the wording, when a box was last ticked and last
    unticked). It is never sent anywhere else and never applies to your own
    Upstage key.
- **Your own Upstage key.** When today's free conversations are used up, or in
  Settings, you can paste an Upstage API key of your own. The app checks it by
  asking Upstage for its list of models (no model is called), then saves it
  like any other API key and uses it as the AI in use. Requests on it go to
  Upstage under your own account and are billed to it. Disconnecting the key
  removes it and goes back to Solar Free.
- **What the service sees about your connection:** like any web service, it
  sees the address you connect from. It uses that address to tell the country
  and whether the network is a cloud or hosting network, and to count use per
  network.
- **What the app asks besides requests:** today's remaining free conversations
  (`GET /v1/quota`, with the token) when the app starts with Solar Free on and
  when you open Settings. Each answer also reports the remaining count.
- **Nothing is sent while it is off**, and nothing is sent while AI features
  are turned off in the app.

## How far hiding reaches

The desktop Word, PowerPoint, Markdown and HTML editors let you hide parts of a document
from AI. The mark is saved in the file, and it is honoured:

- in that editor's own AI panel;
- when the file is read inside the app as material for something else: as an
  attachment in another editor's AI panel, by the home screen's Ask (its
  reads and its search excerpts), in the home screen's search index and the
  excerpts sent for reranking, as material for "Make a new document", and
  by "Convert without AI". A hidden part is read as its label (`{{label}}`),
  hidden text cannot be found by the home screen's search, and a file whose
  marks cannot be processed is not read at all;
- a file open in a tab with unsaved changes is not read for any of these
  until you save it, because a new mark only reaches the file on save.

It does **not** reach:

- **The terminal command, its MCP server and the app's own MCP server.**
  `ieumoffice` commands and MCP tools read PowerPoint, Markdown and HTML files
  as written, hidden parts included. What an agent does with that text is
  up to the agent you run.
- **Agent mode.** The program reads files of the project folder straight from
  disk, so hidden parts of those files are sent as they are; so is anything a
  command you allowed reads. Only documents open in the app, read through the
  app's own tools, show hidden parts as their labels, and a PowerPoint
  document with hidden parts is not edited by the agent. The Agent window
  says this before your first session.
- **kordoc MCP and Notion attachments.** kordoc MCP reads local HWP/HWPX files
  directly on disk without editor hiding marks. Notion pages attached from
  Notion are saved as temporary `.md` snapshots under
  `<temp>/ieumoffice-notion-attach/` (cleaned up after 7 days) without editor
  hiding marks. By contrast, built-in **Obsidian Vault** note reads pass
  through the app's file reader and honour Markdown hiding marks.
- **Three known faults where a mark is lost or not read.** These apply until
  they are fixed:
  - In the PowerPoint editor, if you hide a piece of text that has no
    character formatting of its own, it can be saved without the mark. It
    looks hidden in the open tab, but once you reopen the file, or the file
    is read elsewhere in the app (attachment, Ask, search index, "Make"),
    the text is visible and can be sent to an AI provider.
  - In the Markdown editor, if a part you hide contains inline code, the code
    is saved outside the hidden part. After reopening, or when the file is
    read elsewhere in the app, that code is visible and can be sent to an AI
    provider.
  - A Markdown document saved as `.txt` or `.json` keeps its marks in the
    file, but when you open it again in the Markdown editor, the editor does
    not recognise them and its AI panel sees the hidden text. Read elsewhere
    in the app, the same file stays hidden.

Three more things can cause network traffic that is not a request made by the
app's own features:

- **Install and Sign in buttons.** Install runs the vendor's official install
  command in a terminal window you can see (`irm https://claude.ai/install.ps1 | iex`
  for Claude Code, `winget install OpenAI.Codex` for Codex); the download is
  done by that command, not by the app. Sign in starts the vendor program's
  own sign-in, which opens the vendor's page in your browser.
- **Claude Code and Codex themselves.** They are separate programs from
  Anthropic and OpenAI. The app controls what it hands to them, not what else
  they exchange with their makers; their own terms and privacy policies apply.
- **Documents that point at online content.** An HTML document is a web page:
  when it is shown, it loads whatever online resources its own code refers
  to. Exporting a Markdown document that contains pictures by web address
  downloads those pictures from where they are hosted. The spell checker of
  the Word and Excel editors is the one built into the app's browser engine,
  which may download dictionary files from a Google server.

## What IeumOffice never does

- It has no usage analytics and no telemetry: no launch counts, no file
  statistics, and no install identifier that is sent anywhere. To tell which
  PC wrote a project chat, the app makes one random value per installation;
  it is written only in `app-settings.json` and in the chat files of your
  project folders (see **Project folders** below).
- It never reads, copies or stores your Claude or Codex login: not
  `~/.codex/auth.json`, not the Claude credential store, not a session token.
  It has no Claude or ChatGPT sign-in form of its own. It only starts the
  vendor's unmodified program, which signs in by itself. The one sign-in the
  app keeps is its own ChatGPT connection, if you make one: OpenAI's page in
  your browser hands this app a sign-in of its own (OpenAI's "Sign in with
  ChatGPT"), limited to using your ChatGPT plan. It is not the Codex
  program's login, and disconnecting it leaves other programs signed in.
- When it asks those programs whether you are signed in, it keeps only the
  program's version, the kind of login (subscription or billed by usage) and
  the plan name. The account e-mail address the programs report is shown on
  the connection card under Settings → AI and nowhere else, so you can see
  which account is signed in. It is held in memory while the app runs and is
  never stored: not in a settings file, a log or a record, and not in the
  output of a terminal command or an MCP tool. The organisation name the
  programs report is discarded.
- The connection card can sign the vendor's program out, or sign it in with
  another account. Both run the vendor's own command and apply to that
  program on the whole PC, so the app asks you first. It still never sees the
  login itself.
- It asks those programs which models they offer, to show their real names in
  the model list. That question goes to the program on your PC; it is not an
  AI request and sends none of your content.
- It never moves your AI chat to a connection that costs money on its own.
  API-key providers, and a Claude or Codex login that is billed by usage, are
  used only after you choose them yourself.
- It does not start AI requests in the background. A request starts when you
  ask for it on screen: in the AI window, or with a button such as AI page
  reading or document translation, which first shows how many requests will be
  sent, to which provider, and whether you will be charged, and sends nothing
  until you press Start. An unfinished job is never resumed by itself; when
  you open the document again, the app only offers to continue. Requests made
  by a terminal command or an MCP client are requests you (or the agent you
  run) made; those can use a subscription only after you switch that on under
  Settings → AI → Advanced. That switch has no hourly cap: an agent can use as
  much of your subscription as it asks for, including whole documents and
  page images.
- It asks before the AI fetches a web address that has not appeared in the
  conversation, and you can turn the AI's internet tools off altogether.
  Text hidden in a document or a web page could otherwise steer the AI into
  putting your content into an address it fetches. In an editor's AI window,
  an address the AI wants to read or take a picture from is fetched without
  asking only if it already stands, exactly, in your messages or in what a
  tool returned (search results, a page or file it read). Any other address
  is shown to you first, and nothing is fetched unless you press **Allow**. If you
  turn on **Fetch new addresses without asking** there (off by default), the
  app no longer asks, and that protection is gone.
  Settings → AI Media & Search → **Let AI use internet tools** turns off web
  and image search, image generation and analysis, and fetching by address
  in the editors. Searches are not asked about: a search query goes only to
  the search service.

## Google Drive

Connecting Google Drive is optional and starts only when you press **Connect
Google Drive**. The app asks Google only for the files you choose in Google's
own file picker (`drive.file`), so that it can open them and save your changes
back in place. It cannot see the rest of your Drive. File lists and contents go
directly between this PC and Google; they do not pass through any server of
the project.

Google does not allow Drive data to go to an AI service that uses it to train
its models. Before you can connect, the app therefore asks you to confirm that
model training is off in the AI accounts you use with Drive files, and says
where to turn it off (Claude: Settings → Privacy; ChatGPT and Codex: Settings
→ Data controls → "Improve the model for everyone"; Antigravity: Settings →
Account → "Enable Telemetry", or the same item under `/config` in the
Antigravity CLI). Under Google's terms some third-party models in Antigravity
work only while that item is on; do not use those with Drive files. Free AI
connections (Gemini, OpenRouter free models) cannot turn training off, so they
are never given Drive files: attaching from Drive and the AI's Drive reading do
not run, and an AI request from a tab holding a document opened from Drive is
refused.
Solar Free is treated the same way while both of its optional data consents
are on, since Upstage then keeps the conversations to train models; with
either consent off, nothing is stored and Drive files may go to it.

Things the app does with Drive only because you asked: opening a file you
picked, saving a document you opened from Drive, and, while the AI switch is
on, letting the AI in an editor search the files you chose and read them to
answer your request. The AI cannot change, delete, move or share Drive files. Once
content read from Drive is in a chat, the AI stops using web search, image
search, pictures fetched by address and reading a page by address (`read_url`)
in that chat, so that text from a Drive file cannot be carried to those
services.

IeumOffice's use and transfer of information received from Google APIs to
any other app will adhere to the
[Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy),
including the Limited Use requirements. The use of raw or derived user data
received from Google Workspace APIs will adhere to the
[Google Workspace API User Data and Developer Policy](https://developers.google.com/workspace/workspace-api-user-data-developer-policy),
including the Limited Use requirements. The app does not use Drive content to
train AI models, does not sell it, and does not use it for advertising. What
the AI reads from Drive goes to the AI provider you use, under your account
there, as everything else you send to the AI does.

You can remove the app's access at any time with **Disconnect**, or from your
Google Account's security settings.

## Your own MCP servers

You can connect MCP servers you choose under Settings → Integrations →
**MCP servers**, so that the AI windows can use their tools. Nothing is
connected until you add a server. The app itself is the client: Claude Code
and Codex are not given your servers, and in the editors' AI windows and
Home's Ask AI they still run with no tools of their own.

- **What a server receives.** When the AI calls one of its tools, the server
  gets what the AI wrote for that call, which can include content from the
  open document and from attachments; parts hidden from AI stay hidden as
  their labels. The server also gets the key, headers or sign-in token you
  gave for it. What the server does with that is up to whoever runs it, so
  add only servers whose operators you trust. What the server returns goes to
  the AI provider you use, like any other tool result, and is kept in the
  chat history.
- **You decide per tool.** Each tool is **Always allow**, **Ask first** or
  **Don’t use**. At first only tools the server marks as only reading are
  **Always allow**. For an **Ask first** tool the AI window shows what will be
  sent and runs the call only after you allow it. A tool whose description
  changes is held back until you approve the change.
- **Keeping what a server returns inside.** While **Protect what this server
  returns** is on (the default), once that server's result is in a chat, the
  AI in that chat cannot use web tools or other servers' tools, so the
  content cannot be passed on to them. The Agent window cannot enforce this
  and says so when a session starts with such a server.
- **Servers on this PC.** For a server that runs as a program on this PC, the
  app shows the exact command and runs it only after you press **Allow to
  run**. The program runs with your user rights and can read files and reach
  the internet like any program you start yourself. If it needs Node.js, uv
  or Python and this PC has none, the app downloads them only after you press
  **Download**, from the sources listed above, and keeps them in its data
  folder (`mcp-runtimes`).
- **Sign-in.** A sign-in opens the server's own page in your browser; the app
  has no sign-in form of its own. Removing a server deletes its keys and
  sign-in on this PC and asks the server to end the sign-in where it offers
  that. Changing a server's address forgets its sign-in on this PC without
  asking the old server to end it.
- Terminal commands, their MCP server and the app's own MCP server never use
  these servers.

## Project folders

A project is a folder on your PC that you pick under an AI panel's input
(**Add folder** or **New project**). Picking one is up to you; with **No
project** the AI panel works as before.

What is sent with a project request is in the table above. The app reads the
project's files only inside that folder, never a file you listed in its
`ignore` file, never hidden files, and never a document open with unsaved
changes.

What the app writes into the project folder, in a `.ieumoffice` folder inside
it, and nowhere else in your folders:

- `project.json` (the project's name and identifier), `instructions.md` (the
  instructions you write), `memory.md` (the memory), up to three backups of
  the memory from before you pressed **Tidy up**, `ignore` (files the AI should
  not see), and `chats/` (the project's chats: what you typed, the AI's
  answers, the tools used, and which editor and which PC wrote each one).
- New documents the AI makes in a project are saved in that folder, without
  replacing any file.
- The `.ieumoffice` folder is created only when something has to be written,
  not when you merely pick the folder. Moving or copying the folder takes all
  of this with it. Anyone who can open the folder can read it.

Things to know:

- **What you type can end up in the memory.** The AI writes facts, choices
  and decisions from the chat into `memory.md` on its own, without asking.
  Each time it does, the AI panel shows what it wrote with a **Remove**
  button, and you can see and edit the whole memory in the project's page on
  Home or in any text editor. Parts hidden from AI never reach the AI, so it
  can only write their labels; text you typed into the chat yourself can be
  written down. You can turn memory off per project.
- **Synced folders upload it.** If the project folder is inside OneDrive,
  Google Drive for desktop or a similar synced folder, that service uploads
  the instructions, memory and chats along with your other files. The app
  says so once, the first time you pick such a folder. Files that are only
  online are not downloaded by the app on its own: when the AI wants to read
  one, the app asks you first, and the download is done by that service.
- **A folder from someone else is checked once.** When you add a folder that
  already holds instructions, memory, `AGENTS.md` or `CLAUDE.md` this
  installation did not write, or chats written on another PC, the app shows
  them and asks whether to use them. With **Use without instructions**, none
  of them is sent and chats from other PCs are not listed. After that it does
  not ask again; when instructions or memory change outside the app, the AI
  panel says so once.
- **A folder the app cannot write to** (read-only, removed drive, no
  permission) is still read, but its chats and memory are not saved, and the
  app does not save them anywhere else instead. The AI panel says so.
- **Agent mode** can change files in its project folder, the `.ieumoffice`
  folder included.

What stays on this PC only, in `app-settings.json` in the data folder: the
list of your projects (paths, pinned, last used), your answer to the check
above with fingerprints of the instructions and memory the app last saw,
which project each document uses, and the random installation value.

## Whether your content is used for AI training

IeumOffice does not decide this. When you use a subscription, your content is
sent under your own Anthropic or OpenAI account, and whether it may be used to
train models is set by **your account settings at that company**. Check them
there. The same holds for any API-key provider you add.

## What Claude Code and Codex keep on your PC

- **Agent mode** gives Claude Code and Codex a copy of the skills turned on in
  Settings → Skills and of the project folder's skills, kept in
  `%LOCALAPPDATA%\IeumOffice\agent-skills`, and a temporary folder per session that
  is deleted when the session ends. The program can create and change files in
  the project folder you chose; those are your files and stay there.

- **Claude Code** is started without session persistence, so it does not save
  the conversation to its session files.
- **Codex** is started with conversation-history saving switched off and with
  throw-away (ephemeral) threads. Codex still keeps a diagnostic log database
  of its own on your PC; the project could not inspect what it contains.
- **Pictures made through Codex.** Codex keeps its own copy of every picture
  it makes, in `~/.codex/generated_images` (roughly 0.4 to 1 MB each). That is
  Codex's own behaviour. IeumOffice takes the picture from Codex's answer and
  never reads, changes or deletes anything in that folder, because `~/.codex`
  holds your Codex login. Delete the copies yourself if you do not want them.

- **Pictures made through Antigravity.** Antigravity is used when you chose it
  for images, or when Codex cannot make them. Each picture is made in a
  temporary folder that IeumOffice creates for that one picture and deletes
  when it is done, the program's record of the request included.

## What stays on your PC

Nothing in this list is uploaded by the app.

- **Your documents**, wherever you save them, together with the helper files
  some editors keep next to a document.
- **Your Hangul References library** (`hwp-bibliography.json` in the data
  folder): bibliographic entries, tags, memos and verification flags you added,
  imported or saved as candidates. It is stored locally on your PC with no cloud
  sync, sends nothing on its own when you work without AI, and is exported only
  to a file path you choose yourself; entries are sent to your chosen AI
  provider only when you invoke AI bibliography tools in the AI panel (see
  **What leaves your PC** above).
- **Your Hangul macros** (`hwp-macros.json` in the data folder): the key and
  script macros you recorded, wrote, imported or drafted, together with their
  names, descriptions and shortcut slot assignments. They are stored locally on
  your PC with no cloud sync. Recording or running macros and importing or
  exporting plain-text `.ieummacro` files stay completely offline on your PC,
  and macros embedded inside document files are never read or run.
- **AI chat history**, kept in the app's data folder
  (`%APPDATA%\IeumOffice`). Chats in a project are kept in that project folder
  instead (see **Project folders**); a synced project folder is uploaded by
  its sync service.
- **Your Google Drive sign-in**, if you connected Drive (`google-drive.json`
  in the data folder), encrypted with the system's protection for your user
  account (Windows' own protection, the macOS keychain, or on Linux a desktop
  keyring such as GNOME Keyring or KWallet). It is deleted when you
  disconnect. If this PC cannot encrypt it (on Linux, also when no keyring
  holds the key), it is not saved and the connection lasts until the app
  closes.
- **The MCP servers you added** (`mcp-servers.json` in the data folder): each
  server's name, address or command, the tools it offers with what you
  allowed for each, and its guidance text. Keys, header values, sign-in
  tokens and environment variable values are encrypted with the system's
  protection for your user account (on Windows, macOS, and Linux with a
  desktop keyring); where that is not possible they are not saved and last
  until the app closes. A key written into a server's address itself is
  stored as part of that address, unencrypted. The last lines a server on
  this PC printed as errors are kept in memory only, never in a file.
- **Programs downloaded for servers on this PC** (`mcp-runtimes` in the data
  folder): Node.js, uv and the Python uv installs, used only by those
  servers. Your PC's own settings and `PATH` are not changed.
- **Drive files you attached to an AI chat**, in a temporary folder
  (`ieumoffice-drive-attach`), deleted after a week.
- **Copies of the Drive files you opened** (`drive-cache` in the data
  folder), with a list linking each copy to its Drive file. They are your
  document content, as plain files. A copy you have not opened for a month
  and that holds no change still to be uploaded is deleted when the app
  starts.
- **Your ChatGPT connection**, if you connected ChatGPT in the app
  (`chatgpt-connection.json` in the data folder): the sign-in OpenAI gave this
  app, encrypted the same way as the API keys below, plus an ID for this
  installation and for your account at OpenAI. No e-mail address is stored.
  Disconnecting asks OpenAI to end the sign-in and deletes it here. You can
  also see and limit what the app uses, or disconnect it, in ChatGPT's
  settings (Usage).
- **Settings, including any API keys you entered**
  (`ai-settings.json` in the same folder). On Windows the keys are encrypted
  with your Windows account (DPAPI), and on Linux with your desktop keyring
  (GNOME Keyring or KWallet), so a copy of the file on another PC or another
  account does not show them; programs running under your own account can
  still open them. On macOS, and on Linux without a keyring, they are stored
  as plain text, so anyone who can read your user profile can read them. The read-only GitHub
  token used to read private GitHub files is stored the same way and is sent
  only to `api.github.com`.
- **The record that you accepted a login billed by usage**, kept in the same
  folder. It is cleared when the kind of login changes or you sign out.
- **The automatic-call ledger**: the times of subscription requests made by
  terminal commands and MCP clients during the last hour, shown as a count by
  the `capabilities` command. It holds no content.
- **The PDF result store** (`pdf-store` in the data folder): the text the AI
  read from PDF pages, translations together with the provider and model that
  made them (and your own edits of translated paragraphs), passage cards (the
  passage you selected, where it is, and the AI's explanation or translation),
  AI highlight suggestions with their categories and whether you accepted or
  dismissed them, document overviews, and the progress of unfinished jobs, so
  that a stopped job can continue, the editor can show them again and
  conversions can use them. This is document content, kept as plain,
  unencrypted files until you delete it; terminal commands use the same
  folder. Translations of EPUB books (the translated text of their chapters,
  title and contents labels, with the provider and model) are kept in the same
  folder, keyed by a fingerprint of the book file. Delete it all under
  Settings → General → **Saved AI results** → **Delete all**, or one
  document's share with **Delete this document's stored AI results** in the
  PDF editor.
- **The links between PDFs and their notes** (`note-links.json` in the
  `pdf-store` folder): for each PDF you linked to a Markdown note, the PDF's
  file path, the note's file path, a fingerprint of the PDF's content and a
  time. It is keyed by the PDF's path so that the note is found again after
  you save the PDF. **Delete all** above removes it as well; deleting one
  document's stored AI results does not. The notes themselves are ordinary
  files where you saved them and are never deleted by the app.
- **View settings of the PDF editor's reading tools** (whether passage marks,
  the highlight preview and the overview section are shown, and the width and
  text size of the translation column), kept by the editor. They hold no
  document content.
- **Recovery copies of documents you have not saved**, so that unsaved work
  survives a crash, a power cut or the PC shutting down. While a document has
  unsaved changes, every editor (Word, Excel, PowerPoint, PDF, Markdown,
  HTML, mind map, HWP, diagram, whiteboard and image) keeps one latest copy of it in a folder of
  the data folder named after the editor (`docs-autosave`, `sheets-autosave`,
  `slides-autosave`, `pdf-autosave`, `markdown-autosave`, `html-autosave`,
  `mindmap-autosave`, `hwp-autosave`, `diagram-autosave`, `whiteboard-autosave`,
  `image-autosave`). A copy holds what saving the document
  at that moment would have written, so it is your document content, kept as
  a plain file. Next to it is a small note with the document's file path, its
  tab title and when the copy was made. Documents you have never saved get
  their copies there as well; the app does not create files in your own
  folders for them. Your original file is not changed until you save. A copy
  is deleted when you save the document, close it with **Don't Save**, choose
  **Discard** when the app offers it back, or close the document with no
  unsaved changes, and any copy left untouched for 30 days is deleted when
  the app starts. Password-protected Word and PowerPoint documents get a copy
  locked with the same password; password-protected Excel, HWP and PDF files
  get no copy at all, so no unlocked content of them is kept. The PDF editor
  works on a file, so when it brings back a PDF that was never saved it also
  places the restored copy as a working file in the operating system's
  temporary folder (`genoffice-pdf-recovery`). That file is your document
  content as well, kept as a plain file; it is removed when the tab closes or
  the document is saved, and leftovers older than a day are removed when the
  app starts.
- **Voice notes**. What you record is
  written straight to `voice/sessions` in the data folder by a small program
  that comes with the app, and goes into the `.voicenote` file when you save.
  Writing down who said what happens on this PC. A computer that is plugged in
  and has memory to spare begins while you are still recording; what it has
  written by then lies in the same folder and goes with the recording when you
  discard it. The sound and the text in the
  note file and in that folder are kept as they are, not encrypted. The folder's
  sound is deleted once the app has checked that the saved file holds it, and
  the rest once the text is in the file. A recording you have not saved stays
  until you delete it; it is not deleted after 30 days. The microphone is open
  only while you record and while the start screen shows how loud it is. So
  that nothing is lost, recording goes on when the window is hidden and when
  the app crashes; it ends by itself when the app has not come back after ten
  minutes. Nothing by which a voice could be recognised is stored: the numbers
  of the speakers mean something only within one note. Another AI program you
  connected through the app's own MCP server can read the text of a note that
  is open, never its sound. The sound, the text, the length and the number of
  speakers are never written to a log.
- **The speech models** (`speech` in the data folder, or `video/speech` from an
  earlier trial), once you downloaded them for voice notes or for the captions
  of a video (the video editor is on trial, not in released versions). They hold nothing of
  yours. You can delete them under Settings → General.
- **The session record** (`session-record.json` in the data folder): the
  kind, file path and title of each open document tab, their order, which tab
  was in front, the split view, and whether the app was closed normally or
  restarted to install an update, so that the tabs can come back after the app
  or the PC shuts off unexpectedly, and after an update.
  It holds no document content and is never sent anywhere.
- **What the diagram editor's draw.io keeps for itself**: the scratchpad,
  the shape libraries you add, recent colors and similar settings, in the
  browser storage of the diagram tab's own profile (`Partitions/ieum-diagram`
  in the data folder). Shapes you put in the scratchpad or a library are your
  content, kept as plain data. They are never uploaded.
- **The search index** of the folders you added to the home screen,
  recent-file lists and local diagnostic logs, also in the data folder. In **Settings → General**, you can hide the Home list, stop recording recent files, or clear existing history, including the app’s OS recent-document list on Windows and macOS.
- **Records of which documents were made from which files**
  (`document-links.json` in the data folder), written when a document made
  with "Make a new document" is first saved, and only if its tab actually
  made something: an AI run started there with at least one of the handed-over
  files attached, or a conversion without AI was done there. They hold the
  file paths, the
  time and whether AI was used, not your request. Nothing is written into
  the documents themselves, and the records do not travel with a file to
  another PC.
- **The crash record** (`crash-log.jsonl` in the data folder): one line each
  time an editor's page process, the graphics process or another helper
  process ends abnormally, or the app meets an unexpected error, one line
  when the PC or the app's main process runs short of memory (at most every
  10 minutes), and one line at the next start when the app's main process
  ended without closing normally. A line holds the time, what ended, the reason word
  Chromium reports (such as `crashed` or `oom`), the exit code, which editor it
  was (such as `docs`), and memory figures in whole megabytes: the app's own
  memory use, the main process's own memory and its JavaScript heap against
  that heap's limit, the PC's free and total memory, how many AI requests and
  AI programs were running, and, for a main process that ended, how many
  minutes it had been running and how long ago it last wrote its figures. To
  make that last line possible, the running app writes the same memory figures
  and two times to `crash-heartbeat.json` in the data folder every 30 seconds
  and marks the file when it closes. When an agent session cannot start, one line holds
  the time, the program (`codex` or `claude-code`), a short code for the
  failure (such as `refused thread.start -32600`) and the error's type (such
  as `Error:EACCES`); the agent window shows the same code. When the app stops
  an AI run by its own rule (what the AI sent to edit the document could not
  be used several times in a row, its edits kept failing, or it repeated the
  same step), one line holds the time, the editor, which rule it was, how
  often each kind of fault occurred (such as `truncated:2`), the name of one
  of the app's own tools (such as `insert_table`), how many edits had run and
  whether the document had been changed. It holds no
  document text, file names, paths or error messages, and it is kept under
  64 KB by dropping the oldest lines. The app never sends it anywhere; if you
  report a problem, you can attach it yourself. No crash dumps are written.
- **The spreadsheet save-failure record** (`sheets-save-failures.jsonl` in
  the data folder): one line each time a spreadsheet save could not be opened
  back and your file was therefore left as it was. A line holds the time, the
  app version, what kind of file the tab was opened from (such as `xlsx` or
  `csv`), the size of the result that failed, and the reason in a few words
  (such as which part of the workbook the engine could not read), with any
  file path replaced by `<path>`. It holds no cell contents, and it is kept
  under 64 KB by dropping its older half. The app never sends it anywhere; if
  you report a save problem, you can attach it yourself. The same short reason
  is shown at the end of the save error message.
- **The update record** (`update-log.txt` in the data folder): what the
  installed app's updater did, one line each time — the checks, downloads and
  the installer it started (silently or in the installer's own window). A line
  holds the time, version numbers, the release download addresses and the
  paths of the downloaded installer and of the app, which include your Windows
  user name. It holds no document content. It is kept under 256 KB by dropping
  its older half, and the app never sends it anywhere. Next to it,
  `update-install-attempt.json` remembers the last installer start (the
  version it was for, the version that started it, how, and how many tries in
  a row it was) so the next launch can tell you when an update did not install.
- **Your skills** (`~/.ieumoffice/skills`): the skills you added or made.
  A template you save with a skill is a copy of your document, kept in the
  skill's folder (`assets/`); it holds whatever that document held, so use
  **Make a blank template** to clear names and other filled-in values first.
  A skill exported as a zip carries its template documents with it. Removing
  a skill moves it to the system trash. Which skills are on is kept in
  `app-settings.json` in the data folder.
- **Earlier versions of your skills** (`~/.ieumoffice/skill-history`): when
  you edit one of your skills, install another over it or update it, the
  version before is kept here as a zip (template documents included) so you
  can go back to it. They stay until you delete them in Settings ▸ Skills;
  removing a skill moves its earlier versions to the system trash with it.
- **The command-line audit log** (`~/.ieumoffice/cli-audit.jsonl`): one line
  per `ieumoffice` command with the time, the arguments, the result and the
  output path. Set `GENOFFICE_AUDIT_LOG=off` to disable it.

Uninstalling the app does not necessarily delete these folders; remove them
yourself if you want them gone.

## IeumOffice Mobile (Android and iOS)

IeumOffice Mobile opens, edits, and saves documents (`.hwp`, `.hwpx`, `.docx`,
`.pdf`, `.xlsx`, `.xlsm`, `.xls`, `.csv`, `.md`, `.txt`, `.html`) and reads
`.epub` and `.pptx` files locally on your phone or tablet. Built-in PDF tools (merge, split,
extract pages, reverse, rotate, remove blank pages, images to PDF, text export,
compress, encrypt, decrypt, repair, and remove annotations) also run entirely on
the device. The mobile app has no accounts, no ads, and no IeumOffice-operated analytics or
telemetry, and sends nothing to IeumOffice or its maintainers, except a report
of an AI answer that you choose to send (see the table below). In Document Scan,
[Document] uses the operating system scanner, while [Book] uses the
app's own camera screen and processes pages (splitting spreads, flattening
curved pages, removing fingers, and cleaning up images) locally on your device.
Captured photos, processed pages, and recognized text never leave your device.
On **Android**, the app asks for camera permission only when you use [Book].
[Document] scanning and on-device text recognition (including for [Book]
pages) use Google ML Kit, which is not initialized when you open the app
and is initialized only the first time you start [Document] scanning or
on-device text recognition. It runs scanning and text recognition on your
device, but once initialized it sends SDK diagnostic and usage metrics directly
to Google (see the table below). On **iOS**, Document Scan uses Apple's built-in
VisionKit, AVFoundation, and Vision frameworks and sends nothing.

- **Camera access.** On **Android**, [Document] scanning uses Google's
  document scanner on its own screen and does not request camera permission.
  The app asks for camera permission only the first time you use **[Book]**,
  which opens the app's own camera screen. On **iOS**, iOS asks for camera
  permission the first time you scan. In both flows, captured photos, processed
  pages, and recognized text stay on your device and are never uploaded.

- **File access.** The app accesses only the files and folders you explicitly
  select through the operating system picker (Android Storage Access Framework
  or iOS Files document picker), folders you link in the Folders tab (kept as an
  OS folder grant or security-scoped bookmark), and files you share into the app
  from other apps. On **Android 11 or later** you may also turn on the
  optional **All files access** permission (during first run, in Settings →
  Help → Permissions and access, or in the Folders tab). Only then does the app
  look through your shared storage for supported documents (by file name, type,
  size, and modification date from the Android media index) to list them under
  **Documents on this device** in the Folders tab. That list is built on the
  device each time and never leaves it; a document's contents are read only
  when you open it. You can turn the permission off at any time in Android
  Settings, and the app then goes back to picked files and linked folders.
  Without that permission, and always on iOS, the app does not scan the rest of
  your device storage.
- **Microphone** (voice notes). The app
  asks for the microphone, and for notifications, when you first start a
  recording. Once you allowed it, the microphone is open while you record and
  while the start screen shows how loud it is; nothing of the latter is kept.
  The app records only after you start it, and goes on with the screen
  off or in another app; on Android a notification shows this the whole time
  if you allow notifications, on iOS the system's microphone indicator does.
  Writing down what was said happens on the device.
- **AI is off by default.** On a fresh installation, AI is switched off
  (**Settings → Use AI**) and all AI controls are hidden. Turning it on first
  shows what is sent and to whom, and asks you to agree. While AI is off, the
  app makes no AI or search network requests.
- **Solar Free on mobile.** What the **Solar Free** section above says about the
  notice, the two optional consents, withdrawing them, and what Upstage sees and
  stores holds on the phone too, with these differences. The phone app has its
  own address at Upstage's service and its own install token, sealed with a key
  from the device's key store; the token is never shown to the app's screens.
  Any proof of work is computed on the phone. The app has no Google Drive
  connection of its own, so the Google Drive rule does not apply: a document
  another app hands over is treated like any other document. Nothing is sent
  before you press the start button, or while AI is off.
  The same age limit (14 or over) is shown on the start sheet.
- **No subscriptions or CLI programs.** Desktop Claude Code / Codex programs and
  ChatGPT direct connection are not used in the mobile v1 release.

### What leaves your mobile device

OpenCode chat requests include a random session ID to group turns in the same run.

| When                                                                                                                                                           | What is sent                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Where it goes                                                                                                                                                                                                                                                                                               |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| You save an API key under **Settings → AI**                                                                                                                    | Your key, to check access or list available models. No document content is sent.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | The selected provider's official HTTPS endpoint. OpenCode Go and OpenCode Zen use `opencode.ai`.                                                                                                                                                                                                            |
| You turn AI on and send a request in an editor's AI sheet                                                                                                      | What you typed, the conversation, the document content or context the request works on, and any photo you attached in the AI sheet. Parts marked as hidden from AI in Markdown and HTML documents stay withheld. In Word, PowerPoint, EPUB, and mind map documents the AI only reads and answers, and it receives: for Word, the body and table text (tracked changes as they are shown; no comments, deleted text, or images); for PowerPoint, the slide text and speaker notes of each slide (no images), with parts marked as hidden from AI on the PC sent only as `{{label}}`, and nothing at all if a mark cannot be resolved or if speaker notes that had hidden parts were edited in this session; for EPUB, the current chapter (other chapters when the AI asks for them); for mind maps, the outline of the current sheet with topics, notes, and labels (other sheets when the AI asks for them). The mobile Word reader sends body and table text as written, including text carrying a hiding mark. On an OpenRouter free connection, only `:free` models are sent and paid plugins are refused                                                                 | Directly over HTTPS to the provider you chose (or the HTTPS self-hosted server address you configured under **Settings → AI**). On free plans (OpenRouter free models, Gemini free tier), providers may use what you send to improve their AI under their terms                                             |
| You use AI beside a voice note                                                                                                                                 | Besides the message and any text you selected: the length of the note, the speaker names you see, how much text and how many marks and memos there are, and, when the AI reads the note, its text, the times, your marks and memos, and where the recording was interrupted. Never the sound, and nothing about how a voice sounds                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Wherever the AI you chose runs (the rows above and below)                                                                                                                                                                                                                                                   |
| You turn on Solar Free and use it (**Settings → AI**, or **Start with Solar Free** in the AI sheet)                                                            | Your conversation (what you typed and the document content the request works on; no photos), the app install token, and your connection information (IP address)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Directly over HTTPS to Upstage. Stored only if you tick both optional consents (1 year); otherwise not stored. See **Solar Free** above                                                                                                                                                                     |
| While AI and **Let AI use internet tools** are on, the AI searches the web or images                                                                           | The search query only (no keys and no cookies)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | **Parallel** (`search.parallel.ai`) and **DuckDuckGo** (`html.duckduckgo.com`, `duckduckgo.com`)                                                                                                                                                                                                            |
| While AI and **Let AI use internet tools** are on, the AI reads a web page by address or fetches a picture                                                     | A GET request for that public address (no cookies; private and loopback addresses are blocked). Addresses that have not appeared in your messages or tool results require your confirmation before anything is fetched, unless you turn on **Fetch new addresses without asking**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | The website named in the address; returned page text then goes to the AI provider in use, as for chat                                                                                                                                                                                                       |
| You tap **Report** under an AI answer and then **Send**                                                                                                        | The reason you picked, the app version, the OS name and version, and the AI provider and model (only "custom" for your own server). The AI answer itself only if you tick its box. Never the document, what you typed, or your keys. The sheet lists all of it before you send                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | **Google** (a form that the maintainer reads)                                                                                                                                                                                                                                                               |
| You open an HTML document that references external web resources                                                                                               | Requests made by the HTML document's own markup when rendered in the system WebView                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | The servers referenced by that HTML file                                                                                                                                                                                                                                                                    |
| You tap **Send feedback** under **Settings → Help**                                                                                                            | Nothing is sent by the app itself. The dialog shows the app version, OS version, and UI language, copies that block if you choose, and opens the feedback form in your system browser                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | **Google** (the survey form), in your browser under your own browser session                                                                                                                                                                                                                                |
| You tap **Privacy policy** under **Settings → Help**                                                                                                           | Nothing is sent by the app itself. It opens the policy page in your system browser                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | **ieumoffice.com**, in your browser                                                                                                                                                                                                                                                                         |
| The home opens (once per app start, while **Settings → General → New version notice** is on), or you tap **Check for a new version** under **Settings → Help** | **iOS**: the app’s bundle ID (`com.ieumoffice.mobile`) and your device region (two letters) in one HTTPS GET; no identifier of you or your device. **Android**: nothing is sent by the app itself; it asks the Google Play Store app on the device through Google’s in-app update library, and Google Play answers from its own connection under Google’s terms. Tapping **Update** opens the App Store page (iOS) or Google Play’s update screen (Android)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | **Apple** (`itunes.apple.com`, the public App Store lookup) on iOS; **Google Play** on Android                                                                                                                                                                                                              |
| You tap **Print** or **Export as PDF** in a mobile editor                                                                                                      | A locally generated PDF copy of the document (current sheet for spreadsheets; current chapter for EPUB). **Print** hands it to your device's operating system print service. After **Export as PDF**, **Share** hands it to the system share sheet and **Save** writes it to a new file at the location you pick; Save never overwrites the open document. Password-protected and distribution documents are refused                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | The printer or app you choose in the Android or iOS system sheet, or the location you pick in the system file dialog                                                                                                                                                                                        |
| You use **Document Scan** (or on-device text recognition) on **Android**                                                                                       | Your scanned photos, processed pages, PDFs, and recognized text stay on your device and are never uploaded. [Book] uses the app's own camera screen (asking for camera permission only when you use [Book]) and processes pages locally, while [Document] scanning and on-device text recognition (including [Book] pages) use **Google ML Kit**. Google ML Kit is not initialized when you open the app; it is initialized only the first time you start [Document] scanning or on-device text recognition. Once used, the **Google ML Kit** Android SDKs (`play-services-mlkit-document-scanner` and `play-services-mlkit-text-recognition-korean`) automatically send diagnostic and usage metrics: device information (manufacturer, model, OS version/build, ML hardware accelerators), app package name and version, a per-installation identifier used for thin-feature diagnostics, API configuration (such as image format and resolution), feature version, event types, input/output sizes, performance metrics, and error codes; and may contact Google Play services to download or update on-device models. ML Kit provides no switch to turn off these metrics | **Google** (Google ML Kit / Google Play services), encrypted in transit over HTTPS. Governed by Google's ML Kit Terms & Privacy (`developers.google.com/ml-kit/terms`). Not used on iOS                                                                                                                     |
| You press **Share** in a voice note                                                                                                                            | Nothing is sent by the app itself. It makes the document you chose, or a copy of the note, and hands it to the system share sheet. The app's own sheet shows whether the sound and your marks and memos go along, and you can change it there. At first only the text is chosen. The sound is chosen from the start in two cases: a note that has no text yet, and **Send to computer**, which also takes the marks and memos. **Share** on a note in the home's list hands over the note file as it is, with the sound, marks and memos in it; the app says so and asks first                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | The app or person you pick in the share sheet                                                                                                                                                                                                                                                               |
| You agree to download the speech models for a voice note                                                                                                       | A download request for the model files (about 496 MB together), which names only the app. No sound and no text is sent. Over Wi-Fi only, unless you turn that off                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | **Hugging Face** (`huggingface.co` and the download servers it passes the request to); only when it does not answer or gives a file other than the expected one, the same request goes to **GitHub** (`github.com` and the download servers it passes the request to), which keeps a copy of the same files |

Every network request goes directly from your device to the destination listed
above, so that service sees your public IP address.

### What stays on your mobile device

Nothing in this list is uploaded by the app.

- **Preferences and home lists** in the app's private data directory: settings
  (`prefs.json`), recent file list (`recent.json`), linked folder grants
  (`folders.json`), favorites and groups (`favorites.json`), and EPUB/PowerPoint
  reading positions (`readers.json`).
- **Copies of received documents** (`received/` in the app's private data
  directory): when another app hands a document over with **Open with** or
  **Share** (for example a messenger or a cloud drive), the app keeps a copy so
  it can be opened again from the recent list, because the sending app's access
  ends when the document is closed. Removing the row from the recent list
  deletes the copy; **Settings → Storage** shows their size and clears them. The
  original stays in the app that sent it.
- **Recovery copies and HWP backups**: unsaved document recovery copies
  (`recovery/`, never written for password-protected HWP, Excel, or PDF files)
  and up to 20 original HWP/HWPX backups created before first overwrite
  (`hwp-backups/`).
- **AI conversations** (`ai-chats/`): what you and the AI wrote about a document,
  the selected text a message was about, and the names of the steps the AI took,
  kept with the document so you can go on later. The last 100 documents are kept.
  Photos you attached and what the AI's tools read are not kept, and nothing is
  kept for a document opened with a password or a distribution document, or for
  a new document you have not saved yet. The folder is left out of device
  backups. A new chat deletes the document's conversation, deleting the file in
  the app deletes it too, and **Settings → Storage** deletes all of them. When
  you go on with a conversation, it is sent to the AI you use, as it is while
  you chat.
- **Voice notes** (`voice/` in the app's private data directory): recordings,
  copies of the audio files you open, and their text until you save the note, a
  copy of a note while it is open or until its file was written completely, and
  the speech models once you downloaded them. A recording you have not saved
  stays until you delete it or uninstall the app. The folder is left out of
  device backups. Nothing by which a voice could be recognised is stored.
- **AI settings, sealed keys, and generated images**: non-secret AI settings
  (`ai-settings.json`, `ai-tool-settings.json`), AI-generated images
  (`ai-results/`), and any API keys you entered (`secrets/`), encrypted with
  AES-256-GCM using a device master key stored in Android Keystore or iOS
  Keychain. API keys are never exposed to the WebView.
- **In-progress scan bundles** (`scan-drafts/` in the app's private data
  directory): original photos you captured or imported in Document Scan, page
  edit settings, cached processed pages, and cached on-device text recognition
  results, kept locally so you can resume a scan later. They never leave your
  device, are excluded from device backups (Android backup rules and iOS
  `isExcludedFromBackup`), and can be deleted individually or cleared all at
  once in **Settings → Storage**. Temporary scan bundles used when inserting
  scanned pages into an open PDF are removed when you close the flow and on
  launch.
- **Temporary working files, scan sessions, print staging, share copies, and thumbnail cache**
  (`ieum-tmp/` and `shared/` in the app's cache directory): temporary scanned
  pages (`ieum-tmp/scan/<session>/`, removed immediately when you close Document
  Scan and cleaned on launch), temporary print PDFs
  (`ieum-tmp/print/`, removed when the print job finishes and on launch),
  temporary PDF share copies (`shared/pdf-<id>/`, cleaned on error or via
  **Settings → Storage**), temporary multi-document search staging files
  (`ieum-tmp/search/`, removed immediately after each file is read and on
  launch), and local document preview thumbnails
  (`ieum-tmp/thumbs/`, capped in count and size, never written for
  password-protected or distribution documents, and evicted when you remove a
  file from recent or favorites or delete it). All temporary files can also be
  cleared via **Settings → Storage**.
- **Local multi-document search index and keyword presets**
  (`search-index/` and `search-presets.json` in the app's private data
  directory): compressed extracted text cached on demand when you search across
  linked folders or device documents, so repeat searches run faster. The index
  never leaves your device, is excluded from OS cloud backups (Android backup
  rules and iOS `isExcludedFromBackup`), is never cached for password-protected
  or distribution documents, is strictly isolated from AI features (AI never
  reads the search index), is removed automatically when you unlink a folder or
  after 30 days of inactivity (with 128 MiB LRU eviction), and can be cleared
  at any time via **Settings → Storage**.

You can delete recovery copies, temporary files, search index data, HWP backups, and saved AI
results from **Settings**, or remove all app-private data by uninstalling the
app.

On **Android**, the app's private data is excluded from Google backup and from
device-to-device transfer, so uninstalling removes it for good and a reinstall
starts empty. On **iOS**, app data follows your device backup, but sealed API
keys and ChatGPT sign-in cannot be decrypted on another device because the
Keychain master key never leaves the original device. If sealed keys can no
longer be decrypted, the app deletes only those unreadable entries, keeps your
non-secret AI settings, and asks you once to connect again.

## Builds from source and forks

This page describes the code in this repository. A build that someone else
made from modified code can behave differently; the party that distributes it
is responsible for saying so.

## Questions

Open an issue at
[github.com/pblsketch/ieumoffice/issues](https://github.com/pblsketch/ieumoffice/issues).
For a suspected security problem, follow [SECURITY.md](SECURITY.md) instead.
