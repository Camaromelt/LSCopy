const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);

const itemList = $("#itemList");
const emptyState = $("#emptyState");
const copyBtn = $("#copyBtn");
const pasteBtn = $("#pasteBtn");
const selectAllBtn = $("#selectAllBtn");
const deselectAllBtn = $("#deselectAllBtn");
const refreshBtn = $("#refreshBtn");
const clipboardSection = $("#clipboard");
const clipList = $("#clipList");
const clipCount = $("#clipCount");
const clearClipBtn = $("#clearClipBtn");
const sourceUrl = $("#sourceUrl");
const searchInput = $("#searchInput");
const searchClear = $("#searchClear");
const matchCount = $("#matchCount");
const importToggleBtn = $("#importToggleBtn");
const importBody = $("#importBody");
const importTextarea = $("#importTextarea");
const importError = $("#importError");
const importPasteBtn = $("#importPasteBtn");

let pageItems = [];

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function injectScript(tabId, func, args = []) {
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      func,
      args,
    });
    return { ok: true, result: results[0]?.result };
  } catch (err) {
    const msg = err.message || String(err);
    if (msg.includes("chrome://") || msg.includes("chrome-extension://") || msg.includes("Cannot access")) {
      return { ok: false, error: "Cannot access this page (restricted URL)." };
    }
    return { ok: false, error: `Script injection failed: ${msg}` };
  }
}

async function writeToPageLocalStorage(tabId, items) {
  return injectScript(tabId, (data) => {
    const written = [];
    for (const [key, value] of Object.entries(data)) {
      localStorage.setItem(key, value);
      written.push(key);
    }
    return written;
  }, [items]);
}

async function readLocalStorage() {
  const tab = await getActiveTab();
  sourceUrl.textContent = tab.url;

  const { ok, result, error } = await injectScript(tab.id, () => {
    const items = {};
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      items[key] = localStorage.getItem(key);
    }
    return items;
  });

  if (!ok) throw new Error(error);
  return result || {};
}

function renderItems(items) {
  pageItems = Object.entries(items).sort(([a], [b]) => a.localeCompare(b));
  applyFilter();
}

function applyFilter() {
  const query = searchInput.value.toLowerCase().trim();
  itemList.innerHTML = "";

  searchClear.classList.toggle("hidden", query.length === 0);

  const filtered = query
    ? pageItems.filter(([key, value]) =>
        key.toLowerCase().includes(query) || value.toLowerCase().includes(query)
      )
    : pageItems;

  if (pageItems.length === 0) {
    emptyState.textContent = "No localStorage items on this page.";
    emptyState.classList.remove("hidden");
    itemList.classList.add("hidden");
    matchCount.textContent = "";
    return;
  }

  if (filtered.length === 0) {
    emptyState.textContent = "No items match your search.";
    emptyState.classList.remove("hidden");
    itemList.classList.add("hidden");
    matchCount.textContent = `0 / ${pageItems.length}`;
    return;
  }

  emptyState.classList.add("hidden");
  itemList.classList.remove("hidden");
  matchCount.textContent = query
    ? `${filtered.length} / ${pageItems.length}`
    : `${pageItems.length} items`;

  for (const [key, value] of filtered) {
    const li = document.createElement("li");
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.dataset.key = key;
    cb.addEventListener("change", updateCopyButton);

    const info = document.createElement("div");
    info.className = "item-info";

    const keyEl = document.createElement("span");
    keyEl.className = "item-key";
    keyEl.textContent = key;

    const parsedVal = tryParseJson(value);
    const valEl = document.createElement("div");
    valEl.className = "item-value";
    if (parsedVal !== null) {
      valEl.textContent = truncate(JSON.stringify(parsedVal, null, 2), 120);
    } else {
      valEl.textContent = truncate(value, 120);
    }
    valEl.title = parsedVal !== null
      ? JSON.stringify(parsedVal, null, 2)
      : value;

    info.appendChild(keyEl);
    info.appendChild(valEl);

    li.appendChild(cb);
    li.appendChild(info);

    li.addEventListener("click", (e) => {
      if (e.target === cb) return;
      cb.checked = !cb.checked;
      cb.dispatchEvent(new Event("change"));
    });

    itemList.appendChild(li);
  }
}

function truncate(str, max) {
  return str.length > max ? str.slice(0, max) + "..." : str;
}

function getSelectedItems() {
  const selected = {};
  for (const cb of $$('#itemList input[type="checkbox"]:checked')) {
    const key = cb.dataset.key;
    const entry = pageItems.find(([k]) => k === key);
    if (entry) selected[key] = entry[1];
  }
  return selected;
}

function updateCopyButton() {
  const anyChecked = $$('#itemList input[type="checkbox"]:checked').length > 0;
  copyBtn.disabled = !anyChecked;

  for (const li of $$("#itemList li")) {
    const cb = li.querySelector('input[type="checkbox"]');
    li.classList.toggle("selected", cb.checked);
  }
}

function tryParseJson(str) {
  try {
    const parsed = JSON.parse(str);
    if (typeof parsed === "object" && parsed !== null) return parsed;
  } catch (e) { /* not valid JSON */ }
  return null;
}

function syntaxHighlight(json) {
  const str = JSON.stringify(json, null, 2);
  return str.replace(
    /("(?:\\.|[^"\\])*")\s*:/g,
    '<span class="json-key">$1</span>:'
  ).replace(
    /:\s*("(?:\\.|[^"\\])*")/g,
    ': <span class="json-string">$1</span>'
  ).replace(
    /:\s*(\d+\.?\d*)/g,
    ': <span class="json-number">$1</span>'
  ).replace(
    /:\s*(true|false)/g,
    ': <span class="json-bool">$1</span>'
  ).replace(
    /:\s*(null)/g,
    ': <span class="json-null">$1</span>'
  ).replace(
    /([[\]{}])/g,
    '<span class="json-bracket">$1</span>'
  );
}

