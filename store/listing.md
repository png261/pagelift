# Chrome Web Store listing: PageLift

## Store listing
- **Name** (from manifest): PageLift – Copy Page as Markdown
- **Summary** (from manifest, 110 characters): Turn the current page or selection into clean Markdown for ChatGPT, Claude, Obsidian and Notion. Runs locally.
- **Category**: Workflow & Planning (alternative: Tools)
- **Language**: English

### Description
PageLift turns the page you are reading into clean Markdown, ready to paste into ChatGPT, Claude, Obsidian or Notion.

Click the toolbar button (or press Alt+Shift+M). PageLift finds the main article, converts it to Markdown and puts it on your clipboard straight away. Select some text first and only the selection is converted.

What you get
• Article, Selection or Full page: choose what to take.
• Clean output: navigation, scripts, styles and advert blocks are left out.
• Proper Markdown: headings, nested lists, task lists, tables, block quotes, strikethrough and fenced code blocks with their language. No raw HTML is left in the result.
• Tables that survive: complex tables are simplified, and label and value boxes become tidy lists.
• Code examples that live inside web components (as on MDN) are included.
• Working links: relative links and image addresses are made absolute, and tracking parameters such as utm_source, fbclid and gclid are removed.
• A preview with a word count and an approximate token count (characters divided by four), so you know how much you are about to paste.
• Optional title and source link at the top, and images on or off.
• Copy Markdown, or Download .md to save a file.
• Light and dark, following your system theme.

Private by design
• Pages are converted on your computer. Page content, addresses and your clips are never uploaded. There is no account and no analytics.
• PageLift reads a page only when you open it on that page.
• Your settings are saved with Chrome's own storage.
• The only network request PageLift ever makes is the Pro licence check described below. If you do not enter a licence key, it makes none.

PageLift Pro ($9, one payment)
Everything above is free. Pro adds three things:
• All tabs in this window: clip every open tab into one document, or one file per tab. Chrome asks you for access to the open pages the first time you use it.
• Header template: your own header with {title}, {url}, {date} and {site}, for example YAML front matter for Obsidian.
• History: your last 20 clips, kept on your device.
Pro is sold through Polar (polar.sh), which handles the payment and sends you a licence key. When you activate the key, and about once a day afterwards while you use PageLift, the key is sent to Polar (api.polar.sh) to confirm that it is valid. Nothing else is sent: no page content, no addresses, no usage data. If Polar cannot be reached, Pro keeps working.

Good to know
• Chrome does not let extensions read its own pages, the Chrome Web Store or the built-in PDF viewer. PageLift tells you when a page cannot be read.
• Article detection uses Mozilla's Readability. If it misses something, switch to Full page.

## Privacy practices tab
- **Single purpose**: Convert the current web page, or the selected part of it, to Markdown and copy or download it.
- **activeTab justification**: Gives temporary access to the current tab when the user clicks the toolbar button or presses the shortcut, so that the page content can be read and converted. No access exists before that click.
- **scripting justification**: Used with activeTab to run one bundled function in the current tab that returns the page's HTML, title and selection to the popup. The function is part of the extension package; no remote code is run.
- **storage justification**: Saves the user's preferences (clip mode, include title and source link, include images, and Pro settings) and, for Pro users, the licence key with the time it was last checked, using chrome.storage.sync. The Pro history feature keeps the last 20 clips in chrome.storage.local on the device.
- **Host permission justification (optional `<all_urls>`)**: Not granted at install and not requested when the popup opens. It is requested with chrome.permissions.request only when a Pro user presses "Clip all tabs", a feature that must read every open tab in the window, whatever site each one is on, so a fixed list of sites cannot be declared. The user can refuse, and the single-page features do not need it. No host permission is declared in the manifest: the licence check uses a public endpoint that allows requests from any origin.
- **Remote code**: No, the extension does not use remote code. The licence check receives a small JSON answer that is read as data, never run.
- **Data usage**: Tick nothing in the data-collection list except, if the reviewer form requires a category for it, "Authentication information" for the licence key. Explanation to give: PageLift does not collect web history, page content, personal communications or activity. Page content is processed on the device and is never transmitted. The one thing that leaves the device is the Pro licence key that the user typed in: it is sent to Polar (api.polar.sh), the payment provider, when the user activates it and about once a day afterwards, only to confirm that the licence is valid. It is not sold, not used for anything else and not sent to anyone else. Users without a licence key cause no network requests at all. Tick all three certification boxes.
- **Privacy policy URL**: needed, because a licence key is sent to a third party. Use https://png261.github.io/pagelift/privacy.html (docs/privacy.html, the same content as PRIVACY.md) once the site is published.

## Graphics
- Store icon 128x128: ../public/icon/128.png
- Screenshots, 1280x800, 24-bit PNG without alpha, in this order:
  1. screenshot-1-one-click.png: the main result, light
  2. screenshot-2-before-after.png: a cluttered page beside the Markdown PageLift copies from it
  3. screenshot-3-selection-dark.png: Selection mode, dark
  4. screenshot-4-options.png: the title and image switches, counts, copy and download
  5. screenshot-5-pro.png: the Pro upgrade and the header template
- Small promo tile 440x280: promo-small-440x280.png
- Marquee promo tile 1400x560: promo-marquee-1400x560.png
- Promo video: ../docs/assets/pagelift-promo.mp4 (37 s, 1920x1080). The store form takes a YouTube address, so the file has to be uploaded to YouTube first; captions are in ../docs/assets/pagelift-promo.srt.
- Sources: captures/ holds the popup captures (1140 px wide, light and dark) taken by build/capture.mjs from the development build on the demo pages in build/pages; build/compose.mjs turns them into the images above. raw/ holds the captures written by the browser tests.

## Additional fields
- Official URL / homepage: https://png261.github.io/pagelift/
- Support URL: https://github.com/png261/pagelift/issues
- Privacy policy URL: https://png261.github.io/pagelift/privacy.html

## Distribution
- Visibility: Public, all regions. The extension is free to install; mark it as offering in-app purchases (Pro, $9 once, paid outside the Chrome Web Store through Polar).
