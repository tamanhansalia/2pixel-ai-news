#!/usr/bin/env node
// 2Pixel AI News bot.
// Checks the sources in sources.mjs and posts new items to a Discord webhook.
// Text comes straight from the source (title, the source's own excerpt, link).
// No AI summaries.
//
// Env:
//   DISCORD_WEBHOOK_URL  webhook for #🆕┃updates (required unless DRY_RUN=1)
//   DISCORD_ROLE_ID      role to ping (optional, e.g. the "AI News" role)
//   DISCORD_AVATAR_URL   bot avatar image URL (defaults to 2PixelSpace brand avatar)
//   GITHUB_TOKEN         optional GitHub token for higher GitHub releases API limits
//   DRY_RUN=1            print posts instead of sending them
//   STATE_FILE           defaults to ./state.json
//   ONLY=id1,id2         only check these source ids (testing)

import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { SOURCES, CATEGORIES } from "./sources.mjs";

const WEBHOOK = process.env.DISCORD_WEBHOOK_URL || "";
const ROLE_ID = (process.env.DISCORD_ROLE_ID || "").trim();
const AVATAR_URL = (process.env.DISCORD_AVATAR_URL || "https://www.2pixelspace.com/social-avatar.png").trim();
const GITHUB_TOKEN = (process.env.GITHUB_TOKEN || "").trim();
const WEBHOOK_NAME = "2Pixel AI News";
const DRY_RUN = process.env.DRY_RUN === "1";
const STATE_FILE = process.env.STATE_FILE || new URL("./state.json", import.meta.url).pathname;
const ONLY = (process.env.ONLY || "").split(",").map((s) => s.trim()).filter(Boolean);

const MAX_POSTS_PER_RUN = 15; // anything above waits for the next run
const MAX_AGE_DAYS = Number(process.env.MAX_AGE_DAYS || 3); // never post items older than this (stops floods after feed reshuffles)
const WINDOW = 60; // newest items looked at per feed
const SEEN_LIMIT = 500; // ids remembered per source (must be bigger than WINDOW)
const PAGE_CONFIRM_RUNS = 2; // a page change must be seen on 2 runs in a row before posting
const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 2PixelAINewsBot/1.0";

if (!DRY_RUN && !WEBHOOK) {
  console.error("DISCORD_WEBHOOK_URL is not set");
  process.exit(1);
}

// ── state ──────────────────────────────────────────────────────────────
const state = existsSync(STATE_FILE)
  ? JSON.parse(readFileSync(STATE_FILE, "utf8"))
  : { version: 1, feeds: {}, pages: {} };
state.feeds ||= {};
state.pages ||= {};
let stateChanged = false;

