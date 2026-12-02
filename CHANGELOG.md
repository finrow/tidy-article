# Change log

## 2026-09-28 — 1.0.2 (3)

- Added the full clickable article URL directly below the subtitle, or below the title when no subtitle is present, on every platform.
- Prefer same-origin publisher canonical addresses and strip known tracking parameters, fragments and credentials from both the visible URL and its link. Preserve article-identifying query fields.
- Wrap long URLs inside the PDF column and clean URLs in saved jobs from older versions.
- Added regression coverage for canonical URLs, campaign and click tracking, required query parameters, unsafe addresses and long-link wrapping at desktop, iPhone and iPad sizes.

Validation: the complete browser regression suite passed, including eight source-URL cases at three viewport sizes. A generated PDF was visually reviewed; its printed URL and PDF link annotation both contain the clean address. Signed Mac and iOS builds passed signature/resource checks. Mobile launch checks were blocked by locked devices, so Safari previews on iPhone and iPad were not checked. Chrome uses the updated shared source; reload its unpacked extension to refresh the active version. Branded headless Chrome did not expose an extension service worker, so the suite did not verify toolbar invocation.

## 2026-09-27 — 1.0.1 (2)

- Consolidated duplicate project copies into one.
- Pointed Xcode at the canonical extension source and removed the duplicate mobile resources.
- Renewed expired Personal Team profiles and rebuilt with Xcode 27 for iPhone and iPad.
- Added iPhone and iPad reinstall commands that report actual provisioning expiry and clean their build files.
- Made the browser test suite clean up its temporary PDFs and browser profile.


## 2026-08-25

- Added the signed iPhone and iPad Safari Web Extension project.
- Made **No page target** the default so previews show their natural length.
- Improved two-column paragraph continuation and reduced avoidable column gaps.
- Removed duplicate lead images and capped retained article images.
- Added dedicated New York Times story-body selection and removal of ad labels and author profiles.
- Reworked WSJ extraction to use the complete story record embedded in a signed-in page when available.
- Prevented WSJ author biographies, **Up Next** recommendations, AI summaries, copyright notices, and contact blocks from entering previews.
- Retained a lazy-loading fallback for older WSJ page layouts.
- Removed visible mobile scrolling from modern WSJ preparation, eliminating the associated delay and screen judder.
- Rebuilt and installed the corrected Safari extension on macOS, iPhone, and iPad.
- Added regression coverage for desktop, iPhone, and iPad-sized layouts, including full-story completion, links, images, boilerplate removal, and print pagination.

## Verification recorded on 2026-08-25

The regression suite passes the generic article fixture, WSJ DOM fallback, WSJ embedded-story extraction, iPhone and iPad lazy-loading fallback, New York Times selection, natural paragraph flow, duplicate-image removal, mobile controls, and extension packaging checks.
