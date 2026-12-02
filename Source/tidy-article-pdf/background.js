const extensionApi = globalThis.browser ?? globalThis.chrome;
const JOB_PREFIX = "tidy-article-job:";
const MAX_SAVED_JOBS = 8;

extensionApi.action.onClicked.addListener(async (tab) => {
  if (!tab?.id || !/^https?:/i.test(tab.url || "")) {
    await showError(tab?.id, "Open an article or press release in a normal web page, then click the button again.");
    return;
  }

  try {
    await extensionApi.action.setBadgeText({ tabId: tab.id, text: "…" });
    await extensionApi.action.setBadgeBackgroundColor({ tabId: tab.id, color: "#2457D6" });

    await prepareDeferredArticle(tab.id);

    const frames = await extensionApi.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["extractor.js"]
    });
    const article = frames?.[0]?.result;

    if (!article || article.error) {
      throw new Error(article?.error || "I could not find the article text on this page.");
    }

    const jobId = makeId();
    article.createdAt = Date.now();
    await cleanupOldJobs();
    await extensionApi.storage.local.set({ [`${JOB_PREFIX}${jobId}`]: article });
    await extensionApi.tabs.create({
      active: true,
      url: extensionApi.runtime.getURL(`print.html?job=${encodeURIComponent(jobId)}&autoprint=1`)
    });
    await extensionApi.action.setBadgeText({ tabId: tab.id, text: "" });
  } catch (error) {
    await showError(tab.id, error?.message || String(error));
  }
});

async function prepareDeferredArticle(tabId) {
  try {
    await extensionApi.scripting.executeScript({
      target: { tabId },
      files: ["prepare-page.js"]
    });
    await extensionApi.scripting.executeScript({
      target: { tabId },
      func: () => globalThis.__TIDY_PAGE_PREPARATION__
    });
  } catch (error) {
    console.warn("Tidy Article PDF could not pre-load deferred article sections.", error);
  }
}

function makeId() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

async function cleanupOldJobs() {
  const saved = await extensionApi.storage.local.get(null);
  const jobs = Object.entries(saved)
    .filter(([key]) => key.startsWith(JOB_PREFIX))
    .sort((a, b) => (b[1]?.createdAt || 0) - (a[1]?.createdAt || 0));

  const expired = jobs
    .filter(([, value]) => Date.now() - (value?.createdAt || 0) > 24 * 60 * 60 * 1000)
    .map(([key]) => key);
  const excess = jobs.slice(MAX_SAVED_JOBS - 1).map(([key]) => key);
  const keys = [...new Set([...expired, ...excess])];
  if (keys.length) await extensionApi.storage.local.remove(keys);
}

async function showError(tabId, message) {
  if (tabId) {
    await extensionApi.action.setBadgeBackgroundColor({ tabId, color: "#B42318" });
    await extensionApi.action.setBadgeText({ tabId, text: "!" });
  }

  const jobId = makeId();
  await extensionApi.storage.local.set({
    [`${JOB_PREFIX}${jobId}`]: {
      createdAt: Date.now(),
      error: message,
      title: "Tidy Article PDF"
    }
  });
  await extensionApi.tabs.create({
    active: true,
    url: extensionApi.runtime.getURL(`print.html?job=${encodeURIComponent(jobId)}`)
  });
}