// ── helpers ────────────────────────────────────────────────────────────
const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", hellip: "…", mdash: "—", ndash: "–", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“" };
function decode(s = "") {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m);
}
function htmlToText(html = "") {
  return decode(
    decode(html) // feeds often double-encode HTML
      .replace(/<(script|style|noscript|svg|template)[^>]*>[\s\S]*?<\/\1>/gi, " ")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|div|li|h[1-6]|tr|section|article)>/gi, "\n")
      .replace(/<li[^>]*>/gi, "• ")
      .replace(/<[^>]+>/g, " ")
  )
    .replace(/[ \t\u00a0]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim();
}
function clip(s, n) {
  s = (s || "").trim();
  return s.length <= n ? s : s.slice(0, n - 1).replace(/\s+\S*$/, "") + "…";
}
function sha(s) {
  return createHash("sha256").update(s).digest("hex");
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchText(url) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 25000);
  try {
    const res = await fetch(url, {
      headers: { "user-agent": UA, accept: "application/rss+xml, application/atom+xml, application/xml, text/html;q=0.9, */*;q=0.8" },
      redirect: "follow",
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(t);
  }
}

// ── RSS / Atom parsing ─────────────────────────────────────────────────
function tag(block, name) {
  const m = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${name}>`, "i"));
  return m ? m[1] : "";
}
function parseFeed(xml) {
  const items = [];
  const blocks = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) || xml.match(/<entry[\s>][\s\S]*?<\/entry>/gi) || [];
  for (const b of blocks) {
    const title = htmlToText(tag(b, "title"));
    let link = decode(tag(b, "link")).trim();
    if (!link || link.startsWith("<")) {
      const alt = b.match(/<link[^>]*rel=["']alternate["'][^>]*href=["']([^"']+)["']/i) || b.match(/<link[^>]*href=["']([^"']+)["']/i);
      link = alt ? decode(alt[1]) : "";
    }
    const guid = decode(tag(b, "guid") || tag(b, "id")).trim();
    const date = tag(b, "pubDate") || tag(b, "published") || tag(b, "updated") || tag(b, "dc:date");
    const body = tag(b, "description") || tag(b, "summary") || tag(b, "content") || tag(b, "content:encoded");
    const img =
      (b.match(/<media:(?:content|thumbnail)[^>]*url=["']([^"']+)["']/i) || [])[1] ||
      (b.match(/<enclosure[^>]*type=["']image[^"']*["'][^>]*url=["']([^"']+)["']/i) || [])[1] ||
      (b.match(/<enclosure[^>]*url=["']([^"']+\.(?:png|jpe?g|webp|gif))["']/i) || [])[1] ||
      (decode(body).match(/<img[^>]*src=["'](https:[^"']+)["']/i) || [])[1] ||
      "";
    items.push({
      id: guid || link || title,
      title,
      link,
      date: date ? new Date(decode(date).trim()) : null,
      text: htmlToText(body),
      image: img ? decode(img) : "",
    });
  }
  return items;
}

// ── "links" pages (sites without RSS) ─────────────────────────────────
function parseLinks(html, src) {
  const out = new Map();
  const re = /<a\b[^>]*href=["']([^"'#?]+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html))) {
    let href = decode(m[1]);
    if (href.startsWith(src.base)) href = href.slice(src.base.length);
    if (!src.pattern.test(href) || (src.exclude && src.exclude.test(href))) continue;
    const parts = htmlToText(m[2]).split("\n").map((s) => s.trim()).filter(Boolean);
    // pick the longest short-ish line as the title (cards often have category/date lines too)
    const title = parts.filter((p) => p.length > 12 && p.length < 200).sort((a, b) => b.length - a.length)[0] || parts[0] || "";
    const prev = out.get(href);
    if (!prev || (!prev.title && title)) {
      out.set(href, { id: href, title, link: src.base + href, date: null, text: "", image: "" });
    }
  }
  return [...out.values()].filter((i) => i.title);
}

// Fetches the article itself for its description and image (for "links" sources).
async function enrichFromArticle(item) {
  try {
    const html = await fetchText(item.link);
    const meta = (p) =>
      (html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${p}["'][^>]+content=["']([^"']*)["']`, "i")) ||
        html.match(new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]+(?:property|name)=["']${p}["']`, "i")) ||
        [])[1];
    item.title = decode(meta("og:title") || item.title).replace(/\s*\\\s*Anthropic$/, "").trim();
    item.text = decode(meta("og:description") || meta("description") || "");
    // some sites use one generic description on every page; use the article's first paragraph instead
    if (!item.text || /safety and research company/i.test(item.text)) {
      const body = html.match(/<article[\s>][\s\S]*?<\/article>/i)?.[0] || html.match(/<main[\s>][\s\S]*?<\/main>/i)?.[0] || html;
      const paras = [...body.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)].map((m) => htmlToText(m[1])).filter((p) => p.length > 80);
      item.text = paras.slice(0, 2).join("\n\n");
    }
    item.image = decode(meta("og:image") || "");
    const pub = meta("article:published_time");
    if (pub) item.date = new Date(pub);
  } catch {
    /* keep what we have */
  }
  return item;
}

// ── policy pages ──────────────────────────────────────────────────────
function pageText(html) {
  let h = html.replace(/<(script|style|noscript|svg|template|nav|header|footer|form|button)[^>]*>[\s\S]*?<\/\1>/gi, " ");
  const main = h.match(/<main[\s>][\s\S]*<\/main>/i) || h.match(/<article[\s>][\s\S]*<\/article>/i);
  if (main) h = main[0];
  return htmlToText(h)
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 1)
    .join("\n");
}
function findUpdatedDate(text) {
  const m = text.match(/(?:last\s+updated|updated|effective(?:\s+date)?|last\s+modified)\s*(?:on|:)?\s*([A-Z][a-z]+\.?\s+\d{1,2},?\s+\d{4}|\d{1,2}\s+[A-Z][a-z]+\s+\d{4}|\d{4}-\d{2}-\d{2})/i);
  return m ? m[1] : "";
}
function addedLines(oldText, newText) {
  const old = new Set(oldText.split("\n"));
  return newText.split("\n").filter((l) => l.length > 25 && !old.has(l));
}
function removedLines(oldText, newText) {
  const now = new Set(newText.split("\n"));
  return oldText.split("\n").filter((l) => l.length > 25 && !now.has(l));
}

