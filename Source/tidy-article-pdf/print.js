const extensionApi = globalThis.browser ?? globalThis.chrome;
const JOB_PREFIX = "tidy-article-job:";
const DEFAULT_TARGET = 99;
const MAX_FONT = 10.5;
const MIN_FONT = 8.5;
const FONT_STEP = 0.25;
const isIOS = /iPad|iPhone|iPod/i.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

const pagesElement = document.querySelector("#pages");
const sourceStream = document.querySelector("#source-stream");
const statusElement = document.querySelector("#status");
const noticeElement = document.querySelector("#notice");
const targetPages = document.querySelector("#target-pages");
const pageTemplate = document.querySelector("#page-template");
let article;
let blocks = [];
let chosenFont = MAX_FONT;
let resizeTimer;

initialize().catch(showFatalError);

async function initialize() {
  const params = new URLSearchParams(location.search);
  const jobId = params.get("job");
  if (!jobId) throw new Error("This print view is missing its article job.");

  const key = `${JOB_PREFIX}${jobId}`;
  if (globalThis.__TIDY_ARTICLE_TEST_JOB__) {
    article = globalThis.__TIDY_ARTICLE_TEST_JOB__;
  } else {
    const saved = await extensionApi.storage.local.get(key);
    article = saved[key];
  }
  if (!article) throw new Error("This article job has expired. Return to the article and click the extension button again.");
  if (article.error) throw new Error(article.error);
  // Clean here as well as choosing a canonical URL during extraction, so saved
  // jobs created by older versions cannot print tracking links.
  article.url = cleanArticleUrl(article.url);

  document.title = safeFilename(article.title);
  buildSourceStream();
  await waitForAssets();
  blocks = normalizeBlocks(sourceStream);
  fitToTarget(Number(targetPages.value || DEFAULT_TARGET));
  showWarnings();
  wireControls();

  if (params.get("autoprint") === "1") {
    if (isIOS) {
      addNotice("Preview ready. Tap Print / Save PDF, then use Share on the print screen to save the PDF to Files.");
    } else {
      setTimeout(() => window.print(), 180);
    }
  }
}

function buildSourceStream() {
  const title = document.createElement("h1");
  title.className = "doc-title";
  title.textContent = article.title || "Article";
  sourceStream.append(title);

  if (article.subtitle) {
    const subtitle = document.createElement("p");
    subtitle.className = "doc-subtitle";
    subtitle.textContent = article.subtitle;
    sourceStream.append(subtitle);
  }

  if (article.url) {
    const source = document.createElement("p");
    source.className = "doc-url";
    const link = document.createElement("a");
    link.href = article.url;
    link.textContent = article.url;
    source.append(link);
    sourceStream.append(source);
  }

  const metaBits = [];
  if (article.author) metaBits.push(article.author);
  if (article.published) metaBits.push(article.published);
  if (article.sourceName) metaBits.push(article.sourceName);
  if (metaBits.length) {
    const meta = document.createElement("p");
    meta.className = "doc-meta";
    if (article.url) {
      const link = document.createElement("a");
      link.href = article.url;
      link.textContent = metaBits.join(" · ");
      meta.append(link);
    } else {
      meta.textContent = metaBits.join(" · ");
    }
    sourceStream.append(meta);
  }

  const body = sanitizeHtml(article.contentHtml || "");
  sourceStream.append(...body.childNodes);
}

