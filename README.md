<div align="center">
  <img src="assets/icon.svg" width="88" alt="PageLift logo">
  <h1>PageLift</h1>
  <p><strong>Any page as clean Markdown, in one click.</strong><br>
  A Chrome extension for ChatGPT, Claude, Obsidian and Notion. Pages are converted locally.</p>
  <p>
    <a href="https://png261.github.io/pagelift/">Website</a> ·
    <a href="https://chromewebstore.google.com/detail/ohoffpacebjmocbjbccigngilneglaec">Chrome Web Store</a> ·
    <a href="https://github.com/png261/pagelift/issues">Support</a> ·
    <a href="PRIVACY.md">Privacy</a>
  </p>
  <img src="store/screenshot-1-one-click.png" width="720" alt="The PageLift popup showing an article converted to Markdown">
</div>

## What it does

Click the toolbar button, or press <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>M</kbd>. PageLift converts the current page to Markdown, shows a preview and copies it.

- **Article, Selection or Full page.** The main article is found with [Readability](https://github.com/mozilla/readability). Selected text takes priority. Full page takes the whole body.
- **Clean Markdown.** [Turndown](https://github.com/mixmark-io/turndown) with GitHub-flavoured tables, strikethrough and task lists. Fenced code blocks keep their language. Headings are plain text, and raw HTML is never emitted.
- **Tables that survive.** Regular tables become GFM tables (spanned cells are left empty, grouped headers are merged, and cells that hold only a tick icon get the icon's label). Label and value boxes such as a Wikipedia infobox become a list of `**Label:** value` lines. Layout tables give their content as ordinary blocks.
- **Web components.** Open shadow roots are read too, so code examples on sites like MDN are included.
- **Clean links.** Relative links and images become absolute. `utm_*`, `fbclid`, `gclid` and other tracking parameters are removed.
- **No clutter.** Scripts, styles, navigation, hidden elements, advert blocks, navigation boxes, "edit" links and print-hidden boilerplate are left out.
- **Stats.** Word count and an approximate token count (characters / 4).
- **Options.** Include title and source link, include images. Copy Markdown or Download .md.

## Install

**From the Chrome Web Store:** [PageLift](https://chromewebstore.google.com/detail/ohoffpacebjmocbjbccigngilneglaec). The listing is in review; the link works once it is approved.

**From source:**

```sh
git clone https://github.com/png261/pagelift.git
cd pagelift
pnpm install
pnpm build
```

Then open `chrome://extensions`, turn on Developer mode, choose "Load unpacked" and select `.output/chrome-mv3`.

## Free and Pro

| | Free | Pro |
| --- | --- | --- |
| Article, Selection, Full page | Yes | Yes |
| Copy and download, options, stats | Yes | Yes |
| All tabs in this window, as one document or one file per tab | | Yes |
| Custom header template with `{title}` `{url}` `{date}` `{site}` | | Yes |
| History of the last 20 clips, kept on the device | | Yes |

Pro costs **$9 once** and is sold through [Polar](https://polar.sh), which sends a licence key after payment: [get Pro](https://buy.polar.sh/polar_cl_VjcDkquytBUkm3p2HcxXwIxyb6sj3sN6jSlk5485xrE). Enter the key under **More** in the popup.

How the licence check works:

- `utils/pro-config.ts` holds the checkout link and Polar's public organisation and benefit identifiers. There is no access token anywhere in the extension.
- `verifyLicenseKey` in `utils/license-provider.ts` posts the key to Polar's public validation endpoint (`api.polar.sh/v1/customer-portal/license-keys/validate`). "granted" means valid; a 404 or any other status means invalid; anything else (offline, timeout, server error) means the check could not be made.
- `utils/pro.ts` stores `{ key, valid, checkedAt }` in `storage.sync`. When the popup opens and the last check is more than 24 hours old, or missing, the key is checked again in the background. An invalid key removes the licence; an unreachable server changes nothing, so Pro keeps working offline.
- In development builds only, the key `DEV-PRO` unlocks Pro without a request. It is not in the production bundle.

The code is open, so the check can be removed by anyone who builds their own copy. Pro is priced for people who would rather support the project than do that.

## Privacy and permissions

Your pages never leave your browser. PageLift has no server of its own, no account and no analytics; pages are converted on your computer.

It makes exactly one kind of network request: when you activate a Pro licence key, and about once a day afterwards while you use the extension, the key is sent to Polar (`api.polar.sh`), the payment provider, to confirm it is valid. Nothing else is sent, and without a licence key no request is made at all. No host permission is requested for this. Details are in [PRIVACY.md](PRIVACY.md).

| Permission | Why |
| --- | --- |
| `activeTab` | Temporary access to the current tab, only after you click the button or press the shortcut |
| `scripting` | Runs one bundled function in that tab to read its HTML, title and selection |
| `storage` | Saves your settings (and, for Pro, the licence key and the clip history on the device) |
| `<all_urls>` (optional) | Asked for only when you start a Pro "All tabs" batch clip. Never granted at install |

## Develop

Built with [WXT](https://wxt.dev) and plain TypeScript. Needs Node, [pnpm](https://pnpm.io) and, for the unit tests, [Bun](https://bun.sh).

| Command | What it does |
| --- | --- |
| `pnpm install` | Install dependencies |
| `pnpm dev` | Run the extension in a browser with live reload |
| `pnpm build` | Build for production into `.output/chrome-mv3` |
| `pnpm build:dev` | Development build into `.output/chrome-mv3-dev` (used by the browser tests) |
| `pnpm zip` | Build and package the store zip |
| `pnpm compile` | Type-check |
| `bun test` | Run the unit tests |
| `pnpm e2e` | Headless browser tests; needs `pnpm build` and `pnpm build:dev` first |
| `pnpm icons` | Regenerate the PNG icons from `assets/icon.svg` |

Where things are:

- `utils/markdown.ts`: the pure HTML to Markdown function, the header template and the stats.
- `utils/tables.ts`: how tables are written (GFM table, label list or plain blocks).
- `utils/fixtures`: hand-written pages that reproduce Wikipedia, MDN and web.dev structures for the unit tests.
- `utils/pro-config.ts`, `utils/license-provider.ts`, `utils/pro.ts`: the Pro tier and its licence check.
- `utils/clip.ts`: article, selection and full-page extraction from a page snapshot.
- `utils/capture.ts`: the function injected into the tab.
- `entrypoints/popup`: the popup.
- `e2e/run.mjs`: browser tests and the raw screenshots in `store/raw`.

Development builds add a host permission for `http://localhost/*` and accept `?tabUrl=`, `?fixtureUrl=` and `?batchNoPrompt` on the popup page so that the tests can run without a toolbar click. None of that is in the production build; `pnpm e2e` checks it. The browser tests answer the licence requests themselves, except one that sends an obviously fake key to the real server to confirm the "not valid" message.

### Website, store images and video

- `docs/`: the website, served by GitHub Pages at <https://png261.github.io/pagelift/>. Plain HTML and CSS with no build step. The Chrome Web Store address is the `STORE_URL` constant at the top of `docs/site.js`.
- `store/`: the Chrome Web Store listing text (`listing.md`), screenshots and promo tiles. `node store/build/capture.mjs` takes fresh popup captures from the development build using the demo pages in `store/build/pages`, and `node store/build/compose.mjs` builds the store images and the site images from them.
- `video/`: the source of the promo film. `node video/build.mjs` records the voiceover from `narration.json`, checks the layout and renders the film into `docs/assets`. It needs the explainer-video engine in `~/.cache/doorlessai/explainer-video`, ffmpeg, and a Python environment in `video/.venv` with `edge-tts numpy scipy pillow`.

## Licence

[MIT](LICENSE)
