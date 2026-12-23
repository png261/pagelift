# PageLift privacy policy

Last updated: 23 December 2026

PageLift is a browser extension that converts the page you are viewing to Markdown. It collects no personal data and has no server of its own, no accounts and no analytics.

## What stays on your device

- **Page content.** The page is read only when you open PageLift on it, and it is converted inside your browser. Page content, page addresses and the Markdown that is produced are never sent anywhere.
- **Settings.** Your choices (clip mode, title and images switches, Pro options and header template) are saved with Chrome's `storage.sync`. If you use Chrome sync, Chrome copies them between your own browsers.
- **Licence (Pro only).** Your licence key, whether it was valid, and the time it was last checked are saved with `storage.sync`.
- **History (Pro only).** Your last 20 clips are saved with `storage.local`, on this device only. You can clear them in the popup.

## What is sent, and when

One thing only: **your Pro licence key is sent to Polar** (`api.polar.sh`), the company that handles payments and licences for PageLift.

- It is sent when you press **Activate**, and again about once a day while you use PageLift, to confirm that the licence is still valid.
- The request contains the licence key and the public identifiers of the PageLift product. It contains no page content, no addresses, no settings and no usage information.
- As with any internet request, Polar's servers see your IP address. Polar's handling of data is described in its own privacy policy at https://polar.sh/legal/privacy-policy.
- If you never enter a licence key, PageLift makes no network requests at all.

Buying Pro happens on Polar's website, outside the extension. The payment details you give there go to Polar, not to PageLift.

## What PageLift does not do

- No analytics, tracking, advertising or remote code.
- No sale or sharing of data with anyone.
- No access to pages in the background. Access to the current tab is given by your click. The optional access to all sites is requested only when a Pro user starts "Clip all tabs", and you can refuse it or withdraw it in Chrome's extension settings.

## Removing your data

Press **Remove licence** in the popup to delete the stored key. Removing the extension deletes everything it stored on the device.

## Contact

Questions: open an issue at https://github.com/png261/pagelift/issues.
