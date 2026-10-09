import {
  LEGACY_STORAGE_KEY,
  STORAGE_KEY,
  collectDomainGroups,
  collectDuplicateTabGroups,
  findGroupByTitle,
  createSession,
  groupColor,
  groupCountLabel,
  migrateLegacySessions,
  prependSession,
  sessionTabCount,
  tabCountLabel,
} from "./core.js";

const elements = {
  count: document.querySelector("#group-count"),
  description: document.querySelector("#capture-description"),
  duplicateCount: document.querySelector("#duplicate-count"),
  groupMergeDescription: document.querySelector("#group-merge-description"),
  groupOptions: document.querySelector("#group-options"),
  mergeGroups: document.querySelector("#merge-groups-button"),
  options: document.querySelector("#merge-options"),
  save: document.querySelector("#save-button"),
  selectAll: document.querySelector("#select-all"),
  selectedSummary: document.querySelector("#selected-summary"),
  sessions: document.querySelector("#sessions"),
  sessionCount: document.querySelector("#session-count"),
  toast: document.querySelector("#toast"),
};

let candidateGroups = [];
let duplicateGroups = [];
let sessions = [];
let toastTimer;

await initialize();

async function initialize() {
  try {
    const [, stored] = await Promise.all([
      loadWindowState(),
      chrome.storage.local.get([STORAGE_KEY, LEGACY_STORAGE_KEY]),
    ]);

    if (Array.isArray(stored[STORAGE_KEY])) {
      sessions = stored[STORAGE_KEY];
    } else {
      sessions = migrateLegacySessions(stored[LEGACY_STORAGE_KEY]);
      if (sessions.length) {
        await chrome.storage.local.set({ [STORAGE_KEY]: sessions });
      }
    }

    renderCandidates();
    renderDuplicateGroups();
    renderSessions();
  } catch (error) {
    console.error(error);
    showToast("Rozšíření se nepodařilo načíst.", true);
  }
}

async function loadWindowState() {
  const currentWindow = await chrome.windows.getCurrent();
  const [tabs, tabGroups] = await Promise.all([
    chrome.tabs.query({ windowId: currentWindow.id }),
    chrome.tabGroups.query({ windowId: currentWindow.id }),
  ]);

  candidateGroups = collectDomainGroups(tabs);
  duplicateGroups = collectDuplicateTabGroups(tabGroups, tabs);
}

async function refreshWindowState() {
  await loadWindowState();
  renderCandidates();
  renderDuplicateGroups();
}

elements.save.addEventListener("click", saveAndMerge);
elements.selectAll.addEventListener("click", toggleAll);
elements.options.addEventListener("change", updateSelectionState);
elements.sessions.addEventListener("click", handleSessionAction);
elements.mergeGroups.addEventListener("click", mergeDuplicateGroups);
elements.groupOptions.addEventListener("change", updateGroupSelectionState);

async function saveAndMerge() {
  const selected = getSelectedGroups();
  if (!selected.length) return;

  setBusy(elements.save, true, "Seskupuji…");

  try {
    const session = createSession(selected);
    sessions = prependSession(sessions, session);
    await chrome.storage.local.set({ [STORAGE_KEY]: sessions });

    const currentWindow = await chrome.windows.getCurrent();
    const tabGroups = await chrome.tabGroups.query({ windowId: currentWindow.id });

    for (const [index, group] of selected.entries()) {
      // Existující skupinu se stejným názvem doplníme, místo abychom zakládali další.
      const existing = findGroupByTitle(tabGroups, group.label);
      const groupId = await chrome.tabs.group(
        existing ? { groupId: existing.id, tabIds: group.tabIds } : { tabIds: group.tabIds },
      );
      await chrome.tabGroups.update(groupId, {
        title: group.label,
        color: existing ? existing.color : groupColor(group.domain, index),
        collapsed: true,
      });
    }

    renderSessions();
    showToast(`${groupCountLabel(selected.length)} uloženo a seskupeno.`);
  } catch (error) {
    console.error(error);
    showToast("Seskupení se nepodařilo. Zkus to prosím znovu.", true);
  } finally {
    setBusy(elements.save, false);
    await refreshWindowState().catch(console.error);
  }
}

async function mergeDuplicateGroups() {
  const selectedKeys = new Set(
    [...elements.groupOptions.querySelectorAll('input[type="checkbox"]:checked')].map(
      (checkbox) => checkbox.value,
    ),
  );
  const selected = duplicateGroups.filter((group) => selectedKeys.has(group.key));
  if (!selected.length) return;

  setBusy(elements.mergeGroups, true, "Slučuji…");

  try {
    for (const group of selected) {
      const tabs = await chrome.tabs.query({});
      const tabIds = tabs
        .filter((tab) => group.sourceGroupIds.includes(tab.groupId))
        .map((tab) => tab.id);
      if (tabIds.length) {
        await chrome.tabs.group({ groupId: group.targetGroupId, tabIds });
      }
    }

    showToast(`Sloučeno: ${groupCountLabel(selected.length)}.`);
  } catch (error) {
    console.error(error);
    showToast("Skupiny se nepodařilo sloučit.", true);
  } finally {
    setBusy(elements.mergeGroups, false);
    await refreshWindowState().catch(console.error);
  }
}

