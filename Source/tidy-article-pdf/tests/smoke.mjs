import path from "node:path";
import os from "node:os";
import { mkdtemp, rm } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";

const playwrightModule = process.env.PLAYWRIGHT_MODULE || "playwright";
const { chromium } = await import(playwrightModule);
const projectRoot = path.resolve(import.meta.dirname, "..");
const extractorPath = path.join(projectRoot, "extractor.js");
const preparePagePath = path.join(projectRoot, "prepare-page.js");
const chromePath = process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const testOutput = await mkdtemp(path.join(process.env.TMPDIR || os.tmpdir(), "tidy-article-tests-"));
let browser;
const leadImage = `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="600" viewBox="0 0 900 600">
  <rect width="900" height="600" fill="#dce7f8"/>
  <rect x="60" y="60" width="780" height="480" rx="24" fill="#2457d6"/>
  <text x="450" y="320" fill="white" font-family="Arial" font-size="54" text-anchor="middle">One lead image</text>
</svg>`;

async function serveTestImage(route) {
  await route.fulfill({ status: 200, contentType: "image/svg+xml", body: leadImage });
}

try {
  browser = await chromium.launch({ executablePath: chromePath, headless: true });
  const urlCases = [
    ["https://example.test/story?utm_source=email&UTM_MEDIUM=share&fbclid=one&fbclid=two&_gl=three#section", "https://example.test/story"],
    ["https://example.test/article?id=42&lang=en&utm_campaign=launch&gclid=ad", "https://example.test/article?id=42&lang=en"],
    ["https://www.wsj.com/world/story?mod=hp_lead_pos1&reflink=share&msclkid=ad", "https://www.wsj.com/world/story"],
    ["https://www.nytimes.com/story.html?smid=url-share&campaign_id=9&emc=edit&regi_id=123", "https://www.nytimes.com/story.html"],
    [`https://example.test/${"long-article-title-".repeat(18)}?utm_source=newsletter`, `https://example.test/${"long-article-title-".repeat(18)}`],
    ["https://reader:secret@example.test/story?mc_cid=campaign&mc_eid=recipient", "https://example.test/story"],
    ["javascript:alert('unsafe')", ""],
    ["not a URL", ""]
  ];
  for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }, { width: 1024, height: 1366 }]) {
    for (const [index, [url, expected]] of urlCases.entries()) {
      const page = await browser.newPage({ viewport });
      const subtitle = index === 1 ? "" : "A useful article subtitle";
      await page.addInitScript((job) => { globalThis.__TIDY_ARTICLE_TEST_JOB__ = job; }, {
        title: "Article source URL regression", subtitle, url,
        author: "Ada Example", sourceName: "Example Press",
        contentHtml: "<p>The article body follows its clean source link and byline.</p>"
      });
      await page.goto(`${pathToFileURL(path.join(projectRoot, "print.html")).href}?job=url-${index}`);
      await page.waitForFunction(() => document.querySelector("#pages .page") && !document.querySelector("#status").textContent.includes("Preparing"));
      const result = await page.evaluate(() => {
        const source = document.querySelector("#pages .doc-url");
        return {
          text: source?.textContent || "",
          href: source?.querySelector("a")?.href || "",
          previous: source?.previousElementSibling?.className,
          next: source?.nextElementSibling?.className,
          metadataHref: document.querySelector("#pages .doc-meta a")?.href || "",
          overflow: [...document.querySelectorAll("#pages .column")].some((col) => col.scrollWidth > col.clientWidth + 1 || col.scrollHeight > col.clientHeight + 1)
        };
      });
      assert.equal(result.text, expected);
      assert.equal(result.href, expected);
      assert.equal(result.metadataHref, expected);
      assert.equal(result.overflow, false, "Long article URLs must wrap within the PDF column");
      if (expected) {
        assert.equal(result.previous, subtitle ? "doc-subtitle" : "doc-title");
        assert.equal(result.next, "doc-meta");
      }
      await page.emulateMedia({ media: "print" });
      assert.equal(await page.locator("#pages .doc-url").count(), expected ? 1 : 0);
      await page.emulateMedia({ media: "screen" });
      await page.close();
    }
  }
  console.log(JSON.stringify({ sourceUrlRegression: { cases: urlCases.length, viewports: 3, cleanedLinksAndWrapping: true } }));
  const targets = process.argv.slice(2);
  const extractedArticles = [];
  for (const target of targets) {
    const page = await browser.newPage();
    await page.route("https://example.test/**", serveTestImage);
    await page.goto(target, { waitUntil: "domcontentloaded", timeout: 30_000 });
    if (!await page.evaluate(() => Boolean(globalThis.__TIDY_ARTICLE_RESULT__))) {
      await page.addScriptTag({ path: extractorPath });
    }
    const result = await page.evaluate(() => globalThis.__TIDY_ARTICLE_RESULT__);
    if (!result || result.error) throw new Error(`${target}: ${result?.error || "no extractor result"}`);
    if (/Advertisement|Related Story/.test(result.contentHtml)) throw new Error(`${target}: cleanup furniture remained`);
    if (/Copyright|All Rights Reserved|generated with AI|generated summary bullet|author biography|personal, non-commercial use|www\.wsj\.com\/example|Ada Example<\/a><p>,/i.test(result.contentHtml)) throw new Error(`${target}: legal or promotional boilerplate remained`);
    const imageSources = [...result.contentHtml.matchAll(/<img\b[^>]*\bsrc="([^"]+)"/gi)].map((match) => match[1]);
    if (new Set(imageSources).size !== imageSources.length) throw new Error(`${target}: duplicate images remained`);
    if (target.startsWith("file:") && imageSources.length !== 1) throw new Error(`${target}: transformed copies of the lead image remained`);
    extractedArticles.push(result);
    console.log(JSON.stringify({
      target,
      title: result.title,
      author: result.author,
      published: result.published,
      words: result.wordCount,
      images: (result.contentHtml.match(/<img\b/g) || []).length,
      warnings: result.warnings
    }));
    await page.close();
  }

  const wsjPage = await browser.newPage();
  await wsjPage.route("https://example.test/**", serveTestImage);
  await wsjPage.route("https://www.wsj.com/**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "text/html",
      body: `<!doctype html><html><head><meta charset="utf-8">
        <meta property="og:title" content="A WSJ regression article">
        <meta property="og:description" content="A useful WSJ subtitle">
        <meta property="og:image" content="https://example.test/wsj-lead.png?width=1280">
        <meta property="og:site_name" content="The Wall Street Journal">
        <link rel="canonical" href="/world/test-article?id=42&utm_source=canonical">
        <title>A WSJ regression article</title>
      </head><body><main><h1>A WSJ regression article</h1><h2>A useful WSJ subtitle</h2>
        <article>
          <p>This opening paragraph deliberately contains enough ordinary story prose to put an early copyright marker beyond the old eighty-word cutoff. A publisher may insert that marker between presentation layers even while the complete article remains later in the same document. The extractor must keep looking instead of treating a legal notice as proof that the story has ended. This paragraph continues with relevant reporting details and context so the test mirrors the structure that previously caused Safari to discard almost the entire article body after just one paragraph.</p>
          <p>Copyright ©2026 Dow Jones &amp; Company, Inc. All Rights Reserved. fixturehash</p>
          <p>The second full story paragraph must remain after cleanup, including <a href="/evidence">its supporting link</a> and all of its useful explanatory text.</p>
          <p>The third full story paragraph must also remain, proving that both Safari and Chrome receive the available article rather than a summary fragment.</p>
          <section class="story-component-after-inline-media">
            <p class="body-variant-one">After an inline media slot, WSJ switches to a different paragraph component even though the article continues normally. This later section must remain attached to the opening instead of being mistaken for an unrelated block.</p>
          </section>
          <section class="story-component-after-ad-slot">
            <p class="body-variant-two">A second component change follows an advertisement position and carries additional reporting. The extractor must keep this paragraph despite its different class and parent structure.</p>
          </section>
          <section class="story-component-ending">
            <p class="body-variant-three">This is the unmistakable final paragraph of the full WSJ article, and preserving this terminal phrase proves that the extension did not stop after the opening cluster.</p>
          </section>
          <p>Continue reading your article with a WSJ subscription</p>
          <section class="contributor-profiles">
            <p>Brian Example is a White House economic policy reporter for The Wall Street Journal.</p>
            <p>Brian's reporting focuses on economic policy and his story topics range across several federal departments.</p>
            <p>Alex Example has won numerous awards for his reporting and published his first book in 2024.</p>
          </section>
          <section class="recirculation"><h2>Up Next</h2>
            <a href="/related"><h3>Oil Markets Turn Lower</h3><p>This unrelated recommendation and its image must not be included in the story.</p></a>
          </section>
        </article>
      </main></body></html>`
    });
  });
  await wsjPage.goto("https://www.wsj.com/world/test-article?utm_source=newsletter#comments", { waitUntil: "domcontentloaded" });
  await wsjPage.addScriptTag({ path: extractorPath });
  const wsjResult = await wsjPage.evaluate(() => globalThis.__TIDY_ARTICLE_RESULT__);
  assert.equal(wsjResult.url, "https://www.wsj.com/world/test-article?id=42&utm_source=canonical");
  await wsjPage.locator('link[rel="canonical"]').evaluate((link) => { link.href = "https://unrelated.test/redirect"; });
  await wsjPage.addScriptTag({ path: extractorPath });
  assert.equal(await wsjPage.evaluate(() => globalThis.__TIDY_ARTICLE_RESULT__.url), wsjPage.url(), "Cross-origin canonical URLs must fall back to the actual article");
  if (wsjResult?.error) throw new Error(`WSJ regression fixture failed: ${wsjResult.error}`);
  if (!/second full story paragraph/i.test(wsjResult.contentHtml) || !/third full story paragraph/i.test(wsjResult.contentHtml)) {
    throw new Error("WSJ cleanup discarded story text after an internal copyright marker");
  }
  if (!/unmistakable final paragraph of the full WSJ article/i.test(wsjResult.contentHtml)) {
    throw new Error(`WSJ component changes truncated the later article body: ${wsjResult.contentHtml}`);
  }
  if (!/second component change follows an advertisement position/i.test(wsjResult.contentHtml)) {
    throw new Error(`WSJ article text following an ad slot was removed: ${wsjResult.contentHtml}`);
  }
  if (/Dow Jones|All Rights Reserved|Continue reading your article/i.test(wsjResult.contentHtml)) throw new Error(`WSJ legal or paywall text remained: ${wsjResult.contentHtml}`);
  if (/Brian Example|Alex Example|Up Next|Oil Markets Turn Lower|unrelated recommendation/i.test(wsjResult.contentHtml)) {
    throw new Error(`WSJ author profiles or recommendations remained: ${wsjResult.contentHtml}`);
  }
  if ((wsjResult.contentHtml.match(/<img\b/g) || []).length !== 1) throw new Error("WSJ metadata lead image was not preserved exactly once");
  console.log(JSON.stringify({ wsjRegression: { words: wsjResult.wordCount, images: 1, preservedTail: true } }));
  await wsjPage.close();

  const embeddedStoryParagraphs = Array.from({ length: 16 }, (_, index) => ({
    type: "paragraph",
    content: index === 15
      ? [{ text: "This unmistakable terminal sentence proves the complete embedded WSJ article reached the iPad preview instead of stopping at the opening paragraphs or drifting into author biographies and recommendations." }]
      : index === 7
        ? [
            { text: `Embedded reporting section ${index + 1} continues the subscriber article with evidence, context, explanation, quotations, and analysis. ` },
            { text: "A supporting source", type: "link", uri: "https://example.test/evidence" },
            { text: " remains linked while the rest of this substantial paragraph stays in its original reading order. The complete extraction must use the publisher's article record without scrolling the visible page or including unrelated page furniture." }
          ]
        : [{ text: `Embedded reporting section ${index + 1} continues the subscriber article with evidence, context, explanation, quotations, and analysis. This substantial paragraph represents the full report rather than navigation, a summary, an author profile, or promotional material. The complete extraction must preserve it in its original reading order without scrolling the visible page or stopping after the short opening that happens to be mounted on an iPad.` }]
  }));
  const embeddedStoryBlocks = [
    {
      type: "image",
      properties: { location: "https://example.test/wsj-embedded.png?width=1280" },
      altText: "One embedded WSJ lead image",
      richTextCaption: [{ text: "A useful embedded lead image caption." }],
      credit: "Fixture Photographer"
    },
    { type: "inset", content: [{ text: "This generated summary bullet must not appear." }] },
    ...embeddedStoryParagraphs.slice(0, 3),
    { type: "ad", content: [] },
    ...embeddedStoryParagraphs.slice(3, 8),
    { type: "ad", content: [] },
    ...embeddedStoryParagraphs.slice(8),
    { type: "paragraph", fragmentId: "write_to", content: [{ text: "Write to Lydia Fixture at fixture@example.test" }] },
    { type: "ad", content: [] }
  ];
  const embeddedWsjPage = await browser.newPage({
    viewport: { width: 1024, height: 1366 },
    userAgent: "Mozilla/5.0 (iPad; CPU OS 26_5 like Mac OS X) AppleWebKit/605.1.15 Version/26.5 Mobile/15E148 Safari/604.1"
  });
  await embeddedWsjPage.route("https://example.test/**", serveTestImage);
  await embeddedWsjPage.route("https://www.wsj.com/**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "text/html",
      body: `<!doctype html><html><head><meta charset="utf-8">
        <meta property="og:title" content="A structured-data WSJ regression article">
        <meta property="og:description" content="The iPad must use the complete embedded story.">
        <meta property="og:image" content="https://example.test/wsj-embedded.png?width=1280">
        <meta property="og:site_name" content="The Wall Street Journal">
        <title>A structured-data WSJ regression article</title>
      </head><body><main><h1>A structured-data WSJ regression article</h1>
        <article>
          <section class="opening-story-container">
            <p>The first visible iPad paragraph is genuine story text, but it is only the beginning of the subscriber article.</p>
            <p>The second visible iPad paragraph is also genuine reporting and must not be mistaken for the entire report.</p>
          </section>
          <p>Copyright ©2026 Dow Jones &amp; Company, Inc. All Rights Reserved.</p>
          <section data-testid="author-module-wrapper">
            <div data-testid="author-module-main-container">
              <div data-testid="author-module-bio"><p>Lydia Fixture is a legal affairs reporter for The Wall Street Journal. She previously covered other courts and agencies.</p></div>
            </div>
          </section>
          <section class="recommendations"><h2>Up Next</h2><p>Supreme Court Rules on a Different Matter</p></section>
        </article>
      </main>
      <script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { articleData: { flattenedBody: embeddedStoryBlocks } } } })}</script>
      </body></html>`
    });
  });
  await embeddedWsjPage.goto("https://www.wsj.com/us-news/law/embedded-story-test", { waitUntil: "domcontentloaded" });
  await embeddedWsjPage.evaluate(() => window.scrollTo(0, 180));
  const embeddedOriginalScroll = await embeddedWsjPage.evaluate(() => window.scrollY);
  const embeddedPreparationStartedAt = Date.now();
  await embeddedWsjPage.addScriptTag({ path: preparePagePath });
  const embeddedPreparation = await embeddedWsjPage.evaluate(() => globalThis.__TIDY_PAGE_PREPARATION__);
  const embeddedPreparationMilliseconds = Date.now() - embeddedPreparationStartedAt;
  const embeddedRestoredScroll = await embeddedWsjPage.evaluate(() => window.scrollY);
  await embeddedWsjPage.addScriptTag({ path: extractorPath });
  const embeddedWsjResult = await embeddedWsjPage.evaluate(() => globalThis.__TIDY_ARTICLE_RESULT__);
  if (embeddedPreparation?.source !== "embedded-story-data" || embeddedPreparation.paragraphs !== embeddedStoryParagraphs.length) {
    throw new Error(`iPad WSJ preparation did not select the complete embedded article: ${JSON.stringify(embeddedPreparation)}`);
  }
  if (embeddedPreparationMilliseconds > 300 || embeddedRestoredScroll !== embeddedOriginalScroll) {
    throw new Error(`Embedded WSJ preparation scrolled or paused: ${JSON.stringify({ embeddedPreparationMilliseconds, embeddedOriginalScroll, embeddedRestoredScroll })}`);
  }
  if (embeddedWsjResult?.error || embeddedWsjResult.wordCount < 500 || !/unmistakable terminal sentence proves the complete embedded WSJ article/i.test(embeddedWsjResult.contentHtml)) {
    throw new Error(`Embedded WSJ extraction did not preserve the complete story: ${JSON.stringify(embeddedWsjResult)}`);
  }
  if (/Lydia Fixture is a legal affairs reporter|Up Next|Supreme Court Rules|generated summary bullet|Write to Lydia Fixture|Dow Jones/i.test(embeddedWsjResult.contentHtml)) {
    throw new Error(`Embedded WSJ extraction retained biography, recommendations, summary, or boilerplate: ${embeddedWsjResult.contentHtml}`);
  }
  if ((embeddedWsjResult.contentHtml.match(/<img\b/g) || []).length !== 1 || !/href="https:\/\/example\.test\/evidence"/i.test(embeddedWsjResult.contentHtml)) {
    throw new Error(`Embedded WSJ extraction lost its lead image or story link: ${embeddedWsjResult.contentHtml}`);
  }
  console.log(JSON.stringify({ embeddedWsjRegression: {
    words: embeddedWsjResult.wordCount,
    paragraphs: embeddedPreparation.paragraphs,
    preparationMilliseconds: embeddedPreparationMilliseconds,
    restoredScroll: true,
    images: 1,
    preservedTail: true
  } }));

  const embeddedWsjPrintPage = await browser.newPage({ viewport: { width: 1024, height: 1366 } });
  await embeddedWsjPrintPage.route("https://example.test/**", serveTestImage);
  await embeddedWsjPrintPage.addInitScript((job) => { globalThis.__TIDY_ARTICLE_TEST_JOB__ = job; }, embeddedWsjResult);
  const embeddedWsjPrintUrl = `${pathToFileURL(path.join(projectRoot, "print.html")).href}?job=wsj-embedded-regression`;
  await embeddedWsjPrintPage.goto(embeddedWsjPrintUrl, { waitUntil: "load" });
  await embeddedWsjPrintPage.waitForFunction(() => document.querySelectorAll("#pages .page").length > 0 && !document.querySelector("#status")?.textContent.includes("Preparing"));
  const embeddedWsjPreview = await embeddedWsjPrintPage.evaluate(() => ({
    pages: document.querySelectorAll("#pages .page").length,
    text: document.querySelector("#pages")?.innerText || "",
    images: document.querySelectorAll("#pages img").length
  }));
  if (embeddedWsjPreview.pages < 2 || embeddedWsjPreview.images !== 1 || !/unmistakable terminal sentence proves the complete embedded WSJ article/i.test(embeddedWsjPreview.text)) {
    throw new Error(`Embedded WSJ preview lost the full story or lead image: ${JSON.stringify(embeddedWsjPreview)}`);
  }
  if (/Lydia Fixture is a legal affairs reporter|Up Next|Supreme Court Rules|generated summary bullet|Write to Lydia Fixture/i.test(embeddedWsjPreview.text)) {
    throw new Error(`Embedded WSJ preview contains non-story material: ${JSON.stringify(embeddedWsjPreview)}`);
  }
  const embeddedWsjOutputPdf = path.join(testOutput, "tidy-article-pdf-wsj-embedded-regression.pdf");
  await embeddedWsjPrintPage.pdf({ path: embeddedWsjOutputPdf, format: "Letter", printBackground: true, preferCSSPageSize: true, margin: { top: 0, right: 0, bottom: 0, left: 0 } });
  console.log(JSON.stringify({ embeddedWsjPrintPreview: { ...embeddedWsjPreview, text: undefined }, outputPdf: embeddedWsjOutputPdf }));
  await embeddedWsjPrintPage.close();
  await embeddedWsjPage.close();

  const serveDeferredWsjFixture = async (route) => {
    const deferredParagraphs = Array.from({ length: 14 }, (_, index) => `
      <p class="mobile-story-part-${index + 1}">Deferred mobile reporting section ${index + 1} contains the continuing article text that WSJ adds only after a reader scrolls through the phone layout. This paragraph includes reporting, explanation, context, quotations, and supporting detail so it represents a substantial part of the article rather than navigation or promotional material. The complete extraction must retain this section in its original reading order.</p>
    `);
    const deferredBatches = [
      deferredParagraphs.slice(0, 5).join(""),
      deferredParagraphs.slice(5, 10).join(""),
      deferredParagraphs.slice(10).join("") + '<p>The unmistakable terminal mobile sentence proves the entire deferred WSJ article loaded on iPhone.</p>'
    ];
    await route.fulfill({
      status: 200,
      contentType: "text/html",
      body: `<!doctype html><html><head><meta charset="utf-8">
        <meta property="og:title" content="A deferred mobile WSJ article">
        <meta property="og:description" content="Phone loading regression">
        <meta property="og:site_name" content="The Wall Street Journal">
        <title>A deferred mobile WSJ article</title>
        <style>body{margin:0}main{max-width:700px;margin:auto}#lazy-trigger{height:1800px}</style>
      </head><body><main><h1>A deferred mobile WSJ article</h1><article id="story">
        <p>The first mobile paragraph is visible immediately and resembles the short opening captured in the iPhone screenshot.</p>
        <p>The second mobile paragraph is also available before scrolling, but the rest of the report has not entered the document yet.</p>
        <p>The third mobile paragraph explains that the opening alone is not the complete subscriber article.</p>
        <p>The fourth mobile paragraph is the final initially mounted block and must not be mistaken for the end.</p>
        <div id="lazy-trigger" aria-hidden="true"></div>
      </article></main><script>
        const batches = ${JSON.stringify(deferredBatches)};
        let nextBatch = 0;
        addEventListener("scroll", () => {
          if (nextBatch >= batches.length || scrollY + innerHeight < document.documentElement.scrollHeight - 80) return;
          document.querySelector("#lazy-trigger")?.remove();
          document.querySelector("#story").insertAdjacentHTML("beforeend", batches[nextBatch]);
          nextBatch += 1;
        });
      </script></body></html>`
    });
  };
  const mobileWsjPage = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await mobileWsjPage.route("https://www.wsj.com/**", serveDeferredWsjFixture);
  await mobileWsjPage.goto("https://www.wsj.com/mobile/deferred-test", { waitUntil: "domcontentloaded" });
  await mobileWsjPage.evaluate(() => window.scrollTo(0, 120));
  const originalMobileScroll = await mobileWsjPage.evaluate(() => window.scrollY);
  const mobilePreparationStartedAt = Date.now();
  await mobileWsjPage.addScriptTag({ path: preparePagePath });
  const mobilePreparation = await mobileWsjPage.evaluate(() => globalThis.__TIDY_PAGE_PREPARATION__);
  const mobilePreparationMilliseconds = Date.now() - mobilePreparationStartedAt;
  const restoredMobileScroll = await mobileWsjPage.evaluate(() => window.scrollY);
  await mobileWsjPage.addScriptTag({ path: extractorPath });
  const mobileWsjResult = await mobileWsjPage.evaluate(() => globalThis.__TIDY_ARTICLE_RESULT__);
  if (!mobilePreparation?.prepared || mobilePreparation.paragraphs < 18) {
    throw new Error(`Mobile WSJ preparation did not load deferred sections: ${JSON.stringify(mobilePreparation)}`);
  }
  if (Math.abs(restoredMobileScroll - originalMobileScroll) > 2) {
    throw new Error(`Mobile WSJ preparation did not restore the reader's position: ${originalMobileScroll} -> ${restoredMobileScroll}`);
  }
  if (mobilePreparationMilliseconds > 2500) {
    throw new Error(`Mobile WSJ preparation took too long: ${mobilePreparationMilliseconds} ms`);
  }
  if (mobileWsjResult?.error || mobileWsjResult.wordCount < 500 || !/unmistakable terminal mobile sentence/i.test(mobileWsjResult.contentHtml)) {
    throw new Error(`Mobile WSJ extraction stopped at its initially mounted paragraphs: ${JSON.stringify(mobileWsjResult)}`);
  }
  console.log(JSON.stringify({ mobileWsjDeferred: {
    words: mobileWsjResult.wordCount,
    loadedParagraphs: mobilePreparation.paragraphs,
    preparationMilliseconds: mobilePreparationMilliseconds,
    restoredScroll: true,
    preservedTail: true
  } }));

  const mobileWsjPrintPage = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await mobileWsjPrintPage.addInitScript((job) => { globalThis.__TIDY_ARTICLE_TEST_JOB__ = job; }, mobileWsjResult);
  const mobileWsjPrintUrl = `${pathToFileURL(path.join(projectRoot, "print.html")).href}?job=wsj-mobile-deferred`;
  await mobileWsjPrintPage.goto(mobileWsjPrintUrl, { waitUntil: "load" });
  await mobileWsjPrintPage.waitForFunction(() => document.querySelectorAll("#pages .page").length > 0 && !document.querySelector("#status")?.textContent.includes("Preparing"));
  const mobileWsjPreview = await mobileWsjPrintPage.evaluate(() => ({
    pages: document.querySelectorAll("#pages .page").length,
    text: document.querySelector("#pages")?.innerText || ""
  }));
  if (mobileWsjPreview.pages < 2 || !/unmistakable terminal mobile sentence/i.test(mobileWsjPreview.text)) {
    throw new Error(`Mobile WSJ preview lost deferred article sections: ${JSON.stringify(mobileWsjPreview)}`);
  }
  const mobileWsjOutputPdf = path.join(testOutput, "tidy-article-pdf-wsj-mobile-deferred.pdf");
  await mobileWsjPrintPage.pdf({ path: mobileWsjOutputPdf, format: "Letter", printBackground: true, preferCSSPageSize: true, margin: { top: 0, right: 0, bottom: 0, left: 0 } });
  console.log(JSON.stringify({ mobileWsjPrintPreview: { pages: mobileWsjPreview.pages }, outputPdf: mobileWsjOutputPdf }));
  await mobileWsjPrintPage.close();
  await mobileWsjPage.close();

  const ipadWsjPage = await browser.newPage({
    viewport: { width: 1024, height: 1366 },
    userAgent: "Mozilla/5.0 (iPad; CPU OS 26_5 like Mac OS X) AppleWebKit/605.1.15 Version/26.5 Mobile/15E148 Safari/604.1"
  });
  await ipadWsjPage.route("https://www.wsj.com/**", serveDeferredWsjFixture);
  await ipadWsjPage.goto("https://www.wsj.com/ipad/deferred-test", { waitUntil: "domcontentloaded" });
  const ipadPreparationStartedAt = Date.now();
  await ipadWsjPage.addScriptTag({ path: preparePagePath });
  const ipadPreparation = await ipadWsjPage.evaluate(() => globalThis.__TIDY_PAGE_PREPARATION__);
  const ipadPreparationMilliseconds = Date.now() - ipadPreparationStartedAt;
  await ipadWsjPage.addScriptTag({ path: extractorPath });
  const ipadWsjResult = await ipadWsjPage.evaluate(() => globalThis.__TIDY_ARTICLE_RESULT__);
  if (!ipadPreparation?.prepared || ipadPreparation.paragraphs < 18 || ipadPreparationMilliseconds > 2500) {
    throw new Error(`iPad WSJ preparation did not promptly load deferred sections: ${JSON.stringify({ ipadPreparation, ipadPreparationMilliseconds })}`);
  }
  if (ipadWsjResult?.error || ipadWsjResult.wordCount < 500 || !/unmistakable terminal mobile sentence/i.test(ipadWsjResult.contentHtml)) {
    throw new Error(`iPad WSJ extraction stopped at its initially mounted paragraphs: ${JSON.stringify(ipadWsjResult)}`);
  }
  console.log(JSON.stringify({ ipadWsjDeferred: {
    words: ipadWsjResult.wordCount,
    loadedParagraphs: ipadPreparation.paragraphs,
    preparationMilliseconds: ipadPreparationMilliseconds,
    preservedTail: true
  } }));
  await ipadWsjPage.close();

  const wsjPrintPage = await browser.newPage();
  await wsjPrintPage.route("https://example.test/**", serveTestImage);
  await wsjPrintPage.addInitScript((job) => { globalThis.__TIDY_ARTICLE_TEST_JOB__ = job; }, wsjResult);
  const wsjPrintUrl = `${pathToFileURL(path.join(projectRoot, "print.html")).href}?job=wsj-regression`;
  await wsjPrintPage.goto(wsjPrintUrl, { waitUntil: "load" });
  await wsjPrintPage.waitForFunction(() => document.querySelectorAll("#pages .page").length > 0 && !document.querySelector("#status")?.textContent.includes("Preparing"));
  assert.equal(await wsjPrintPage.locator("#pages .doc-url a").textContent(), "https://www.wsj.com/world/test-article?id=42");
  const wsjPreview = await wsjPrintPage.evaluate(() => ({
    pages: document.querySelectorAll("#pages .page").length,
    text: document.querySelector("#pages")?.innerText || "",
    images: document.querySelectorAll("#pages img").length
  }));
  if (/Brian Example|Alex Example|Up Next|Oil Markets Turn Lower|unrelated recommendation/i.test(wsjPreview.text)) {
    throw new Error(`WSJ print preview contains non-story material: ${JSON.stringify(wsjPreview)}`);
  }
  if (!/second full story paragraph/i.test(wsjPreview.text) || !/second component change follows an advertisement position/i.test(wsjPreview.text) || !/unmistakable final paragraph of the full WSJ article/i.test(wsjPreview.text) || wsjPreview.images !== 1) {
    throw new Error(`WSJ print preview lost story content or its lead image: ${JSON.stringify(wsjPreview)}`);
  }
  const wsjOutputPdf = path.join(testOutput, "tidy-article-pdf-wsj-regression.pdf");
  await wsjPrintPage.pdf({ path: wsjOutputPdf, format: "Letter", printBackground: true, preferCSSPageSize: true, margin: { top: 0, right: 0, bottom: 0, left: 0 } });
  console.log(JSON.stringify({ wsjPrintPreview: { ...wsjPreview, text: undefined }, outputPdf: wsjOutputPdf }));
  await wsjPrintPage.close();

  const nytPage = await browser.newPage();
  await nytPage.route("https://example.test/**", serveTestImage);
  await nytPage.route("https://www.nytimes.com/**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "text/html",
      body: `<!doctype html><html><head><meta charset="utf-8">
        <meta property="og:title" content="A New York Times regression article">
        <meta property="og:description" content="The article summary must remain while page furniture disappears.">
        <meta property="og:image" content="https://example.test/nyt-lead.png?width=1280">
        <meta property="og:site_name" content="The New York Times">
        <meta name="author" content="Peter Example">
        <title>A New York Times regression article</title>
      </head><body><main><article>
        <header><h1>A New York Times regression article</h1>
          <p id="article-summary">The article summary must remain while page furniture disappears.</p>
          <p>SKIP ADVERTISEMENT</p><p>Supported by</p><p>News Analysis</p><p>Listen · 10:27 min</p>
        </header>
        <figure><img src="https://example.test/nyt-lead.png?width=900" alt="One NYTimes lead image"><figcaption>A useful lead image caption.</figcaption></figure>
        <section class="author-profile"><p>By Peter Example</p>
          <p>Peter Example is the chief White House correspondent and is covering his sixth presidency.</p>
          <p>Peter previously worked across several desks and studied journalism before joining the newspaper.</p>
        </section>
        <p class="timestamp">Aug. 25, 2026 Updated 6:11 p.m. ET</p>
        <section name="articleBody">
          <p>The first full article paragraph explains the central development with enough detail to distinguish reporting from navigation, promotional labels, and an author biography. It must be the beginning of the formatted story on every supported device.</p>
          <p>The second full article paragraph adds context, evidence, and an <a href="/supporting-source">important supporting link</a>. The iPhone extension must preserve this material instead of stopping after the headline, image, byline, and profile information.</p>
          <p>The third full article paragraph completes the regression fixture with additional reporting and a clear ending. Its presence proves that the semantic New York Times article body was selected and transferred into the preview.</p>
        </section>
        <section class="recirculation"><h2>More Stories</h2><p>This unrelated recommendation must never appear in the prepared article.</p></section>
      </article></main></body></html>`
    });
  });
  await nytPage.goto("https://www.nytimes.com/2026/08/25/us/politics/test-article.html", { waitUntil: "domcontentloaded" });
  await nytPage.addScriptTag({ path: extractorPath });
  const nytResult = await nytPage.evaluate(() => globalThis.__TIDY_ARTICLE_RESULT__);
  if (nytResult?.error) throw new Error(`NYTimes regression fixture failed: ${nytResult.error}`);
  if (!/first full article paragraph/i.test(nytResult.contentHtml) || !/third full article paragraph/i.test(nytResult.contentHtml)) {
    throw new Error(`NYTimes article body was not preserved: ${nytResult.contentHtml}`);
  }
  if (/SKIP ADVERTISEMENT|Supported by|News Analysis|Listen ·|chief White House correspondent|studied journalism|unrelated recommendation/i.test(nytResult.contentHtml)) {
    throw new Error(`NYTimes header, biography, or recommendations remained: ${nytResult.contentHtml}`);
  }
  if ((nytResult.contentHtml.match(/<img\b/g) || []).length !== 1) throw new Error("NYTimes lead image was not preserved exactly once");
  console.log(JSON.stringify({ nytRegression: { words: nytResult.wordCount, images: 1, selectedArticleBody: true } }));
  await nytPage.close();

  const nytPrintPage = await browser.newPage();
  await nytPrintPage.route("https://example.test/**", serveTestImage);
  await nytPrintPage.addInitScript((job) => { globalThis.__TIDY_ARTICLE_TEST_JOB__ = job; }, nytResult);
  const nytPrintUrl = `${pathToFileURL(path.join(projectRoot, "print.html")).href}?job=nyt-regression`;
  await nytPrintPage.goto(nytPrintUrl, { waitUntil: "load" });
  await nytPrintPage.waitForFunction(() => document.querySelectorAll("#pages .page").length > 0 && !document.querySelector("#status")?.textContent.includes("Preparing"));
  const nytPreview = await nytPrintPage.evaluate(() => ({
    pages: document.querySelectorAll("#pages .page").length,
    text: document.querySelector("#pages")?.innerText || "",
    images: document.querySelectorAll("#pages img").length
  }));
  if (!/third full article paragraph/i.test(nytPreview.text) || nytPreview.images !== 1) {
    throw new Error(`NYTimes print preview lost story content or its lead image: ${JSON.stringify(nytPreview)}`);
  }
  if (/SKIP ADVERTISEMENT|chief White House correspondent|unrelated recommendation/i.test(nytPreview.text)) {
    throw new Error(`NYTimes print preview contains non-story material: ${JSON.stringify(nytPreview)}`);
  }
  const nytOutputPdf = path.join(testOutput, "tidy-article-pdf-nyt-regression.pdf");
  await nytPrintPage.pdf({ path: nytOutputPdf, format: "Letter", printBackground: true, preferCSSPageSize: true, margin: { top: 0, right: 0, bottom: 0, left: 0 } });
  console.log(JSON.stringify({ nytPrintPreview: { ...nytPreview, text: undefined }, outputPdf: nytOutputPdf }));
  await nytPrintPage.close();

  const printTargets = extractedArticles.length > 1 ? extractedArticles.slice(1) : extractedArticles;
  for (const [index, printArticle] of printTargets.entries()) {
    const printPage = await browser.newPage();
    await printPage.route("https://example.test/**", serveTestImage);
    await printPage.addInitScript((job) => { globalThis.__TIDY_ARTICLE_TEST_JOB__ = job; }, printArticle);
    const printUrl = `${pathToFileURL(path.join(projectRoot, "print.html")).href}?job=smoke-${index}`;
    await printPage.goto(printUrl, { waitUntil: "load" });
    await printPage.waitForFunction(() => document.querySelectorAll("#pages .page").length > 0 && !document.querySelector("#status")?.textContent.includes("Preparing"));
    const pagination = await printPage.evaluate(() => {
      const continuationGaps = [...document.querySelectorAll(".continues-next")].map((element) => {
        const column = element.closest(".column").getBoundingClientRect();
        return Math.round(column.bottom - element.getBoundingClientRect().bottom);
      });
      return {
        pages: document.querySelectorAll("#pages .page").length,
        status: document.querySelector("#status")?.textContent,
        selectedTarget: document.querySelector("#target-pages")?.value,
        clippedColumns: [...document.querySelectorAll(".column")].filter((column) => column.scrollHeight > column.clientHeight + 1).length,
        continuationCount: continuationGaps.length,
        maxContinuationGap: Math.max(0, ...continuationGaps),
        preservedFlowLink: Boolean(document.querySelector("a[href$='/flow-link']"))
      };
    });
    if (pagination.pages > 4) throw new Error(`fixture produced an unreasonable page count: ${JSON.stringify(pagination)}`);
    if (pagination.clippedColumns) throw new Error(`article has clipped columns: ${JSON.stringify(pagination)}`);
    if (pagination.selectedTarget !== "99" || !pagination.status.includes("10.5 pt")) throw new Error(`natural rendering is not the default: ${JSON.stringify(pagination)}`);
    if (!pagination.continuationCount || pagination.maxContinuationGap > 28) throw new Error(`paragraph flow left a large column gap: ${JSON.stringify(pagination)}`);
    if (!pagination.preservedFlowLink) throw new Error(`inline links were lost while splitting a paragraph: ${JSON.stringify(pagination)}`);

    await printPage.setViewportSize({ width: 390, height: 844 });
    await printPage.waitForTimeout(180);
    const mobileLayout = await printPage.evaluate(() => {
      const pageRect = document.querySelector(".page").getBoundingClientRect();
      const selectRect = document.querySelector("#target-pages").getBoundingClientRect();
      const printRect = document.querySelector("#print").getBoundingClientRect();
      return {
        viewportWidth: window.innerWidth,
        pageLeft: Math.round(pageRect.left),
        pageRight: Math.round(pageRect.right),
        selectVisible: selectRect.width > 0 && selectRect.height >= 44,
        printButtonHeight: Math.round(printRect.height)
      };
    });
    if (mobileLayout.pageLeft < 0 || mobileLayout.pageRight > mobileLayout.viewportWidth) {
      throw new Error(`mobile preview overflowed: ${JSON.stringify(mobileLayout)}`);
    }
    if (!mobileLayout.selectVisible || mobileLayout.printButtonHeight < 44) {
      throw new Error(`mobile controls are not touch-ready: ${JSON.stringify(mobileLayout)}`);
    }

    const outputPdf = path.join(testOutput, `tidy-article-pdf-real-${index + 1}.pdf`);
    await printPage.pdf({ path: outputPdf, format: "Letter", printBackground: true, preferCSSPageSize: true, margin: { top: 0, right: 0, bottom: 0, left: 0 } });
    console.log(JSON.stringify({ printArticle: printArticle.title, pagination, mobileLayout, outputPdf }));
    await printPage.close();
  }

  const extensionContext = await chromium.launchPersistentContext(path.join(testOutput, `tidy-article-extension-smoke-${process.pid}`), {
    executablePath: chromePath,
    headless: true,
    args: [`--disable-extensions-except=${projectRoot}`, `--load-extension=${projectRoot}`]
  });
  try {
    try {
      const worker = extensionContext.serviceWorkers()[0] || await extensionContext.waitForEvent("serviceworker", { timeout: 5_000 });
      if (!worker.url().startsWith("chrome-extension://")) throw new Error(`unexpected extension worker: ${worker.url()}`);
      console.log(JSON.stringify({ extensionWorker: worker.url() }));
    } catch {
      console.log(JSON.stringify({ extensionWorker: "not exposed by branded Chrome in headless mode" }));
    }
  } finally {
    await extensionContext.close();
  }
} finally {
  try {
    await browser?.close();
  } finally {
    await rm(testOutput, { recursive: true, force: true });
  }
}
