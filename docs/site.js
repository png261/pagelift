// The one place that holds the Chrome Web Store address.
// While it is empty, every install button reads "Coming soon to the Chrome Web Store" and links to the GitHub repository.
const STORE_URL = 'https://chromewebstore.google.com/detail/ohoffpacebjmocbjbccigngilneglaec';

if (STORE_URL) {
  for (const link of document.querySelectorAll('a[data-store]')) {
    link.href = STORE_URL;
    link.rel = 'noopener';
    const label = link.querySelector('[data-store-label]');
    if (label) label.textContent = 'Add to Chrome';
    const note = link.querySelector('[data-store-note]');
    if (note) note.hidden = false;
  }
}
