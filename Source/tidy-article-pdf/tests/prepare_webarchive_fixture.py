#!/usr/bin/env python3
"""Extract a webarchive's main HTML and add the local extractor smoke hook."""

from __future__ import annotations

import argparse
import plistlib
from pathlib import Path


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("webarchive", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--extractor", required=True, type=Path)
    args = parser.parse_args()

    with args.webarchive.open("rb") as stream:
        archive = plistlib.load(stream)
    resource = archive["WebMainResource"]
    html = resource["WebResourceData"].decode(resource.get("WebResourceTextEncodingName") or "utf-8", errors="replace")
    base = resource.get("WebResourceURL", "")
    hook = (
        f'<base href="{base}">'
        f'<script src="{args.extractor.resolve().as_uri()}"></script>'
        '<pre id="extractor-result"></pre>'
        '<script>document.querySelector("#extractor-result").textContent = '
        'JSON.stringify(globalThis.__TIDY_ARTICLE_RESULT__);</script>'
    )
    if "</body>" in html.lower():
        index = html.lower().rfind("</body>")
        html = html[:index] + hook + html[index:]
    else:
        html += hook
    args.output.write_text(html, encoding="utf-8")


if __name__ == "__main__":
    main()