function cleanArticleUrl(value) {
  try {
    const url = new URL(value);
    if (!/^https?:$/.test(url.protocol)) return "";
    url.username = "";
    url.password = "";
    url.hash = "";

    const trackingNames = new Set([
      "fbclid", "gclid", "dclid", "gbraid", "wbraid", "msclkid", "twclid", "ttclid",
      "igshid", "igsh", "li_fat_id", "mc_cid", "mc_eid", "mkt_tok", "_hsenc", "_hsmi",
      "hsctatracking", "vero_id", "vero_conv", "oly_anon_id", "oly_enc_id", "vgo_ee",
      "_ga", "_gl", "__s", "s_cid", "cmpid", "cmp", "ocid", "ncid", "mbid",
      "ref_src", "ref_url", "referrer", "referral"
    ]);
    const host = url.hostname.replace(/^www\./, "");
    // Publisher-specific referral fields can mean something else on other sites.
    const publisherNames = host === "wsj.com" || host.endsWith(".wsj.com")
      ? new Set(["mod", "reflink"])
      : host === "nytimes.com" || host.endsWith(".nytimes.com")
        ? new Set(["smid", "smtyp", "partner", "campaign_id", "emc", "instance_id", "nl", "regi_id", "segment_id", "user_id"])
        : new Set();
    for (const name of [...url.searchParams.keys()]) {
      const lower = name.toLowerCase();
      if (/^(utm_|mtm_|pk_|hsa_|ns_|pf_rd_)/.test(lower) || trackingNames.has(lower) || publisherNames.has(lower)) {
        url.searchParams.delete(name);
      }
    }
    // Keep other query parameters: some publishers identify articles with ?id=.
    return url.href;
  } catch {
    return "";
  }
}

