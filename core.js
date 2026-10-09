export const STORAGE_KEY = "tabMergerSessionsV1";
export const LEGACY_STORAGE_KEY = "youtubeTabShelfSessions";
export const MAX_SESSIONS = 50;

export const GROUP_COLORS = [
  "blue",
  "red",
  "green",
  "yellow",
  "purple",
  "cyan",
  "orange",
  "pink",
  "grey",
];

const DOMAIN_ALIASES = new Map([
  ["m.youtube.com", "youtube.com"],
  ["youtu.be", "youtube.com"],
]);

const DOMAIN_LABELS = new Map([
  ["youtube.com", "YouTube"],
  ["github.com", "GitHub"],
  ["chatgpt.com", "ChatGPT"],
  ["reddit.com", "Reddit"],
  ["linkedin.com", "LinkedIn"],
  ["facebook.com", "Facebook"],
  ["instagram.com", "Instagram"],
  ["x.com", "X"],
  ["news.ycombinator.com", "Hacker News"],
]);

const TRACKING_PARAMS = new Set([
  "fbclid",
  "gclid",
  "dclid",
  "msclkid",
  "mc_cid",
  "mc_eid",
  "si",
  "feature",
]);

export function getDomain(value) {
  let url;

  try {
    url = new URL(value);
  } catch {
    return null;
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") return null;

  const hostname = url.hostname.toLowerCase().replace(/^www\./, "");
  return DOMAIN_ALIASES.get(hostname) || hostname || null;
}

export function normalizeUrl(value) {
  let url;

  try {
    url = new URL(value);
  } catch {
    return null;
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") return null;

  url.hash = "";
  for (const key of [...url.searchParams.keys()]) {
    if (key.toLowerCase().startsWith("utm_") || TRACKING_PARAMS.has(key.toLowerCase())) {
      url.searchParams.delete(key);
    }
  }

  return url.toString();
}

export function domainLabel(domain) {
  if (DOMAIN_LABELS.has(domain)) return DOMAIN_LABELS.get(domain);
  return domain;
}

export function cleanTitle(title = "", domain = "") {
  const trimmed = title.trim();
  if (!trimmed) return domainLabel(domain) || "Panel";

  if (domain === "youtube.com") {
    return trimmed.replace(/\s*-\s*YouTube\s*$/i, "").trim() || "YouTube";
  }

  return trimmed;
}

export function collectDomainGroups(tabs, minimumTabs = 2) {
  const groups = new Map();

  for (const tab of tabs) {
    const domain = getDomain(tab.url);
    const url = normalizeUrl(tab.url);
    if (!domain || !url || !Number.isInteger(tab.id)) continue;

    if (!groups.has(domain)) {
      groups.set(domain, {
        domain,
        label: domainLabel(domain),
        tabIds: [],
        items: [],
        seenUrls: new Set(),
      });
    }

    const group = groups.get(domain);
    group.tabIds.push(tab.id);

    if (!group.seenUrls.has(url)) {
      group.seenUrls.add(url);
      group.items.push({
        title: cleanTitle(tab.title, domain),
        url,
      });
    }
  }

  return [...groups.values()]
    .filter((group) => group.tabIds.length >= minimumTabs)
    .map(({ seenUrls: _seenUrls, ...group }) => group)
    .sort((a, b) => b.tabIds.length - a.tabIds.length || a.label.localeCompare(b.label, "cs"));
}

export function createSession(groups, now = new Date(), random = Math.random) {
  const persistedGroups = groups.map(({ domain, label, items }) => ({
    domain,
    label,
    items: items.map(({ title, url }) => ({ title, url })),
  }));

  return {
    id: `${now.getTime()}-${random().toString(36).slice(2, 8)}`,
    createdAt: now.toISOString(),
    title: makeSessionTitle(persistedGroups),
    groups: persistedGroups,
  };
}

export function makeSessionTitle(groups) {
  if (groups.length === 1) return groups[0].label;

  const visibleLabels = groups.slice(0, 2).map((group) => group.label);
  const remainder = groups.length - visibleLabels.length;
  return remainder ? `${visibleLabels.join(", ")} +${remainder}` : visibleLabels.join(", ");
}

export function migrateLegacySessions(legacySessions) {
  if (!Array.isArray(legacySessions)) return [];

  return legacySessions
    .filter((session) => Array.isArray(session.items) && session.items.length)
    .map((session) => ({
      id: `legacy-${session.id}`,
      createdAt: session.createdAt,
      title: "YouTube",
      groups: [
        {
          domain: "youtube.com",
          label: "YouTube",
          items: session.items.map(({ title, url }) => ({ title, url })),
        },
      ],
    }));
}

export function prependSession(sessions, session) {
  return [session, ...sessions].slice(0, MAX_SESSIONS);
}

export function groupColor(domain, index = 0) {
  let hash = 0;
  for (const character of domain) {
    hash = (hash * 31 + character.charCodeAt(0)) | 0;
  }
  return GROUP_COLORS[Math.abs(hash + index) % GROUP_COLORS.length];
}

export function tabCountLabel(count) {
  if (count === 1) return "1 panel";
  if (count >= 2 && count <= 4) return `${count} panely`;
  return `${count} panelů`;
}

export function groupCountLabel(count) {
  if (count === 1) return "1 skupina";
  if (count >= 2 && count <= 4) return `${count} skupiny`;
  return `${count} skupin`;
}

export function sessionTabCount(session) {
  return session.groups.reduce((total, group) => total + group.items.length, 0);
}

export function collectDuplicateTabGroups(tabGroups, tabs) {
  const tabCounts = new Map();
  for (const tab of tabs) {
    if (Number.isInteger(tab.groupId) && tab.groupId >= 0) {
      tabCounts.set(tab.groupId, (tabCounts.get(tab.groupId) || 0) + 1);
    }
  }

  const byTitle = new Map();
  for (const group of tabGroups) {
    const title = (group.title || "").trim();
    if (!title) continue;

    const key = title.toLocaleLowerCase("cs");
    if (!byTitle.has(key)) byTitle.set(key, { key, title, groups: [] });
    byTitle.get(key).groups.push({
      id: group.id,
      color: group.color,
      tabCount: tabCounts.get(group.id) || 0,
    });
  }

  return [...byTitle.values()]
    .filter((entry) => entry.groups.length >= 2)
    .map(({ key, title, groups }) => {
      // Cílem je skupina s nejvíce panely, ostatní se do ní přesunou.
      const sorted = [...groups].sort((a, b) => b.tabCount - a.tabCount);
      return {
        key,
        title,
        targetGroupId: sorted[0].id,
        color: sorted[0].color,
        sourceGroupIds: sorted.slice(1).map((group) => group.id),
        groupCount: groups.length,
        tabCount: groups.reduce((total, group) => total + group.tabCount, 0),
      };
    })
    .sort((a, b) => b.tabCount - a.tabCount || a.title.localeCompare(b.title, "cs"));
}

export function findGroupByTitle(tabGroups, title) {
  const key = title.trim().toLocaleLowerCase("cs");
  return tabGroups.find((group) => (group.title || "").trim().toLocaleLowerCase("cs") === key);
}
