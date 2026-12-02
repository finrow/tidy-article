# Tidy Article PDF

Tidy Article PDF is a local-only browser button for turning the article in the current tab into a compact, two-column print layout. It removes page furniture, ads, newsletters, related-story cards, author biographies, and sharing controls; keeps the article's title, metadata, links, lists, and up to three useful images; renders the article at its natural length by default; and opens the browser's Print / Save as PDF dialog.

The extension does not upload article text anywhere. It reads only the tab on which you click it and keeps the temporary article data in browser extension storage for up to 24 hours.

## Extraction and publisher support

The extractor first uses narrow publisher-specific rules, then standard article markup, and finally a conservative generic content scorer. Dedicated handling currently covers The New York Times, The Wall Street Journal, STAT, and Business Wire.

For signed-in WSJ pages, the extension prefers the complete article record already embedded in the page. This avoids mobile scrolling and prevents an opening excerpt, author biography, AI-summary box, copyright notice, or **Up Next** module from being mistaken for the article. The extension never requests or reveals subscriber content that the current page did not already receive.

Endpoints News, BioCentury, Fierce Biotech, and other specialist publications use the semantic or generic layers unless a dedicated adapter is added. Add a saved regression fixture before introducing a publisher rule so a fix for one site cannot damage another.

## Install in Chrome

1. Open `chrome://extensions`.
2. Turn on **Developer mode**.
3. Click **Load unpacked** and choose this `tidy-article-pdf` folder.
4. Pin **Tidy Article PDF** from Chrome's Extensions menu.

## Use it

1. Open the complete article or press release. Sign in first if the article requires a subscription.
2. Click the **Tidy Article PDF** toolbar button.
3. The extension opens the finished two-column preview and the Print dialog. Choose **Save as PDF**.

The preview remains open if you cancel printing. There you can change the page target or adjust the type size, then use **Print / Save PDF** again.

## Install in Safari

Safari packages web extensions inside a small macOS app, so the first installation requires Xcode:

1. Install and open Xcode once.
2. Run `./make-safari-app.sh` from this folder in Terminal.
3. Open `build/safari/Tidy Article PDF/Tidy Article PDF.xcodeproj` under the main project folder in Xcode.
4. Select your Apple development team under **Signing & Capabilities**, then press **Run** once.
5. In Safari, open **Settings → Extensions** and enable **Tidy Article PDF**. Add it to the toolbar if Safari does not do so automatically.

After installation, using the Safari button is the same as Chrome.

## Formatting defaults

- US Letter portrait
- 0.5-inch margins
- Two columns with a narrow gutter
- Aptos, with Avenir and Arial fallbacks
- 10.5 pt body text with **No page target** selected by default
- Optional page targets reduce the type size as needed, down to 8.5 pt
- Links remain blue and clickable in the PDF
- The clean article URL appears below the subtitle, with known tracking fields and fragments removed; article-identifying query parameters remain
- Images are limited to a single-column width

The two supplied Enveda examples were used as the visual reference for these defaults.

## Important limitation

Browsers do not let ordinary extensions silently choose a PDF file location. The toolbar click can prepare the document and open Print, but saving the file still requires confirming **Save as PDF** in the system dialog. This avoids the invasive browser-debugging permission that a silent-download implementation would need.

## Troubleshooting

- **Only part of a subscriber article appears:** sign in, confirm the full story is visible in the tab, then click the button again. The extension does not bypass paywalls.
- **An old error or truncated preview remains:** close the preview tab, reload the original article, and invoke the extension again. Preview tabs are static snapshots.
- **A site-specific banner remains:** the generic extractor works across many news and press-release sites, with dedicated handling for The New York Times, WSJ, STAT, and Business Wire. Save an example URL and screenshot so its markup can be added to a regression fixture and narrow cleanup rule.
- **Safari still uses an old build:** replace the host app, open it once, and restart Safari. Make sure only one copy of the extension is registered.
- **Chrome still uses an old build:** press **Reload** for Tidy Article PDF on `chrome://extensions`.
- **The PDF is longer than desired:** choose a page target or use the `A−` control if you prefer denser type. The extension will not shrink below 8.5 pt automatically.
- **Print headers or footers appear:** disable the browser's **Headers and footers** option in the Print dialog.

## Maintenance

The iPhone/iPad Xcode project packages this canonical folder directly. No resource-copy synchronization is needed. The browser regression suite in `tests/smoke.mjs` covers natural paragraph flow, duplicate images, WSJ embedded full-story extraction, the WSJ lazy-loading fallback, biography and recommendation removal, New York Times article-body selection, and mobile controls.