function sanitizeHtml(html) {
  const allowed = new Set([
    "P", "H2", "H3", "H4", "UL", "OL", "LI", "BLOCKQUOTE", "FIGURE",
    "FIGCAPTION", "IMG", "A", "STRONG", "B", "EM", "I", "U", "BR", "HR",
    "SUP", "SUB", "TABLE", "THEAD", "TBODY", "TFOOT", "TR", "TH", "TD", "CAPTION",
    "DIV", "SPAN", "CITE"
  ]);
  const parsed = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  const output = document.createElement("div");

  const append = (node, parent) => {
    if (node.nodeType === Node.TEXT_NODE) {
      parent.append(document.createTextNode(node.nodeValue || ""));
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    if (!allowed.has(node.tagName)) {
      for (const child of node.childNodes) append(child, parent);
      return;
    }
    const element = document.createElement(node.tagName.toLowerCase());
    if (node.tagName === "A") {
      const href = node.getAttribute("href") || "";
      if (/^https?:/i.test(href)) element.href = href;
    }
    if (node.tagName === "IMG") {
      const src = node.getAttribute("src") || "";
      if (!/^https?:/i.test(src)) return;
      element.src = src;
      element.alt = node.getAttribute("alt") || "";
      element.loading = "eager";
    }
    if (node.tagName === "TH" && node.getAttribute("scope")) element.scope = node.getAttribute("scope");
    if (node.classList.contains("article-lead")) element.classList.add("article-lead");
    for (const child of node.childNodes) append(child, element);
    if (element.textContent.trim() || element.matches("img,br,hr") || element.querySelector("img")) parent.append(element);
  };

  for (const child of parsed.body.childNodes) append(child, output);
  output.querySelectorAll("figure").forEach((figure) => {
    if (!figure.querySelector("img")) figure.remove();
  });
  return output;
}

function normalizeBlocks(container) {
  const output = [];
  const visit = (node, inheritedLead = false) => {
    if (node.nodeType === Node.TEXT_NODE) {
      if (node.nodeValue.trim()) {
        const paragraph = document.createElement("p");
        paragraph.textContent = node.nodeValue.trim();
        if (inheritedLead) paragraph.classList.add("article-lead");
        output.push(paragraph);
      }
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const isLead = inheritedLead || node.classList.contains("article-lead");
    if (node.matches("ul,ol")) {
      const ordered = node.tagName === "OL";
      [...node.children].filter((child) => child.tagName === "LI").forEach((item, index) => {
        const line = document.createElement("div");
        line.className = "list-line";
        if (isLead) line.classList.add("article-lead");
        const marker = document.createElement("span");
        marker.className = "marker";
        marker.textContent = ordered ? `${index + 1}.` : "•";
        const content = document.createElement("div");
        content.className = "list-content";
        content.append(...[...item.childNodes].map((child) => child.cloneNode(true)));
        line.append(marker, content);
        output.push(line);
      });
      return;
    }
    if (node.matches("div,section,main,article") && [...node.children].some((child) => child.matches("p,h2,h3,h4,ul,ol,figure,blockquote,table,div,section"))) {
      [...node.childNodes].forEach((child) => visit(child, isLead));
      return;
    }
    const clone = node.cloneNode(true);
    if (isLead) clone.classList.add("article-lead");
    output.push(clone);
  };
  [...container.childNodes].forEach((child) => visit(child, false));
  return output;
}

function fitToTarget(target) {
  document.documentElement.style.setProperty("--preview-scale", "1");
  let result;
  if (target >= 99) {
    chosenFont = MAX_FONT;
    result = paginate(chosenFont);
  } else {
    for (let size = MAX_FONT; size >= MIN_FONT - 0.001; size -= FONT_STEP) {
      result = paginate(Number(size.toFixed(2)));
      chosenFont = Number(size.toFixed(2));
      if (result <= target) break;
    }
  }
  updateStatus(result);
  updatePreviewScale();
}

function paginate(fontSize) {
  document.documentElement.style.setProperty("--body-size", `${fontSize}pt`);
  pagesElement.replaceChildren();
  let column = addPage()[0];

  for (const original of blocks) {
    column = placeBlock(original.cloneNode(true), column);
  }

  removeTrailingEmptyColumnsAndPages();
  return pagesElement.querySelectorAll(".page").length;
}

function addPage() {
  const page = pageTemplate.content.firstElementChild.cloneNode(true);
  pagesElement.append(page);
  return [...page.querySelectorAll(".column")];
}

function nextColumn(current) {
  const columns = [...current.closest(".page").querySelectorAll(".column")];
  const index = columns.indexOf(current);
  if (index === 0) return columns[1];
  return addPage()[0];
}

function fits(column) {
  return column.scrollHeight <= column.clientHeight + 1;
}

function placeBlock(block, startingColumn) {
  let column = startingColumn;
  let remainder = block;

  while (remainder) {
    column.append(remainder);
    if (fits(column)) return column;
    remainder.remove();

    const split = splitBlockToFit(remainder, column);
    if (split) {
      column.append(split.head);
      column = nextColumn(column);
      remainder = split.tail;
      continue;
    }

    if (column.childElementCount > 0) {
      column = nextColumn(column);
      continue;
    }

    // Figures, tables, and other indivisible blocks should never disappear.
    // If one is taller than an empty column, retain it and continue afterward.
    column.append(remainder);
    return nextColumn(column);
  }
  return column;
}

function splitBlockToFit(block, column) {
  if (!block.matches("p,blockquote")) return null;

  const textNodes = [];
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) textNodes.push(walker.currentNode);
  const text = textNodes.map((node) => node.nodeValue || "").join("");
  const words = [...text.matchAll(/\S+/g)];
  if (words.length < 8) return null;

  const boundaries = [];
  let consumed = 0;
  for (const node of textNodes) {
    const length = (node.nodeValue || "").length;
    boundaries.push({ node, start: consumed, end: consumed + length });
    consumed += length;
  }

  const boundaryAt = (offset) => {
    const boundary = boundaries.find((entry) => offset <= entry.end) || boundaries.at(-1);
    return { node: boundary.node, offset: Math.max(0, Math.min(offset - boundary.start, boundary.end - boundary.start)) };
  };

  const cloneRange = (start, end) => {
    const from = boundaryAt(start);
    const to = boundaryAt(end);
    const range = document.createRange();
    range.setStart(from.node, from.offset);
    range.setEnd(to.node, to.offset);
    const piece = block.cloneNode(false);
    piece.append(range.cloneContents());
    return piece;
  };

  let low = 4;
  let high = words.length - 4;
  let best = 0;
  while (low <= high) {
    const count = Math.floor((low + high) / 2);
    const end = words[count - 1].index + words[count - 1][0].length;
    const probe = cloneRange(0, end);
    column.append(probe);
    const okay = fits(column);
    probe.remove();
    if (okay) {
      best = count;
      low = count + 1;
    } else {
      high = count - 1;
    }
  }
  if (!best) return null;

  const headEnd = words[best - 1].index + words[best - 1][0].length;
  const tailStart = words[best].index;
  const head = cloneRange(0, headEnd);
  const tail = cloneRange(tailStart, text.length);
  head.classList.add("continues-next");
  tail.classList.add("continued-from-previous");
  return { head, tail };
}

function removeTrailingEmptyColumnsAndPages() {
  for (const page of [...pagesElement.querySelectorAll(".page")].reverse()) {
    const columns = [...page.querySelectorAll(".column")];
    if (columns.every((column) => !column.textContent.trim() && !column.querySelector("img,table"))) page.remove();
    else break;
  }
}

async function waitForAssets() {
  if (document.fonts?.load) {
    await Promise.allSettled([
      document.fonts.load("10pt Aptos"),
      document.fonts.load("700 16pt Aptos")
    ]);
  }
  const images = [...sourceStream.querySelectorAll("img")];
  const ready = Promise.allSettled(images.map((image) => image.decode?.() || new Promise((resolve) => {
    if (image.complete) resolve();
    else image.addEventListener("load", resolve, { once: true });
  })));
  await Promise.race([ready, new Promise((resolve) => setTimeout(resolve, 4000))]);
  images.filter((image) => !image.naturalWidth).forEach((image) => image.closest("figure")?.remove() || image.remove());
}

function showWarnings() {
  if (!article.warnings?.length) return;
  addNotice(article.warnings.join(" "));
}

function addNotice(message) {
  const existing = noticeElement.textContent.trim();
  noticeElement.textContent = existing ? `${existing} ${message}` : message;
  noticeElement.hidden = false;
}

function wireControls() {
  document.querySelector("#print").addEventListener("click", () => window.print());
  targetPages.addEventListener("change", () => fitToTarget(Number(targetPages.value)));
  document.querySelector("#smaller").addEventListener("click", () => {
    chosenFont = Math.max(7.5, chosenFont - FONT_STEP);
    updateStatus(paginate(chosenFont));
    updatePreviewScale();
  });
  document.querySelector("#larger").addEventListener("click", () => {
    chosenFont = Math.min(12, chosenFont + FONT_STEP);
    updateStatus(paginate(chosenFont));
    updatePreviewScale();
  });
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(updatePreviewScale, 80);
  });
}

