globalThis.__TIDY_ARTICLE_RESULT__ = (() => {
  const MAX_HTML_LENGTH = 2_500_000;
  const MAX_IMAGES = 3;
  const DROP_SELECTOR = [
    "script", "style", "noscript", "template", "iframe", "canvas", "svg",
    "video", "audio", "form", "button", "input", "select", "textarea",
    "nav", "aside", "[hidden]", "[aria-hidden='true']", "[role='advertisement']",
    "[class*='advert']", "[id*='advert']", "[class*='newsletter']",
    "[class~='ad']", "[class~='ads']", "[class~='ad-slot']", "[class~='ad-container']",
    "[class~='ad-wrapper']", "[class~='ad-unit']", "[class^='ad-']", "[class^='ad_']",
    "[id^='ad-']", "[id^='ad_']",
    "[class*='signup']", "[class*='sign-up']", "[class*='subscribe']",
    "[class*='recirc']",
    "[class*='recommended']", "[class*='related-story']", "[class*='social-share']",
    "[class*='sharing']", "[class*='outbrain']", "[class*='taboola']",
    "[class*='author-bio']", "[class*='authorBio']", "[class*='AuthorBio']",
    "[class*='author-profile']", "[class*='contributor-bio']", "[data-testid*='author-bio']",
    "[data-testid^='author-module']", "[class*='AuthorModule']",
    "[data-testid='byline']", "[data-testid='utility-bar']", "[class*='BylineContainer']",
    "[class*='AuthoringContainer']", "[class*='TimeTag']", "[class*='SnippetSignIn']"
  ].join(",");
  const ALLOWED = new Set([
    "P", "H2", "H3", "H4", "UL", "OL", "LI", "BLOCKQUOTE", "FIGURE",
    "FIGCAPTION", "IMG", "A", "STRONG", "B", "EM", "I", "U", "BR", "HR",
    "SUP", "SUB", "TABLE", "THEAD", "TBODY", "TFOOT", "TR", "TH", "TD", "CAPTION",
    "DIV", "SPAN", "CITE"
  ]);
  const DROP_TAGS = new Set([
    "SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "IFRAME", "CANVAS", "SVG",
    "VIDEO", "AUDIO", "FORM", "BUTTON", "INPUT", "SELECT", "TEXTAREA"
  ]);

  try {
    const metadata = collectMetadata();
    const known = extractKnownSite(metadata);
    const extracted = known || extractGeneric(metadata);
    if (!extracted?.root) throw new Error("I could not find a substantial article body on this page.");

    const cleaned = cleanClone(extracted.root);
    const container = document.createElement("div");

    if (extracted.lead) {
      const lead = cleanClone(extracted.lead);
      if (lead.textContent.trim()) {
        const leadWrapper = document.createElement("div");
        leadWrapper.className = "article-lead";
        leadWrapper.append(...lead.childNodes);
        container.append(leadWrapper);
      }
    }

    // Some sites place the lead figure inside the article body. In that case
    // `cleaned` already contains it, so prepending it would create two copies.
    if (extracted.figure && !extracted.root.contains(extracted.figure)) {
      const figure = cleanClone(extracted.figure);
      if (figure.querySelector("img")) container.append(figure);
    }
    container.append(...cleaned.childNodes);

    removeDuplicateTitle(container, metadata.title, extracted.title, metadata.subtitle, extracted.subtitle);
    removeJunkText(container);
    removeDuplicateImages(container);
    capImages(container, MAX_IMAGES);

    const safe = sanitize(container);
    const contentHtml = safe.innerHTML.slice(0, MAX_HTML_LENGTH);
    const wordCount = countWords(safe.textContent);
    const minimumWords = location.hostname.replace(/^www\./, "").endsWith("wsj.com") ? 50 : 80;
    if (wordCount < minimumWords) throw new Error("The page exposed too little article text to format. If it is subscriber-only, sign in and try again.");

    const warnings = [];
    if (wordCount < 450 && /paywall|restricted|metered|subscriber|logged out/i.test(document.body.className + " " + document.body.innerText.slice(0, 5000))) {
      warnings.push(`Only ${wordCount} words were available. Sign in or open the full article before printing if this looks incomplete.`);
    }

    return {
      title: extracted.title || metadata.title || document.title || "Article",
      subtitle: extracted.subtitle || metadata.subtitle || "",
      author: extracted.author || metadata.author || "",
      published: extracted.published || metadata.published || "",
      sourceName: metadata.sourceName || location.hostname.replace(/^www\./, ""),
      url: articleUrl(),
      contentHtml,
      wordCount,
      warnings
    };
  } catch (error) {
    return { error: error?.message || String(error) };
  }

  function extractKnownSite(metadata) {
    const host = location.hostname.replace(/^www\./, "");

    if (host.endsWith("nytimes.com")) {
      const main = document.querySelector("main") || document.body;
      const semanticRoot = document.querySelector("section[name='articleBody'], [name='articleBody'], [data-testid='article-body'], article [itemprop='articleBody']");
      const root = countWords(semanticRoot?.textContent) >= 50 ? semanticRoot : buildNytStoryRoot(main);
      if (!root) return null;
      return {
        root,
        figure: findLeadFigure(root),
        title: text(document.querySelector("h1")) || metadata.title,
        subtitle: firstText(document.querySelector("header") || main, ["#article-summary", "[id*='article-summary']", "[class*='summary']", "[class*='dek']", "h2"]) || metadata.subtitle,
        author: metadata.author,
        published: metadata.published
      };
    }

    if (host.endsWith("wsj.com")) {
      const main = document.querySelector("main") || document.body;
      const semanticRoot = document.querySelector("[itemprop='articleBody'], [data-testid='article-body'], [data-testid='article-content']");
      const root = buildWsjEmbeddedStory() || buildWsjStoryRoot(main) || (countWords(semanticRoot?.textContent) >= 50 ? semanticRoot : null);
      if (!root) return null;
      return {
        root,
        figure: findLeadFigure(root),
        title: text(document.querySelector("h1")) || metadata.title,
        subtitle: firstText(main, ["[class*='subheadline']", "[class*='dek']"]) || metadata.subtitle,
        author: metadata.author,
        published: metadata.published
      };
    }

    if (host.endsWith("statnews.com") || document.querySelector(".entry-content.the-content")) {
      const root = document.querySelector(".entry-content.the-content, .entry-content, [itemprop='articleBody']");
      if (!root) return null;
      const articleBody = document.querySelector(".article-body") || root.parentElement;
      return {
        root,
        figure: articleBody?.querySelector("figure.wp-block-post-featured-image") || document.querySelector("figure.wp-block-post-featured-image"),
        title: text(document.querySelector("h1")) || metadata.title,
        subtitle: text(document.querySelector(".article-headlines h2, .article-header h2")) || metadata.subtitle,
        author: metadata.author,
        published: findDateText(articleBody) || metadata.published
      };
    }

    if (host.endsWith("businesswire.com") || document.querySelector("#bw-release-story, .bw-release-story")) {
      const root = document.querySelector("#bw-release-story, .bw-release-story, .ui-kit-press-release__body");
      if (!root) return null;
      const lead = document.querySelector("#bw-release-subhead, .ui-kit-press-release__subhead");
      const wrapper = document.createElement("div");
      wrapper.append(root.cloneNode(true));
      const contacts = document.querySelector(".ui-kit-press-release__contacts");
      if (contacts) wrapper.append(contacts.cloneNode(true));
      return {
        root: wrapper,
        lead,
        title: text(document.querySelector("h1")) || metadata.title,
        subtitle: "",
        published: text(document.querySelector(".ui-kit-press-release__date")) || metadata.published
      };
    }
    return null;
  }

  function buildNytStoryRoot(scope) {
    const paragraphs = [...scope.querySelectorAll("p")].filter(isNytStoryParagraph);
    const groups = new Map();

    for (const paragraph of paragraphs) {
      const signature = wsjParagraphSignature(paragraph);
      if (!signature) continue;
      const group = groups.get(signature) || [];
      group.push(paragraph);
      groups.set(signature, group);
    }

    const story = [...groups.values()]
      .filter((group) => group.length >= 2)
      .map((group) => ({
        group,
        words: countWords(group.map((paragraph) => paragraph.textContent).join(" "))
      }))
      .filter((entry) => entry.words >= 50)
      .sort((a, b) => (b.words + b.group.length * 45) - (a.words + a.group.length * 45))[0]?.group;

    if (!story?.length) return null;
    const wrapper = document.createElement("div");
    const range = document.createRange();
    range.setStartBefore(story[0]);
    range.setEndAfter(story.at(-1));
    wrapper.append(range.cloneContents());
    return wrapper;
  }

  function isNytStoryParagraph(paragraph) {
    const value = cleanText(paragraph.textContent);
    if (countWords(value) < 12 || value.length > 5000) return false;
    if (paragraph.closest("figure,aside,nav,footer,a[href]")) return false;

    const ancestry = [];
    for (let node = paragraph; node && ancestry.length < 7; node = node.parentElement) {
      ancestry.push(`${node.id || ""} ${node.className || ""} ${node.getAttribute?.("data-testid") || ""}`);
    }
    if (/author|byline|bio(?:graphy)?|profile|contributor|recirc|related|recommend|up[-_ ]?next|more[-_ ]?stories|video|snippet|footer|advert|sponsor|listen/i.test(ancestry.join(" "))) return false;
    if (/^(?:skip advertisement|supported by|listen\b|by\s+[A-Z])/i.test(value)) return false;
    if (/\b(?:is|was) (?:an? |the )?(?:[^.]{0,40} )?(?:reporter|correspondent|editor|columnist)\b/i.test(value)) return false;
    if (/\b(?:previously (?:worked|served|covered|reported)|coverage (?:includes|focuses)|journalism career|has won numerous awards|studied journalism|is covering (?:his|her|their))\b/i.test(value)) return false;
    return true;
  }

  function buildWsjStoryRoot(scope) {
    const paywalledStory = scope.querySelector("article [class*='PaywalledContentContainer'], article .paywall");
    const storySection = paywalledStory?.closest("section");
    if (storySection && countWords(storySection.textContent) >= 50) return storySection;

    const paragraphs = [...scope.querySelectorAll("p")].filter(isWsjStoryParagraph);
    const groups = new Map();

    for (const paragraph of paragraphs) {
      const signature = wsjParagraphSignature(paragraph);
      if (!signature) continue;
      const group = groups.get(signature) || [];
      group.push(paragraph);
      groups.set(signature, group);
    }

    const ranked = [...groups.values()]
      .filter((group) => group.length >= 2)
      .map((group) => ({
        group,
        words: countWords(group.map((paragraph) => paragraph.textContent).join(" ")),
        dateline: /^(?:[A-Z][A-Z .'-]{2,24})[—-]/.test(cleanText(group[0].textContent))
      }))
      .filter((entry) => entry.words >= 50)
      .sort((a, b) => (b.words + b.group.length * 45 + (b.dateline ? 120 : 0)) - (a.words + a.group.length * 45 + (a.dateline ? 120 : 0)));

    const seed = ranked[0]?.group;
    if (!seed?.length) return null;

    // WSJ changes paragraph components after inline media, charts, and ad
    // slots. The highest-scoring group reliably identifies where the story
    // starts, but it is not necessarily the entire story. Preserve every
    // later paragraph that passed the story filter so those component changes
    // do not silently truncate long articles.
    const startIndex = paragraphs.indexOf(seed[0]);
    const story = paragraphs.slice(Math.max(0, startIndex));

    const wrapper = document.createElement("div");
    const range = document.createRange();
    range.setStartBefore(story[0]);
    range.setEndAfter(story.at(-1));
    wrapper.append(range.cloneContents());
    return wrapper;
  }

  function buildWsjEmbeddedStory() {
    const dataNode = document.querySelector("#__NEXT_DATA__[type='application/json'], #__NEXT_DATA__");
    if (!dataNode?.textContent) return null;

    let articleData;
    try {
      articleData = JSON.parse(dataNode.textContent)?.props?.pageProps?.articleData;
    } catch (_) {
      return null;
    }

    const blocks = articleData?.flattenedBody;
    if (!Array.isArray(blocks) || !blocks.length) return null;

    const wrapper = document.createElement("div");
    wrapper.className = "wsj-embedded-story";

    for (const block of blocks) {
      const type = String(block?.type || block?.__typename || "").toLowerCase();
      if (!type || /^(?:ad|inset|embed|video|audio|interactive)$/.test(type)) continue;

      if (type === "paragraph" && block.fragmentId !== "write_to") {
        const paragraph = document.createElement("p");
        appendWsjRichText(paragraph, block.content || block.textAndDecorations || []);
        if (cleanText(paragraph.textContent)) wrapper.append(paragraph);
        continue;
      }

      if (/^(?:heading|subhead|subheadline|header)$/.test(type)) {
        const heading = document.createElement("h2");
        appendWsjRichText(heading, block.content || block.textAndDecorations || block.text || []);
        if (cleanText(heading.textContent)) wrapper.append(heading);
        continue;
      }

      if (type === "image") {
        const source = block.properties?.location ||
          (block.src?.baseUrl && block.src?.path ? `${block.src.baseUrl}${block.src.path}` : "");
        if (!source) continue;
        const figure = document.createElement("figure");
        const image = document.createElement("img");
        image.src = source;
        image.alt = cleanText(block.altText || "Article image");
        figure.append(image);
        const captionText = wsjRichTextValue(block.richTextCaption || block.caption || "");
        const creditText = cleanText(block.credit || "");
        const caption = cleanText([captionText, creditText].filter(Boolean).join(" "));
        if (caption) {
          const figcaption = document.createElement("figcaption");
          figcaption.textContent = caption;
          figure.append(figcaption);
        }
        wrapper.append(figure);
        continue;
      }

      if (/^(?:list|unordered_list|ordered_list)$/.test(type)) {
        const list = document.createElement(type === "ordered_list" ? "ol" : "ul");
        const items = block.items || block.content || block.listItems || [];
        for (const item of Array.isArray(items) ? items : []) {
          const listItem = document.createElement("li");
          appendWsjRichText(listItem, item?.content || item?.textAndDecorations || item);
          if (cleanText(listItem.textContent)) list.append(listItem);
        }
        if (list.children.length) wrapper.append(list);
        continue;
      }

      if (/quote/.test(type)) {
        const quote = document.createElement("blockquote");
        appendWsjRichText(quote, block.content || block.textAndDecorations || block.text || []);
        if (cleanText(quote.textContent)) wrapper.append(quote);
      }
    }

    return countWords(wrapper.textContent) >= 50 ? wrapper : null;
  }

  function appendWsjRichText(target, content) {
    const parts = Array.isArray(content) ? content : [content];
    for (const part of parts) {
      if (part == null) continue;
      if (typeof part === "string") {
        target.append(document.createTextNode(part));
        continue;
      }
      const value = typeof part.text === "string" ? part.text : wsjRichTextValue(part.content || "");
      if (!value) continue;
      const href = part.uri || part.url || part.wsjTopicUrl || part.topicUrl || "";
      if (href && !/^javascript:/i.test(href)) {
        const link = document.createElement("a");
        link.href = href;
        link.textContent = value;
        target.append(link);
      } else {
        target.append(document.createTextNode(value));
      }
    }
  }

  function wsjRichTextValue(value) {
    if (typeof value === "string") return value;
    if (!Array.isArray(value)) return typeof value?.text === "string" ? value.text : "";
    return value.map((part) => typeof part === "string" ? part : part?.text || wsjRichTextValue(part?.content || "")).join("");
  }

  function isWsjStoryParagraph(paragraph) {
    const value = cleanText(paragraph.textContent);
    if (countWords(value) < 12 || value.length > 5000) return false;
    if (paragraph.closest("figure,aside,nav,footer,a[href]")) return false;

    const ancestry = [];
    for (let node = paragraph; node && ancestry.length < 6; node = node.parentElement) {
      ancestry.push(`${node.id || ""} ${node.className || ""} ${node.getAttribute?.("data-testid") || ""}`);
    }
    if (/author|byline|bio(?:graphy)?|profile|contributor|recirc|related|recommend|up[-_ ]?next|more[-_ ]?stories|video|snippet|footer/i.test(ancestry.join(" "))) return false;
    if (/^(?:this copy is for your personal|copyright\b|continue reading your article|already a subscriber)/i.test(value)) return false;
    if (/\b(?:is|was) (?:an? |the )?(?:[^.]{0,40} )?(?:reporter|correspondent|editor)\b/i.test(value)) return false;
    if (/\b(?:previously (?:worked|served|covered|reported)|reporting focuses|coverage (?:includes|focuses|ranges)|journalism career|has won numerous awards|published (?:his|her|their) first book|story topics range)\b/i.test(value)) return false;
    return true;
  }

  function wsjParagraphSignature(paragraph) {
    const classes = [...paragraph.classList];
    const componentClasses = classes.filter((token) => !/^css-/i.test(token));
    if (componentClasses.length) return `class:${componentClasses.sort().join(".")}`;
    if (classes.length) return `class:${classes.sort().join(".")}`;
    const parent = paragraph.parentElement;
    const parentMarker = `${parent?.getAttribute("data-testid") || ""} ${parent?.className || ""}`.trim();
    return parentMarker ? `parent:${parentMarker}` : `parent:${parent?.tagName || "unknown"}`;
  }

  function extractGeneric(metadata) {
    const selectors = [
      "[itemprop='articleBody']", ".entry-content", ".article-content", ".post-content",
      "[class*='article-body']", "[class*='article__body']", "[class*='release-body']",
      "article", "main"
    ];
    const seen = new Set();
    const candidates = [];
    for (const selector of selectors) {
      for (const element of document.querySelectorAll(selector)) {
        if (seen.has(element)) continue;
        seen.add(element);
        const value = candidateScore(element, selector);
        if (value > 0) candidates.push({ element, value });
      }
    }
    candidates.sort((a, b) => b.value - a.value);
    const root = candidates[0]?.element;
    if (!root) return null;

    const titleNode = document.querySelector("h1");
    const header = titleNode?.closest("header, [class*='header'], [class*='headline']") || titleNode?.parentElement;
    const subtitle = firstText(header, ["h2", "[class*='subtitle']", "[class*='subhead']", "[class*='dek']"]);
    const figure = root.querySelector("figure") || header?.parentElement?.querySelector(":scope > figure");
    return {
      root,
      figure,
      title: text(titleNode) || metadata.title,
      subtitle: subtitle || metadata.subtitle,
      author: metadata.author,
      published: metadata.published
    };
  }

  function candidateScore(element, selector) {
    const content = text(element);
    const length = content.length;
    if (length < 400) return -1;
    const paragraphCount = element.querySelectorAll("p").length;
    const headingCount = element.querySelectorAll("h2,h3").length;
    const linkText = [...element.querySelectorAll("a")].reduce((sum, link) => sum + text(link).length, 0);
    const linkDensity = linkText / Math.max(1, length);
    const className = String(element.className);
    let bonus = 0;
    if (selector === "[itemprop='articleBody']") bonus += 6000;
    if (/entry-content|article.?body|post-content|release.?body/i.test(className)) bonus += 3500;
    if (element.tagName === "ARTICLE") bonus += 1200;
    if (element.tagName === "MAIN") bonus -= 1800;
    if (/comment|footer|sidebar|related|recommend|nav|menu/i.test(className)) bonus -= 8000;
    return Math.min(length, 60000) + paragraphCount * 180 + headingCount * 90 + bonus - linkDensity * length * 2.2;
  }

  function articleUrl() {
    const canonical = document.querySelector('link[rel~="canonical" i]')?.getAttribute("href");
    if (canonical?.trim()) {
      try {
        const url = new URL(canonical, location.href);
        if (/^https?:$/.test(url.protocol) && url.origin === location.origin) return url.href;
      } catch { /* Fall back to the actual article when canonical metadata is invalid. */ }
    }
    return location.href;
  }

  function collectMetadata() {
    const json = readJsonLd();
    const title = meta("property", "og:title") || json.headline || text(document.querySelector("h1"));
    const description = meta("property", "og:description") || meta("name", "description") || json.description || "";
    const authorValue = meta("name", "author") || authorFromJson(json.author);
    const publishedValue = meta("property", "article:published_time") || json.datePublished || document.querySelector("time[datetime]")?.getAttribute("datetime") || "";
    return {
      title: cleanText(title),
      subtitle: cleanText(description),
      author: cleanText(authorValue),
      published: formatDate(publishedValue),
      sourceName: cleanText(meta("property", "og:site_name") || json.publisher?.name || "")
    };
  }

  function findLeadFigure(root) {
    const bodyFigure = root.querySelector("figure:has(img)");
    if (bodyFigure) return bodyFigure;

    const pageFigure = document.querySelector("article figure:has(img), main figure:has(img)");
    if (pageFigure) return pageFigure;

    const imageUrl = meta("property", "og:image") || meta("name", "twitter:image");
    if (!imageUrl) return null;
    const figure = document.createElement("figure");
    const image = document.createElement("img");
    image.src = imageUrl;
    image.alt = cleanText(meta("property", "og:image:alt") || meta("name", "twitter:image:alt") || "Article lead image");
    figure.append(image);
    return figure;
  }

  function readJsonLd() {
    const objects = [];
    for (const node of document.querySelectorAll("script[type='application/ld+json']")) {
      try {
        const value = JSON.parse(node.textContent);
        collectJsonObjects(value, objects);
      } catch (_) {}
    }
    return objects.find((item) => /NewsArticle|Article|Report|PressRelease/i.test([].concat(item?.["@type"] || []).join(" "))) || {};
  }

  function collectJsonObjects(value, output) {
    if (!value || typeof value !== "object") return;
    if (Array.isArray(value)) return value.forEach((item) => collectJsonObjects(item, output));
    output.push(value);
    if (value["@graph"]) collectJsonObjects(value["@graph"], output);
  }

  function authorFromJson(author) {
    if (Array.isArray(author)) return author.map(authorFromJson).filter(Boolean).join(", ");
    if (typeof author === "string") return author;
    return author?.name || "";
  }

  function meta(attribute, value) {
    return document.querySelector(`meta[${attribute}="${CSS.escape(value)}"]`)?.content || "";
  }

  function firstText(root, selectors) {
    if (!root) return "";
    for (const selector of selectors) {
      const value = text(root.querySelector(selector));
      if (value) return value;
    }
    return "";
  }

  function findDateText(root) {
    if (!root) return "";
    const time = root.querySelector("time");
    if (time) return cleanText(time.textContent) || formatDate(time.getAttribute("datetime"));
    for (const paragraph of root.querySelectorAll("p")) {
      const value = text(paragraph);
      if (/^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z.]*\s+\d{1,2},\s+\d{4}/i.test(value)) return value;
    }
    return "";
  }

  function formatDate(value) {
    if (!value) return "";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return cleanText(value);
    const months = ["Jan.", "Feb.", "Mar.", "Apr.", "May", "Jun.", "Jul.", "Aug.", "Sep.", "Oct.", "Nov.", "Dec."];
    return `${months[date.getMonth()]} ${date.getDate()}, ${date.getFullYear()}`;
  }

  function cleanClone(source) {
    const clone = source.cloneNode(true);
    clone.querySelectorAll(DROP_SELECTOR).forEach((node) => node.remove());
    for (const node of [...clone.querySelectorAll("*")]) {
      const marker = `${node.id || ""} ${node.className || ""}`;
      if (/\b(promo|cookie|consent|toolbar|share|byline-tools|print-button|read-more)\b/i.test(marker)) {
        node.remove();
      }
    }
    return clone;
  }

  function removeDuplicateTitle(root, ...values) {
    const targets = new Set(values.map((value) => cleanText(value).toLowerCase()).filter(Boolean));
    if (!targets.size) return;
    root.querySelectorAll("h1,h2,h3,p").forEach((node) => {
      if (targets.has(cleanText(node.textContent).toLowerCase())) node.remove();
    });
  }

  function removeJunkText(root) {
    const exactJunk = /^(advertisement|skip advertisement|supported by|news analysis|analysis|sponsored content|share|print|save|sign up|subscribe|read more)$/i;
    const copyrightNotice = /^(?:copyright\s*(?:©|\(c\))?|©|\(c\))\s*(?:19|20)\d{2}\b/i;
    const boilerplate = [
      /^(?:this|the)\s+(?:summary|article|story)\s+(?:was|is)\s+(?:generated|created|produced)\s+(?:with|using)\s+(?:ai|artificial intelligence)\b/i,
      /^read more about how (?:we|this (?:publisher|publication)) use(?:s)? (?:ai|artificial intelligence)\b/i,
      /^sign up for (?:our|the) (?:newsletter|email|alerts?)\b/i,
      /^this copy is for your personal, non-commercial use only\b/i,
      /^https?:\/\/(?:www\.)?wsj\.com\/\S+$/i,
      /^continue reading your article with a wsj subscription\b/i,
      /^already a subscriber\?\s*sign in$/i,
      /^listen\s*(?:·|\||-|—)?\s*\d+(?::\d+)?\s*min(?:utes?)?$/i
    ];

    removeAiSummaryModules(root);

    const textBlocks = [...root.querySelectorAll("p,li,h2,h3,h4,blockquote")];
    const copyrightMarkers = textBlocks
      .filter((node) => copyrightNotice.test(cleanText(node.textContent)) && cleanText(node.textContent).length < 600);
    for (const copyrightMarker of copyrightMarkers) {
      if (!root.contains(copyrightMarker)) continue;
      const markerIndex = textBlocks.indexOf(copyrightMarker);
      const wordsBefore = countWords(textBlocks.slice(0, markerIndex).map((node) => node.textContent).join(" "));
      const wordsAfter = countWords(textBlocks.slice(markerIndex + 1).map((node) => node.textContent).join(" "));
      const markerIsAtTheArticleTail = markerIndex >= Math.floor(textBlocks.length * 0.75) && wordsAfter <= 40;
      if (markerIsAtTheArticleTail) removeTailStartingAt(root, copyrightMarker);
      else copyrightMarker.remove();
    }

    root.querySelectorAll("p,li,span,figcaption").forEach((node) => {
      const value = cleanText(node.textContent);
      const wsjFragment = location.hostname.endsWith("wsj.com") && /^(?:by|and|,|listen|\(\s*\d+\s*min\s*\)|\d{1,4})$/i.test(value);
      if ((exactJunk.test(value) || boilerplate.some((pattern) => pattern.test(value)) || wsjFragment) && !node.querySelector("img")) node.remove();
    });

    removeDuplicateTextBlocks(root);
  }

  function removeAiSummaryModules(root) {
    const notice = /^(?:this|the)\s+(?:summary|article|story)\s+(?:was|is)\s+(?:generated|created|produced)\s+(?:with|using)\s+(?:ai|artificial intelligence)\b/i;
    const markers = [...root.querySelectorAll("p,div,section")]
      .filter((node) => notice.test(cleanText(node.textContent)) && countWords(node.textContent) <= 80);

    for (const marker of markers) {
      if (!root.contains(marker)) continue;
      let module = marker;
      while (module.parentElement && module.parentElement !== root) {
        const parent = module.parentElement;
        if (isAiSummaryShell(parent, marker)) {
          module = parent;
          break;
        }
        module = parent;
      }
      if (module !== root && isAiSummaryShell(module, marker)) {
        module.remove();
      } else {
        const parent = marker.parentElement;
        for (const sibling of [marker.previousElementSibling, marker.nextElementSibling, parent?.previousElementSibling, parent?.nextElementSibling]) {
          if (sibling?.matches("ul,ol") && countWords(sibling.textContent) <= 220) sibling.remove();
        }
        marker.remove();
      }
    }
  }

  function isAiSummaryShell(candidate, marker) {
    const lists = [...candidate.querySelectorAll("ul,ol")]
      .filter((list) => !list.parentElement?.closest("ul,ol"));
    if (!lists.length) return false;
    const totalWords = countWords(candidate.textContent);
    if (totalWords > 300) return false;
    const listWords = countWords(lists.map((list) => list.textContent).join(" "));
    const markerWords = countWords(marker.textContent);
    const markerText = `${candidate.id || ""} ${candidate.className || ""} ${candidate.getAttribute("data-testid") || ""}`;
    return /summary|ai[-_ ]/i.test(markerText) || totalWords - listWords - markerWords <= 25;
  }

  function removeDuplicateTextBlocks(root) {
    const seen = new Set();
    for (const node of [...root.querySelectorAll("p,li")]) {
      const value = cleanText(node.textContent).replace(/\s*(?:read|view) more\s*[›»]?$/i, "");
      if (value.length < 80) continue;
      const key = value.toLowerCase();
      if (seen.has(key)) node.remove();
      else seen.add(key);
    }
  }

  function removeTailStartingAt(root, marker) {
    let cursor = marker;
    while (cursor && cursor !== root) {
      let sibling = cursor.nextSibling;
      while (sibling) {
        const next = sibling.nextSibling;
        sibling.remove();
        sibling = next;
      }
      cursor = cursor.parentElement;
    }
    marker.remove();
  }

  function removeDuplicateImages(root) {
    const seen = new Map();
    for (const image of [...root.querySelectorAll("img")]) {
      const source = imageSource(image);
      if (!source) continue;
      const key = mediaKey(source);
      const previous = seen.get(key);
      if (!previous) {
        seen.set(key, image);
        continue;
      }

      const previousFigure = previous.closest("figure");
      const currentFigure = image.closest("figure");
      const previousHasCaption = Boolean(previousFigure?.querySelector("figcaption")?.textContent.trim());
      const currentHasCaption = Boolean(currentFigure?.querySelector("figcaption")?.textContent.trim());

      if (currentHasCaption && !previousHasCaption) {
        removeImage(previous);
        seen.set(key, image);
      } else {
        removeImage(image);
      }
    }
  }

  function mediaKey(value) {
    try {
      const url = new URL(value, document.baseURI);
      url.hash = "";
      for (const parameter of ["width", "height", "size", "pixel_ratio", "quality", "fit", "crop", "w", "h", "q", "auto", "format", "fm", "dpr"]) {
        url.searchParams.delete(parameter);
      }
      url.searchParams.sort();
      return url.href;
    } catch (_) {
      return absoluteUrl(value);
    }
  }

  function removeImage(image) {
    const figure = image.closest("figure");
    if (figure && figure.querySelectorAll("img").length === 1) figure.remove();
    else image.remove();
  }

  function capImages(root, maximum) {
    const images = [...root.querySelectorAll("img")];
    let kept = 0;
    for (const image of images) {
      const src = imageSource(image);
      const width = Number(image.getAttribute("width") || 0);
      const height = Number(image.getAttribute("height") || 0);
      const marker = `${src} ${image.alt || ""} ${image.className || ""}`;
      const unsuitable = !src || /^data:image\/(svg|gif)/i.test(src) || /logo|icon|avatar|badge|tracking|pixel|spacer|statplus|newsletter|sponsor/i.test(marker) || (width > 0 && height > 0 && (width < 180 || height < 100));
      if (unsuitable || kept >= maximum) {
        removeImage(image);
        continue;
      }
      image.setAttribute("src", absoluteUrl(src));
      image.removeAttribute("srcset");
      image.removeAttribute("sizes");
      image.setAttribute("loading", "eager");
      kept += 1;
    }
  }

  function imageSource(image) {
    const direct = image.currentSrc || image.getAttribute("src") || image.getAttribute("data-lazy-src") || image.getAttribute("data-src");
    if (direct && !/^data:image\/gif/i.test(direct)) return direct;
    const srcset = image.getAttribute("srcset") || image.getAttribute("data-srcset") || "";
    const choices = srcset.split(",").map((part) => part.trim().split(/\s+/)[0]).filter(Boolean);
    return choices.at(-1) || direct || "";
  }

  function sanitize(source) {
    const output = document.createElement("div");
    for (const child of source.childNodes) appendSanitized(child, output);
    return output;
  }

  function appendSanitized(node, parent) {
    if (node.nodeType === Node.TEXT_NODE) {
      parent.append(document.createTextNode(node.nodeValue || ""));
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE || DROP_TAGS.has(node.tagName)) return;

    if (!ALLOWED.has(node.tagName)) {
      for (const child of node.childNodes) appendSanitized(child, parent);
      return;
    }

    const element = document.createElement(node.tagName.toLowerCase());
    if (node.classList.contains("article-lead")) element.classList.add("article-lead");
    if (node.tagName === "A") {
      const href = node.getAttribute("href");
      if (href && !/^javascript:/i.test(href)) element.setAttribute("href", absoluteUrl(href));
    }
    if (node.tagName === "IMG") {
      const src = imageSource(node);
      if (!src) return;
      element.setAttribute("src", absoluteUrl(src));
      element.setAttribute("alt", cleanText(node.getAttribute("alt") || ""));
      element.setAttribute("loading", "eager");
    }
    if (node.tagName === "TH" && node.getAttribute("scope")) element.setAttribute("scope", node.getAttribute("scope"));
    for (const child of node.childNodes) appendSanitized(child, element);

    const meaningful = element.textContent.trim() || element.matches("img,br,hr") || element.querySelector("img");
    if (meaningful) parent.append(element);
  }

  function absoluteUrl(value) {
    try { return new URL(value, document.baseURI).href; } catch (_) { return value; }
  }

  function countWords(value) {
    return cleanText(value).split(/\s+/).filter(Boolean).length;
  }

  function text(node) {
    return cleanText(node?.textContent || "");
  }

  function cleanText(value) {
    return String(value || "").replace(/[\u200B-\u200D\uFEFF]/g, "").replace(/\s+/g, " ").trim();
  }
})();