function toggleAll() {
  const checkboxes = [...elements.options.querySelectorAll('input[type="checkbox"]')];
  const shouldSelect = checkboxes.some((checkbox) => !checkbox.checked);
  for (const checkbox of checkboxes) checkbox.checked = shouldSelect;
  updateSelectionState();
}

function getSelectedGroups() {
  const selectedDomains = new Set(
    [...elements.options.querySelectorAll('input[type="checkbox"]:checked')].map(
      (checkbox) => checkbox.value,
    ),
  );
  return candidateGroups.filter((group) => selectedDomains.has(group.domain));
}

async function handleSessionAction(event) {
  const button = event.target.closest("button[data-action]");
  if (!button) return;

  const session = sessions.find((item) => item.id === button.dataset.id);
  if (!session) return;

  if (button.dataset.action === "restore") {
    await restoreSession(session, button);
  } else if (button.dataset.action === "delete") {
    await deleteSession(session.id);
  }
}

async function restoreSession(session, button) {
  setBusy(button, true, "Otevírám…");

  try {
    const currentWindow = await chrome.windows.getCurrent();
    let isFirstTab = true;

    for (const [groupIndex, group] of session.groups.entries()) {
      const createdTabIds = [];

      for (const item of group.items) {
        const tab = await chrome.tabs.create({
          url: item.url,
          active: isFirstTab,
          windowId: currentWindow.id,
        });
        isFirstTab = false;
        if (Number.isInteger(tab.id)) createdTabIds.push(tab.id);
      }

      if (createdTabIds.length) {
        const groupId = await chrome.tabs.group({ tabIds: createdTabIds });
        await chrome.tabGroups.update(groupId, {
          title: group.label,
          color: groupColor(group.domain, groupIndex),
          collapsed: false,
        });
      }
    }

    window.close();
  } catch (error) {
    console.error(error);
    showToast("Relaci se nepodařilo otevřít.", true);
    setBusy(button, false);
  }
}

async function deleteSession(id) {
  try {
    sessions = sessions.filter((session) => session.id !== id);
    await chrome.storage.local.set({ [STORAGE_KEY]: sessions });
    renderSessions();
    showToast("Relace smazána.");
  } catch (error) {
    console.error(error);
    showToast("Relaci se nepodařilo smazat.", true);
  }
}

function renderCandidates() {
  elements.count.textContent = String(candidateGroups.length);
  elements.description.textContent = candidateGroups.length
    ? "Vyber domény, které chceš sloučit."
    : "Žádná doména nemá alespoň dva otevřené panely.";

  if (!candidateGroups.length) {
    elements.options.innerHTML = `
      <div class="empty-state compact">
        Jakmile otevřeš dvě nebo více stránek ze stejné domény, objeví se tady.
      </div>`;
    elements.selectAll.hidden = true;
    updateSelectionState();
    return;
  }

  elements.selectAll.hidden = false;
  elements.options.replaceChildren(...candidateGroups.map(createDomainOption));
  updateSelectionState();
}

function createDomainOption(group) {
  const label = document.createElement("label");
  label.className = "domain-option";

  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.value = group.domain;
  checkbox.checked = true;

  const customCheckbox = document.createElement("span");
  customCheckbox.className = "custom-checkbox";
  customCheckbox.setAttribute("aria-hidden", "true");

  const initial = document.createElement("span");
  initial.className = "domain-initial";
  initial.textContent = group.label.slice(0, 1).toUpperCase();

  const copy = document.createElement("span");
  copy.className = "domain-copy";

  const name = document.createElement("strong");
  name.textContent = group.label;

  const domain = document.createElement("small");
  domain.textContent =
    group.label.toLowerCase() === group.domain.toLowerCase()
      ? tabCountLabel(group.tabIds.length)
      : `${group.domain} · ${tabCountLabel(group.tabIds.length)}`;

  copy.append(name, domain);
  label.append(checkbox, customCheckbox, initial, copy);
  return label;
}