function updatePreviewScale() {
  document.documentElement.style.setProperty("--preview-scale", "1");
  if (window.matchMedia("print").matches || window.innerWidth > 900) return;

  const page = pagesElement.querySelector(".page");
  if (!page) return;
  const availableWidth = Math.max(280, window.innerWidth - 24);
  const scale = Math.min(1, availableWidth / page.getBoundingClientRect().width);
  document.documentElement.style.setProperty("--preview-scale", scale.toFixed(4));
}

function updateStatus(pageCount) {
  const font = getComputedStyle(document.body).fontFamily.split(",")[0].replaceAll('"', "");
  statusElement.textContent = `${pageCount} page${pageCount === 1 ? "" : "s"} · ${chosenFont} pt · ${font}`;
}

function safeFilename(value) {
  return String(value || "Article").replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 140) || "Article";
}

function showFatalError(error) {
  document.querySelector(".toolbar")?.remove();
  pagesElement.innerHTML = "";
  const card = document.createElement("section");
  card.className = "error-card";
  const heading = document.createElement("h1");
  heading.textContent = "Could not prepare this article";
  const message = document.createElement("p");
  message.textContent = error?.message || String(error);
  const hint = document.createElement("p");
  hint.textContent = "Return to the article, make sure the full text is visible, and click the toolbar button again.";
  card.append(heading, message, hint);
  document.body.append(card);
}