function cleanMarkdown(md = "") {
  return md
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, "$1")
    .replace(/[*_`~]/g, "")
    .replace(/\r\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

async function fetchGithubReleases(src) {
  const headers = {
    "user-agent": UA,
    accept: "application/vnd.github+json",
  };
  if (GITHUB_TOKEN) headers.authorization = `Bearer ${GITHUB_TOKEN}`;
  const res = await fetch(`https://api.github.com/repos/${src.repo}/releases?per_page=30`, {
    headers,
    signal: AbortSignal.timeout(25000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const releases = await res.json();
  return releases
    .filter((r) => !r.draft && !r.prerelease)
    .map((r) => {
      const tagName = String(r.tag_name || "").trim();
      const title = String(r.name || tagName).trim();
      return {
        id: `github:${src.repo}:${tagName}`,
        tag: tagName,
        title,
        link: r.html_url || src.url,
        date: r.published_at || r.created_at ? new Date(r.published_at || r.created_at) : null,
        text: cleanMarkdown(r.body || ""),
        image: "",
      };
    });
}

// ── Discord ───────────────────────────────────────────────────────────
async function ensureWebhookProfile() {
  if (DRY_RUN || !WEBHOOK || !AVATAR_URL) return;
  try {
    const infoRes = await fetch(WEBHOOK, { signal: AbortSignal.timeout(15000) });
    if (!infoRes.ok) return;
    const info = await infoRes.json();
    if (info.avatar && info.name === WEBHOOK_NAME) return;
    const imgRes = await fetch(AVATAR_URL, { signal: AbortSignal.timeout(15000) });
    if (!imgRes.ok) return;
    const mime = (imgRes.headers.get("content-type") || "image/png").split(";")[0].trim();
    const b64 = Buffer.from(await imgRes.arrayBuffer()).toString("base64");
    const patchRes = await fetch(WEBHOOK, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: WEBHOOK_NAME, avatar: `data:${mime};base64,${b64}` }),
      signal: AbortSignal.timeout(15000),
    });
    if (patchRes.ok) console.log("[webhook] updated default name & avatar");
    else console.error(`[webhook] profile update failed: HTTP ${patchRes.status}`);
  } catch (err) {
    console.error(`[webhook] profile sync skipped: ${err.message}`);
  }
}

let pingedThisRun = false;
async function post(src, embed) {
  const cat = CATEGORIES[src.category];
  const ping = ROLE_ID && !pingedThisRun; // one ping per run, not per post
  const payload = {
    username: WEBHOOK_NAME,
    avatar_url: AVATAR_URL,
    content: ping ? `<@&${ROLE_ID}>` : "",
    allowed_mentions: { parse: [], roles: ping ? [ROLE_ID] : [] },
    embeds: [
      {
        color: cat.color,
        author: { name: `${cat.emoji} ${cat.label} · ${src.name}` },
        footer: {
          text: `Source: ${new URL(embed.url || src.url).hostname.replace(/^www\./, "")}`,
          icon_url: AVATAR_URL,
        },
        ...embed,
      },
    ],
  };
  if (DRY_RUN) {
    console.log("\n--- POST ---\n" + JSON.stringify(payload.embeds[0], null, 2));
    return true;
  }
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(WEBHOOK + (WEBHOOK.includes("?") ? "&" : "?") + "wait=true", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (res.status === 429) {
      const j = await res.json().catch(() => ({}));
      await sleep(Math.ceil((j.retry_after || 2) * 1000) + 250);
      continue;
    }
    if (!res.ok) {
      console.error(`Discord error ${res.status}: ${await res.text()}`);
      return false;
    }
    if (ping) pingedThisRun = true;
    await sleep(1200);
    return true;
  }
  return false;
}

