# Tidy Article PDF

Tidy Article PDF turns the article in the current browser tab into a clean, compact, two-column PDF preview. The project supports:

- Chrome on macOS as an unpacked extension.
- Safari on macOS as a Safari Web Extension app.
- Safari on iPhone and iPad through the included Xcode project.

The extension is local-only. It reads the tab only when its toolbar button is pressed, stores the temporary print job in extension storage, and does not upload article text. Subscriber articles must already be available in the signed-in browser session; the extension does not bypass paywalls.

## What it keeps and removes

The prepared document keeps the article title, subtitle, author and date metadata, links, lists, tables, quotations, and up to three useful images. It removes navigation, advertising, newsletter prompts, sharing controls, author biographies, copyright boilerplate, AI-summary boxes, and related-story or **Up Next** modules.

A clickable article URL appears on its own line directly below the subtitle (or below the title when there is no subtitle). The extension prefers a same-origin canonical URL from the publisher and removes known tracking parameters, URL fragments, and embedded credentials. Query parameters needed to identify the article, such as `id`, remain. Long addresses wrap within the column. The displayed URL and its link destination match in the preview and exported PDF.

The default preview uses:

- US Letter portrait with 0.5-inch margins.
- Two columns and a narrow gutter.
- Aptos with Avenir and Arial fallbacks.
- 10.5 pt body text.
- **No page target**, so the natural article length is visible first.

Optional page targets and the `A−`/`A+` controls can make the layout denser or larger. Links remain clickable in the PDF.

## Project contents

- `Source/tidy-article-pdf` — canonical cross-browser web-extension source for Chrome and Mac Safari.
- `Tidy Article PDF/Tidy Article PDF.xcodeproj` — iPhone and iPad Xcode project.
- The Xcode project bundles web-extension files directly from `Source/tidy-article-pdf`; there is no second resource copy.
- `Reinstall Tidy Article on iPhone.command` — rebuilds, renews signing when needed, installs on the iPhone or iPad you name, and reports the app and extension expiry dates.
- `Open Tidy Article PDF for iPhone and iPad.command` — opens the mobile project in Xcode.

Edit the canonical source once. Xcode packages those same files for iPhone and iPad.

## Install in Chrome on Mac

1. Open `chrome://extensions`.
2. Turn on **Developer mode**.
3. Choose **Load unpacked** and select `Source/tidy-article-pdf`.
4. Pin **Tidy Article PDF** from Chrome's Extensions menu.

After changing the source, return to `chrome://extensions` and press **Reload** on Tidy Article PDF. Existing preview tabs are static snapshots, so close them and create a new preview from the original article.

## Install in Safari on Mac

Safari packages the web extension inside a signed macOS app:

1. Install and open Xcode once.
2. Run `Source/tidy-article-pdf/make-safari-app.sh`.
3. Open the generated Xcode project, select the Apple development team for both targets, and press **Run** once.
4. In **Safari → Settings → Extensions**, enable **Tidy Article PDF**.

When replacing the Mac app, quit and reopen Safari so it stops the old extension process. The installed application and its extension must use stable bundle identifiers, or Safari will treat the replacement as a different extension.

## Install on iPhone or iPad

1. Double-click `Open Tidy Article PDF for iPhone and iPad.command`.
2. In Xcode, choose an Apple development team under **Signing & Capabilities** for both the app and extension targets if requested.
3. Connect and unlock the device, select it as the run destination, and press **Run**.
4. Open the installed **Tidy Article PDF** app once.
5. Open **Settings → Apps → Safari → Extensions → Tidy Article PDF** and enable **Allow Extension**.

Chrome on iPhone and iPad does not run Chrome extensions. Open articles in Safari on those devices.

## Use the extension

1. Open the complete article and sign in when it is subscriber-only.
2. Press the Tidy Article PDF toolbar button. On iPhone or iPad, open Safari's Page Menu, choose **Extensions**, and select **Tidy Article PDF**.
3. Review the preview and press **Print / Save PDF**.
4. On iPhone or iPad, use **Share** from the print screen to save the PDF to Files.

Browsers require the final save confirmation. The extension intentionally does not request invasive browser-debugging or silent-download permissions.

## Extraction design and current site handling

Extraction uses several layers so a site-specific change does not break the entire extension:

1. Dedicated publisher handling selects the real story boundary on The New York Times, The Wall Street Journal, STAT, and Business Wire.
2. WSJ pages use the complete story record embedded in the signed-in page when available. This avoids mobile lazy-loading, visible scrolling, truncated opening paragraphs, author biographies, and **Up Next** recommendations.
3. Standard article markup such as `articleBody`, `article`, and common content containers is used next.
4. A conservative generic scorer is the final fallback for news sites and press releases.
5. Shared cleanup removes duplicate images and non-story modules before the preview is rendered.

