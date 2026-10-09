import assert from "node:assert/strict";
import test from "node:test";

import {
  MAX_SESSIONS,
  collectDomainGroups,
  collectDuplicateTabGroups,
  findGroupByTitle,
  createSession,
  domainLabel,
  getDomain,
  groupColor,
  migrateLegacySessions,
  normalizeUrl,
  prependSession,
  sessionTabCount,
} from "../core.js";

test("extracts comparable domains and handles YouTube aliases", () => {
  assert.equal(getDomain("https://www.example.com/page"), "example.com");
  assert.equal(getDomain("https://m.youtube.com/watch?v=x"), "youtube.com");
  assert.equal(getDomain("https://youtu.be/x"), "youtube.com");
  assert.equal(getDomain("chrome://extensions"), null);
  assert.equal(getDomain("not a url"), null);
});

test("normalizes URLs without destroying meaningful parameters", () => {
  assert.equal(
    normalizeUrl("https://example.com/article?id=42&utm_source=test#comments"),
    "https://example.com/article?id=42",
  );
  assert.equal(normalizeUrl("brave://settings"), null);
});

test("offers only domains with at least two tabs", () => {
  const groups = collectDomainGroups([
    { id: 1, title: "Alpha", url: "https://example.com/a" },
    { id: 2, title: "Beta", url: "https://www.example.com/b" },
    { id: 3, title: "GitHub", url: "https://github.com/openai" },
  ]);

  assert.equal(groups.length, 1);
  assert.equal(groups[0].domain, "example.com");
  assert.deepEqual(groups[0].tabIds, [1, 2]);
  assert.equal(groups[0].items.length, 2);
});

test("keeps all duplicate tabs for grouping but stores their URL once", () => {
  const groups = collectDomainGroups([
    { id: 1, title: "Same", url: "https://example.com/a?utm_source=x" },
    { id: 2, title: "Same again", url: "https://example.com/a?utm_source=y" },
  ]);

  assert.deepEqual(groups[0].tabIds, [1, 2]);
  assert.deepEqual(groups[0].items, [{ title: "Same", url: "https://example.com/a" }]);
});

test("creates a multi-domain persistable session", () => {
  const now = new Date("2026-07-21T18:30:00.000Z");
  const session = createSession(
    [
      {
        domain: "youtube.com",
        label: "YouTube",
        tabIds: [1, 2],
        items: [{ title: "Video", url: "https://youtube.com/watch?v=x" }],
      },
      {
        domain: "github.com",
        label: "GitHub",
        tabIds: [3, 4],
        items: [{ title: "Repo", url: "https://github.com/openai" }],
      },
    ],
    now,
    () => 0.5,
  );

  assert.equal(session.title, "YouTube, GitHub");
  assert.equal(session.createdAt, now.toISOString());
  assert.equal(session.groups.length, 2);
  assert.equal("tabIds" in session.groups[0], false);
  assert.equal(sessionTabCount(session), 2);
});

test("migrates saved YouTube sessions", () => {
  const migrated = migrateLegacySessions([
    {
      id: "old",
      createdAt: "2026-07-21T18:30:00.000Z",
      items: [{ title: "Video", url: "https://youtube.com/watch?v=x" }],
    },
  ]);

  assert.equal(migrated[0].id, "legacy-old");
  assert.equal(migrated[0].groups[0].label, "YouTube");
  assert.equal(migrated[0].groups[0].items.length, 1);
});

test("uses stable labels, colors and capped history", () => {
  assert.equal(domainLabel("github.com"), "GitHub");
  assert.equal(domainLabel("docs.example.com"), "docs.example.com");
  assert.equal(groupColor("example.com"), groupColor("example.com"));

  const session = { id: "new" };
  const existing = Array.from({ length: MAX_SESSIONS }, (_, index) => ({ id: String(index) }));
  assert.equal(prependSession(existing, session).length, MAX_SESSIONS);
  assert.equal(prependSession(existing, session)[0], session);
});

test("finds tab groups sharing the same title", () => {
  const duplicates = collectDuplicateTabGroups(
    [
      { id: 10, title: "YouTube", color: "red" },
      { id: 11, title: "youtube ", color: "blue" },
      { id: 12, title: "YouTube", color: "green" },
      { id: 13, title: "GitHub", color: "grey" },
      { id: 14, title: "", color: "grey" },
      { id: 15, title: "", color: "grey" },
    ],
    [
      { id: 1, groupId: 10 },
      { id: 2, groupId: 11 },
      { id: 3, groupId: 11 },
      { id: 4, groupId: 12 },
      { id: 5, groupId: 13 },
      { id: 6, groupId: -1 },
    ],
  );

  assert.equal(duplicates.length, 1);
  assert.equal(duplicates[0].title, "YouTube");
  assert.equal(duplicates[0].targetGroupId, 11);
  assert.deepEqual(duplicates[0].sourceGroupIds.sort(), [10, 12]);
  assert.equal(duplicates[0].groupCount, 3);
  assert.equal(duplicates[0].tabCount, 4);
});

test("looks up an existing group by title", () => {
  const groups = [{ id: 1, title: "GitHub" }, { id: 2, title: "YouTube" }];
  assert.equal(findGroupByTitle(groups, "youtube").id, 2);
  assert.equal(findGroupByTitle(groups, "Reddit"), undefined);
});