function itemEmbed(src, item) {
  const title = (src.titlePrefix && !item.title.toLowerCase().includes(src.name.toLowerCase()) ? src.titlePrefix : "") + item.title;
  const e = {
    title: clip(title, 250),
    url: item.link || src.url,
    description: clip(item.text, src.category === "agent" ? 700 : 400) || undefined,
  };
  if (item.date && !isNaN(item.date)) e.timestamp = item.date.toISOString();
  if (item.image && /^https:\/\//.test(item.image) && !/avatars\.githubusercontent\.com/.test(item.image)) e.image = { url: item.image };
  return e;
}

// ── main ──────────────────────────────────────────────────────────────
await ensureWebhookProfile();

const queue = []; // { src, item }
const failures = [];
const now = Date.now();

for (const src of SOURCES) {
  if (ONLY.length && !ONLY.includes(src.id)) continue;
  try {
    if (src.type === "page") {
      const text = pageText(await fetchText(src.url));
      if (text.length < 500) throw new Error(`page text too short (${text.length})`);
      const hash = sha(text);
      const st = state.pages[src.id];
      if (!st) {
        state.pages[src.id] = { hash, text, checked: new Date().toISOString() };
        stateChanged = true;
        console.log(`[seed] ${src.id}`);
        continue;
      }
      if (hash === st.hash) {
        if (st.pendingHash) { delete st.pendingHash; delete st.pendingCount; stateChanged = true; }
        continue;
      }
      st.pendingCount = st.pendingHash === hash ? (st.pendingCount || 0) + 1 : 1;
      st.pendingHash = hash;
      stateChanged = true;
      if (st.pendingCount < PAGE_CONFIRM_RUNS) {
        console.log(`[pending] ${src.id} changed, waiting to confirm`);
        continue;
      }
      queue.push({ src, page: { text, hash, old: st.text } });
      continue;
    }

    let items =
      src.type === "github-releases"
        ? await fetchGithubReleases(src)
        : src.type === "links"
          ? parseLinks(await fetchText(src.url), src)
          : parseFeed(await fetchText(src.url));
    if (!items.length && src.type !== "github-releases") throw new Error("no items found");
    if (src.skipTitle) items = items.filter((i) => !src.skipTitle.test(i.title));
    // only look at the newest items (some feeds list their whole history)
    if (items.every((i) => i.date && !isNaN(i.date))) items.sort((a, b) => b.date - a.date);
    items = items.slice(0, WINDOW);

    const st = (state.feeds[src.id] ||= { seen: [] });
    const seen = new Set(st.seen);
    const seenTags = new Set(
      [...seen]
        .filter((id) => typeof id === "string" && id.includes("/"))
        .map((id) => id.slice(id.lastIndexOf("/") + 1)),
    );
    const isSeen = (item) => seen.has(item.id) || (item.tag ? seenTags.has(item.tag) : false);
    if (!st.seeded) {
      st.seen = items.map((i) => i.id).slice(0, SEEN_LIMIT);
      st.seeded = new Date().toISOString();
      stateChanged = true;
      console.log(`[seed] ${src.id}: ${items.length} existing items`);
      continue;
    }
    const fresh = items.filter((i) => !isSeen(i));
    for (const item of fresh) {
      if (item.date && !isNaN(item.date) && now - item.date.getTime() > MAX_AGE_DAYS * 864e5) {
        st.seen.unshift(item.id); // old item resurfaced, remember it silently
        stateChanged = true;
        continue;
      }
      queue.push({ src, item });
    }
  } catch (err) {
    failures.push(`${src.id}: ${err.message}`);
  }
}

// oldest first, so the channel reads in order
queue.sort((a, b) => (a.item?.date?.getTime?.() || now) - (b.item?.date?.getTime?.() || now));

let posted = 0;
for (const q of queue) {
  if (posted >= MAX_POSTS_PER_RUN) break;
  const { src } = q;
  let ok;
  if (q.page) {
    const added = addedLines(q.page.old, q.page.text);
    const removed = removedLines(q.page.old, q.page.text);
    const updated = findUpdatedDate(q.page.text);
    const lines = [];
    if (updated) lines.push(`**Last updated:** ${updated}`);
    if (added.length) lines.push("**New text on the page:**\n" + added.slice(0, 3).map((l) => "> " + clip(l, 280)).join("\n"));
    if (removed.length) lines.push("**Removed:**\n" + removed.slice(0, 2).map((l) => "> ~~" + clip(l, 200) + "~~").join("\n"));
    if (!added.length && !removed.length) lines.push("Small wording changes on the page.");
    ok = await post(src, {
      title: clip(`${src.name} was updated`, 250),
      url: src.url,
      description: clip(lines.join("\n\n"), 1800),
      timestamp: new Date().toISOString(),
    });
    if (ok) {
      Object.assign(state.pages[src.id], { hash: q.page.hash, text: q.page.text, changed: new Date().toISOString() });
      delete state.pages[src.id].pendingHash;
      delete state.pages[src.id].pendingCount;
    }
  } else {
    const item = src.type === "links" ? await enrichFromArticle(q.item) : q.item;
    ok = await post(src, itemEmbed(src, item));
    if (ok) state.feeds[src.id].seen.unshift(q.item.id);
  }
  if (ok) { posted++; stateChanged = true; }
}

for (const st of Object.values(state.feeds)) st.seen = [...new Set(st.seen)].slice(0, SEEN_LIMIT);

if (stateChanged) writeFileSync(STATE_FILE, JSON.stringify(state, null, 1) + "\n");

console.log(`\nposted ${posted}/${queue.length} new item(s)${queue.length > posted ? " (rest next run)" : ""}`);
if (failures.length) console.log("source errors:\n  " + failures.join("\n  "));