Endpoints News, BioCentury, Fierce Biotech, and other specialist publications currently use the semantic or generic layers unless a dedicated adapter is added. The recommended hardening process is to capture a signed-in fixture from each publication, add a narrow adapter only where necessary, and run the same fixture on desktop, iPhone, and iPad viewport sizes.

## Testing

The browser regression suite covers:

- Natural two-column pagination and paragraph flow.
- Duplicate-image removal.
- WSJ full-story extraction from embedded page data.
- WSJ mobile lazy-loading fallback.
- Removal of biographies, copyright text, AI summaries, and recommendations.
- New York Times article-body selection.
- Touch-ready mobile controls.
- Clean source URLs, canonical-address selection, and long-link wrapping on desktop, iPhone and iPad layouts.

Run the suite from a system that has Node.js, Chrome, and Playwright (`npm install playwright`, or point `PLAYWRIGHT_MODULE` at an existing copy):

```sh
node "Source/tidy-article-pdf/tests/smoke.mjs" \
  "file://$PWD/Source/tidy-article-pdf/tests/fixtures.html"
```

The browser suite creates one temporary directory and removes its generated PDFs and browser profile when finished. It checks extraction and layout in Chrome; it does not prove that the iPhone Safari extension is enabled.

An unsigned simulator build can be checked with:

```sh
TIDY_BUILD_DIR="$(mktemp -d "${TMPDIR:-/tmp}/tidy-article-build.XXXXXX")"
trap 'rm -rf -- "$TIDY_BUILD_DIR"' EXIT
xcodebuild -project "Tidy Article PDF/Tidy Article PDF.xcodeproj" \
  -scheme "Tidy Article PDF" \
  -configuration Debug \
  -sdk iphonesimulator \
  -derivedDataPath "$TIDY_BUILD_DIR" \
  CODE_SIGNING_ALLOWED=NO build
```

## Signing and renewal on iPhone

With Apple's free **Personal Team**, device provisioning profiles last seven days. After expiry, iOS may say **“Tidy Article PDF” Is No Longer Available**, and Safari cannot run its extension. This is a signing problem; changing JavaScript or updating iOS does not extend the profile.

Run `Reinstall Tidy Article on iPhone.command` with the device's name as Xcode shows it, while the device is unlocked and connected by USB or paired on the local network:

```sh
./"Reinstall Tidy Article on iPhone.command" "My iPhone"
```

To make the script double-clickable, put that name on the first line of a file called `.device-name` beside it (the file is git-ignored). The same script installs on an iPad; pass the iPad's name instead. The script rebuilds using Xcode's saved account, installs over the existing app, and prints the actual expiry for both the app and extension. Xcode may reuse a still-valid profile, so always read the reported dates. Temporary build files are removed automatically.

If iOS asks for developer trust, open **Settings → General → VPN & Device Management**, select your developer Apple Account, and tap **Trust** or **Verify App**. Open Tidy Article once, then check **Settings → Apps → Safari → Extensions** if it is missing from Safari.

A paid Apple Developer Program membership enables other signing and distribution options. Development builds still have expiry dates; an App Store release requires separate distribution setup and review.

Apple's explanation: https://developer.apple.com/help/account/basics/about-your-developer-account

## Troubleshooting

- **An old error or truncated preview remains:** close the preview tab, reload the original article, and invoke the extension again. Preview tabs do not update themselves.
- **Only part of a subscriber article appears:** confirm that the full article is available in the same signed-in tab. Reader views or publisher apps may expose different markup than the normal website.
- **Safari still uses an old build:** replace the host app, open it once, then quit and reopen Safari. Confirm only one copy of the extension is installed.
- **Chrome still uses an old build:** reload the unpacked extension at `chrome://extensions`.
- **A publisher adds biographies or recommendations:** save the article URL and a screenshot, then add a regression fixture before changing extraction rules.
- **Print headers or footers appear:** turn off **Headers and footers** in the browser's print dialog.

## Maintenance principles

- Prefer structured article records and semantic markup over visual scrolling.
- Keep publisher rules narrow so a fix for one site cannot damage another.
- Never include content that is not already delivered to the signed-in page.
- Add a regression fixture for every publisher-specific bug.
- Test the same extraction source in Chrome, Mac Safari, iPhone Safari, and iPad Safari before release.

## License

MIT.
