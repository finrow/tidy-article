globalThis.__TIDY_PAGE_PREPARATION__ = (async () => {
  const hostname = location.hostname.replace(/^www\./i, "").toLowerCase();
  const isAppleMobileDevice = /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const isMobileWsj = (hostname === "wsj.com" || hostname.endsWith(".wsj.com")) &&
    (isAppleMobileDevice || window.innerWidth <= 700);

  if (!isMobileWsj) return { prepared: false, reason: "not-mobile-wsj" };

  try {
    const articleData = JSON.parse(document.querySelector("#__NEXT_DATA__")?.textContent || "null")?.props?.pageProps?.articleData;
    const embeddedParagraphs = articleData?.flattenedBody?.filter((block) => block?.type === "paragraph" && block.fragmentId !== "write_to") || [];
    const embeddedWords = embeddedParagraphs.reduce((total, block) => total + (block.content || [])
      .reduce((sum, part) => sum + String(part?.text || "").trim().split(/\s+/).filter(Boolean).length, 0), 0);
    if (embeddedParagraphs.length >= 2 && embeddedWords >= 50) {
      return {
        prepared: true,
        source: "embedded-story-data",
        paragraphs: embeddedParagraphs.length,
        words: embeddedWords
      };
    }
  } catch (_) {}

  const originalX = window.scrollX;
  const originalY = window.scrollY;
  const documentElement = document.documentElement;
  const previousScrollBehavior = documentElement.style.scrollBehavior;
  const wait = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));
  const pageHeight = () => Math.max(
    documentElement.scrollHeight,
    document.body?.scrollHeight || 0
  );
  const articleParagraphCount = () => document.querySelectorAll(
    "article p, main [itemprop='articleBody'] p, main [data-testid*='article'] p, main p"
  ).length;

  let previousHeight = pageHeight();
  let previousParagraphs = articleParagraphCount();
  let stablePulses = 0;

  try {
    documentElement.style.scrollBehavior = "auto";

    // Mobile WSJ adds article sections when the end of the mounted story reaches
    // the viewport. Briefly pulse the end into view, immediately restore the
    // reader's position, and wait there for the next section. This triggers the
    // loader without visibly marching the phone through the whole page.
    for (let pulse = 0; pulse < 6 && stablePulses < 1; pulse += 1) {
      const height = pageHeight();
      const viewportHeight = Math.max(320, window.innerHeight || 0);
      const maximumY = Math.max(0, height - viewportHeight);

      window.scrollTo(0, maximumY);
      window.dispatchEvent(new Event("scroll"));
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      window.scrollTo(originalX, originalY);

      let nextHeight = pageHeight();
      let nextParagraphs = articleParagraphCount();
      for (let check = 0; check < 8 && nextHeight === height && nextParagraphs === previousParagraphs; check += 1) {
        await wait(70);
        nextHeight = pageHeight();
        nextParagraphs = articleParagraphCount();
      }

      if (Math.abs(nextHeight - previousHeight) < 8 && nextParagraphs === previousParagraphs) {
        stablePulses += 1;
      } else {
        stablePulses = 0;
        await wait(100);
      }
      previousHeight = nextHeight;
      previousParagraphs = nextParagraphs;
    }

    return {
      prepared: true,
      paragraphs: previousParagraphs,
      height: previousHeight
    };
  } finally {
    window.scrollTo(originalX, originalY);
    documentElement.style.scrollBehavior = previousScrollBehavior;
    await wait(120);
  }
})();

globalThis.__TIDY_PAGE_PREPARATION__;