async function loadClipboard() {
  const { lsClipboard } = await chrome.storage.local.get("lsClipboard");
  if (lsClipboard && Object.keys(lsClipboard).length > 0) {
    clipboardSection.classList.remove("hidden");
    pasteBtn.disabled = false;
    const entries = Object.entries(lsClipboard);
    clipCount.textContent = entries.length;
    clipList.innerHTML = "";

    for (const [key, value] of entries) {
      const parsed = tryParseJson(value);
      const isJson = parsed !== null;

      const entry = document.createElement("div");
      entry.className = "clip-entry";

      const header = document.createElement("div");
      header.className = "clip-entry-header";

      const toggle = document.createElement("span");
      toggle.className = "clip-toggle";
      toggle.textContent = "\u25B6";

      const keySpan = document.createElement("span");
      keySpan.className = "clip-entry-key";
      keySpan.textContent = key;

      const preview = document.createElement("span");
      preview.className = "clip-entry-preview";
      preview.textContent = truncate(value, 50);

      const typeTag = document.createElement("span");
      typeTag.className = "clip-entry-type";
      typeTag.textContent = isJson
        ? (Array.isArray(parsed) ? "array" : "object")
        : "string";

      header.appendChild(toggle);
      header.appendChild(keySpan);
      header.appendChild(preview);
      header.appendChild(typeTag);

      const body = document.createElement("div");
      body.className = "clip-entry-body";

      const valueBlock = document.createElement("div");
      valueBlock.className = "clip-entry-value";

      if (isJson) {
        valueBlock.innerHTML = syntaxHighlight(parsed);
      } else {
        valueBlock.textContent = value;
      }

      body.appendChild(valueBlock);
      entry.appendChild(header);
      entry.appendChild(body);

      header.addEventListener("click", () => {
        entry.classList.toggle("expanded");
      });

      clipList.appendChild(entry);
    }
  } else {
    clipboardSection.classList.add("hidden");
    pasteBtn.disabled = true;
  }
}

function showToast(msg, duration = 2000) {
  const toast = $("#toast");
  toast.textContent = msg;
  toast.classList.remove("hidden");
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => toast.classList.add("hidden"), duration);
}

searchInput.addEventListener("input", () => {
  applyFilter();
  updateCopyButton();
});

searchClear.addEventListener("click", () => {
  searchInput.value = "";
  applyFilter();
  updateCopyButton();
  searchInput.focus();
});

selectAllBtn.addEventListener("click", () => {
  for (const cb of $$('#itemList input[type="checkbox"]')) cb.checked = true;
  updateCopyButton();
});

deselectAllBtn.addEventListener("click", () => {
  for (const cb of $$('#itemList input[type="checkbox"]')) cb.checked = false;
  updateCopyButton();
});

refreshBtn.addEventListener("click", async () => {
  const items = await readLocalStorage();
  renderItems(items);
  showToast("Refreshed");
});

copyBtn.addEventListener("click", async () => {
  const selected = getSelectedItems();
  const count = Object.keys(selected).length;
  if (count === 0) return;
  await chrome.storage.local.set({ lsClipboard: selected });
  showToast(`Copied ${count} item${count > 1 ? "s" : ""}`);
  await loadClipboard();
});

pasteBtn.addEventListener("click", async () => {
  const { lsClipboard } = await chrome.storage.local.get("lsClipboard");
  if (!lsClipboard || Object.keys(lsClipboard).length === 0) return;

  const tab = await getActiveTab();
  const { ok, result, error } = await writeToPageLocalStorage(tab.id, lsClipboard);

  if (!ok) {
    showToast(`Error: ${error}`, 4000);
    return;
  }

  showToast(`Pasted ${result.length} item${result.length !== 1 ? "s" : ""} into page`);

  const items = await readLocalStorage();
  renderItems(items);
});

clearClipBtn.addEventListener("click", async () => {
  await chrome.storage.local.remove("lsClipboard");
  await loadClipboard();
  showToast("Clipboard cleared");
});

importToggleBtn.addEventListener("click", () => {
  const isHidden = importBody.classList.toggle("hidden");
  importToggleBtn.textContent = isHidden ? "Show" : "Hide";
});

importPasteBtn.addEventListener("click", async () => {
  const raw = importTextarea.value.trim();
  importError.classList.add("hidden");

  if (!raw) {
    importError.textContent = "Paste some JSON first.";
    importError.classList.remove("hidden");
    return;
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    importError.textContent = "Invalid JSON. Must be a flat object like {\"key\": \"value\"}.";
    importError.classList.remove("hidden");
    return;
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    importError.textContent = "JSON must be a flat object like {\"key\": \"value\"}.";
    importError.classList.remove("hidden");
    return;
  }

  const items = {};
  for (const [key, value] of Object.entries(parsed)) {
    items[key] = typeof value === "string" ? value : JSON.stringify(value);
  }

  const tab = await getActiveTab();
  const { ok, result, error } = await writeToPageLocalStorage(tab.id, items);

  if (!ok) {
    importError.textContent = error;
    importError.classList.remove("hidden");
    return;
  }

  showToast(`Imported ${result.length} item${result.length !== 1 ? "s" : ""} into page`);
  importTextarea.value = "";
  importError.classList.add("hidden");

  const updated = await readLocalStorage();
  renderItems(updated);
});

(async () => {
  try {
    const items = await readLocalStorage();
    renderItems(items);
  } catch (err) {
    emptyState.textContent = "Cannot access localStorage on this page.";
    emptyState.classList.remove("hidden");
    itemList.classList.add("hidden");
  }
  await loadClipboard();
})();