function renderDuplicateGroups() {
  elements.duplicateCount.textContent = String(duplicateGroups.length);
  elements.groupMergeDescription.textContent = duplicateGroups.length
    ? "Skupiny se stejným názvem se spojí do jedné."
    : "V tomto okně nejsou dvě skupiny se stejným názvem.";

  if (!duplicateGroups.length) {
    elements.groupOptions.innerHTML = `
      <div class="empty-state compact">
        Jakmile budou v okně dvě skupiny se stejným názvem (třeba „YouTube“), objeví se tady.
      </div>`;
  } else {
    elements.groupOptions.replaceChildren(...duplicateGroups.map(createDuplicateGroupOption));
  }
  updateGroupSelectionState();
}

function createDuplicateGroupOption(group) {
  const label = document.createElement("label");
  label.className = "domain-option";

  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.value = group.key;
  checkbox.checked = true;

  const customCheckbox = document.createElement("span");
  customCheckbox.className = "custom-checkbox";
  customCheckbox.setAttribute("aria-hidden", "true");

  const initial = document.createElement("span");
  initial.className = "domain-initial";
  initial.textContent = group.title.slice(0, 1).toUpperCase();

  const copy = document.createElement("span");
  copy.className = "domain-copy";

  const name = document.createElement("strong");
  name.textContent = group.title;

  const meta = document.createElement("small");
  meta.textContent = `${groupCountLabel(group.groupCount)} → 1 · ${tabCountLabel(group.tabCount)}`;

  copy.append(name, meta);
  label.append(checkbox, customCheckbox, initial, copy);
  return label;
}

function updateGroupSelectionState() {
  elements.mergeGroups.disabled = !elements.groupOptions.querySelector(
    'input[type="checkbox"]:checked',
  );
}

function updateSelectionState() {
  const checkboxes = [...elements.options.querySelectorAll('input[type="checkbox"]')];
  const selected = checkboxes.filter((checkbox) => checkbox.checked).length;
  const allSelected = checkboxes.length > 0 && selected === checkboxes.length;

  elements.save.disabled = selected === 0;
  elements.selectedSummary.textContent = selected ? groupCountLabel(selected) : "Nic nevybráno";
  elements.selectAll.textContent = allSelected ? "Zrušit vše" : "Vybrat vše";
}

function renderSessions() {
  elements.sessionCount.textContent = sessions.length
    ? `${sessions.length} ${sessions.length === 1 ? "relace" : "relací"}`
    : "";

  if (!sessions.length) {
    elements.sessions.innerHTML = `
      <div class="empty-state">
        Zatím je tu prázdno. Vyber domény nahoře a ulož první relaci.
      </div>`;
    return;
  }

  elements.sessions.replaceChildren(...sessions.map(createSessionElement));
}

function createSessionElement(session) {
  const article = document.createElement("article");
  article.className = "session";

  const info = document.createElement("div");
  const title = document.createElement("h3");
  title.className = "session-title";
  title.textContent = session.title;
  title.title = session.title;

  const meta = document.createElement("p");
  meta.className = "session-meta";
  meta.textContent = `${groupCountLabel(session.groups.length)} · ${tabCountLabel(
    sessionTabCount(session),
  )} · ${formatDate(session.createdAt)}`;
  info.append(title, meta);

  const actions = document.createElement("div");
  actions.className = "session-actions";

  const restore = document.createElement("button");
  restore.className = "restore-button";
  restore.type = "button";
  restore.dataset.action = "restore";
  restore.dataset.id = session.id;
  const restoreLabel = document.createElement("span");
  restoreLabel.dataset.buttonLabel = "";
  restoreLabel.textContent = "Otevřít";
  restore.append(restoreLabel);
  restore.setAttribute("aria-label", `Otevřít relaci ${session.title}`);

  const remove = document.createElement("button");
  remove.className = "delete-button";
  remove.type = "button";
  remove.dataset.action = "delete";
  remove.dataset.id = session.id;
  remove.title = "Smazat relaci";
  remove.setAttribute("aria-label", `Smazat relaci ${session.title}`);
  remove.innerHTML = `
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13M10 11v5M14 11v5"></path>
    </svg>`;

  actions.append(restore, remove);
  article.append(info, actions);
  return article;
}

function formatDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "neznámé datum";

  return new Intl.DateTimeFormat("cs-CZ", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function setBusy(button, busy, label) {
  const labelElement = button.querySelector("[data-button-label]");
  const target = labelElement || button;

  if (busy) {
    button.dataset.originalLabel = target.textContent.trim();
    button.disabled = true;
    target.textContent = label;
  } else {
    button.disabled = false;
    target.textContent = button.dataset.originalLabel || target.textContent;
  }
}

function showToast(message, isError = false) {
  clearTimeout(toastTimer);
  elements.toast.textContent = message;
  elements.toast.classList.toggle("error", isError);
  elements.toast.classList.add("visible");
  toastTimer = setTimeout(() => elements.toast.classList.remove("visible"), 2800);
}
