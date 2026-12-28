import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");

const POSTS_PATH = path.join(ROOT, "schedule", "posts.json");
const STORIES_PATH = path.join(ROOT, "schedule", "stories.json");
const STATE_PATH = path.join(ROOT, "state", "posted.json");

const API_VERSION = (process.env.GRAPH_API_VERSION || "v26.0").trim();
const GRAPH_BASE = `https://graph.facebook.com/${API_VERSION}`;

const DRY_RUN = parseBool(process.env.DRY_RUN, false);
const PUBLISH_FB_FEED = parseBool(process.env.PUBLISH_FB_FEED, true);
const PUBLISH_FB2_FEED = parseBool(process.env.PUBLISH_FB2_FEED, true);
const PUBLISH_IG_FEED = parseBool(process.env.PUBLISH_IG_FEED, true);
const PUBLISH_FB_STORY = parseBool(process.env.PUBLISH_FB_STORY, true);
const PUBLISH_FB2_STORY = parseBool(process.env.PUBLISH_FB2_STORY, true);
const PUBLISH_IG_STORY = parseBool(process.env.PUBLISH_IG_STORY, true);
const PUBLISH_LINKEDIN_FEED = parseBool(process.env.PUBLISH_LINKEDIN_FEED, true);

const ACCESS_TOKEN = (process.env.META_ACCESS_TOKEN || "").trim();
const ACCESS_TOKEN_2 = (process.env.META_ACCESS_TOKEN_2 || "").trim();
const FB_PAGE_ID = (process.env.FB_PAGE_ID || "").trim();
const FB_PAGE_ID_2 = (process.env.FB_PAGE_ID_2 || "").trim();
const IG_USER_ID = (process.env.IG_USER_ID || "").trim();
const LINKEDIN_ACCESS_TOKEN = (process.env.LINKEDIN_ACCESS_TOKEN || "").trim();
const LINKEDIN_PERSON_URN = (process.env.LINKEDIN_PERSON_URN || "").trim();
const LINKEDIN_VERSION = (process.env.LINKEDIN_VERSION || "202607").trim();
const MEDIA_BASE_URL = (process.env.MEDIA_BASE_URL || "").trim().replace(/\/+$/, "");
const START_DATE = (process.env.START_DATE || "").trim();

const DAY_OVERRIDE = parseOptionalInt(process.env.DAY_OVERRIDE);
const SLOT_OVERRIDE = parseOptionalInt(process.env.SLOT_OVERRIDE);

function parseBool(value, fallback) {
  if (value === undefined || value === null || String(value).trim() === "") {
    return fallback;
  }
  const normalized = String(value).trim().toLowerCase();
  return ["1", "true", "yes", "y", "on"].includes(normalized);
}

function parseOptionalInt(value) {
  if (value === undefined || value === null || String(value).trim() === "") {
    return null;
  }
  const n = Number.parseInt(String(value).trim(), 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function saveState(state) {
  state.last_run_utc = new Date().toISOString();
  fs.mkdirSync(path.dirname(STATE_PATH), { recursive: true });
  fs.writeFileSync(STATE_PATH, JSON.stringify(state, null, 2) + "\n", "utf8");
}

function getNowIST() {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const parts = Object.fromEntries(
    formatter.formatToParts(new Date()).map((p) => [p.type, p.value])
  );
  const hour = Number.parseInt(parts.hour === "24" ? "0" : parts.hour, 10);
  const minute = Number.parseInt(parts.minute, 10);
  return {
    dateStr: `${parts.year}-${parts.month}-${parts.day}`,
    hour,
    minute,
    timeStr: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`,
  };
}

function diffDaysISO(dateA, dateB) {
  const a = Date.parse(`${dateA}T00:00:00Z`);
  const b = Date.parse(`${dateB}T00:00:00Z`);
  return Math.round((a - b) / 86400000);
}

function inferSlotFromISTHour(hour) {
  // Scheduled slots (IST): 09:00 (1), 12:00 (2), 15:00 (3), 18:00 (4), 21:00 (5)
  if (hour < 11) return 1;
  if (hour < 14) return 2;
  if (hour < 17) return 3;
  if (hour < 20) return 4;
  return 5;
}

function buildPublicMediaUrl(relativePath) {
  const base = MEDIA_BASE_URL || "https://YOUR_USERNAME.github.io/YOUR_REPO";
  const encodedPath = relativePath
    .replace(/\\/g, "/")
    .split("/")
    .map((seg) => encodeURIComponent(seg))
    .join("/");
  return `${base}/${encodedPath}`;
}

function ensureLocalMediaExists(relativePath) {
  const fullPath = path.join(ROOT, relativePath);
  if (!fs.existsSync(fullPath)) {
    throw new Error(`Local media file missing: ${fullPath}`);
  }
  return fullPath;
}

const HAS_FB2 = Boolean(FB_PAGE_ID_2 && ACCESS_TOKEN_2);
const HAS_LINKEDIN = Boolean(LINKEDIN_ACCESS_TOKEN);

function isPostFullyDone(post, state) {
  const rec = state.posts[post.id] || {};
  const fbOk = !PUBLISH_FB_FEED || Boolean(rec.fb_post_id);
  const fb2Ok = !HAS_FB2 || !PUBLISH_FB2_FEED || Boolean(rec.fb2_post_id);
  const igOk = !PUBLISH_IG_FEED || Boolean(rec.ig_media_id);
  return fbOk && fb2Ok && igOk;
}

function isStoryFullyDone(story, state) {
  const rec = state.stories[story.id] || {};
  const fbOk = !PUBLISH_FB_STORY || Boolean(rec.fb_story_id);
  const fb2Ok = !HAS_FB2 || !PUBLISH_FB2_STORY || Boolean(rec.fb2_story_id);
  const igOk = !PUBLISH_IG_STORY || Boolean(rec.ig_story_id);
  return fbOk && fb2Ok && igOk;
}

function selectTarget(posts, stories, state, istNow) {
  // Explicit manual day/slot override
  if (DAY_OVERRIDE !== null) {
    const slot = SLOT_OVERRIDE || inferSlotFromISTHour(istNow.hour);
    const post = posts.find((p) => p.day === DAY_OVERRIDE && p.slot === slot) || null;
    const story = stories.find((s) => s.day === DAY_OVERRIDE && s.slot === slot) || null;
    return {
      mode: "override",
      day: DAY_OVERRIDE,
      slot,
      post,
      story,
    };
  }

  // Calendar-anchored mode when START_DATE (YYYY-MM-DD in IST) is configured
  if (START_DATE) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(START_DATE)) {
      throw new Error(`Invalid START_DATE format "${START_DATE}". Expected YYYY-MM-DD.`);
    }
    const day = diffDaysISO(istNow.dateStr, START_DATE) + 1;
    const slot = SLOT_OVERRIDE || inferSlotFromISTHour(istNow.hour);

    if (day < 1) {
      return {
        mode: "before_start",
        day,
        slot,
        post: null,
        story: null,
      };
    }

    const post = posts.find((p) => p.day === day && p.slot === slot) || null;
    const story = stories.find((s) => s.day === day && s.slot === slot) || null;
    return {
      mode: "calendar",
      day,
      slot,
      post,
      story,
    };
  }

  // Queue mode (default if START_DATE is blank): pick next unposted item in order
  const nextPost = posts.find((p) => !isPostFullyDone(p, state)) || null;
  if (nextPost) {
    const matchingStory =
      stories.find((s) => s.day === nextPost.day && s.slot === nextPost.slot) || null;
    return {
      mode: "queue",
      day: nextPost.day,
      slot: nextPost.slot,
      post: nextPost,
      story: matchingStory,
    };
  }

  // Check if any story remains unposted after all feed posts finish
  const nextStory = stories.find((s) => !isStoryFullyDone(s, state)) || null;
  return {
    mode: "queue",
    day: nextStory ? nextStory.day : null,
    slot: nextStory ? nextStory.slot : null,
    post: null,
    story: nextStory,
  };
}

function isTransientGraphError(err, status = 0) {
  const meta = err?.metaError;
  if (meta) {
    if (meta.code === 190 || meta.code === 200 || meta.error_subcode === 5258005) {
      return false;
    }
    if (meta.is_transient === true || meta.code === 2 || meta.code === 1) {
      return true;
    }
  }
  if (status >= 500) return true;
  if (err?.name === "TimeoutError" || err?.name === "AbortError" || err?.name === "TypeError") {
    return true;
  }
  return Boolean(err?.isNetworkOrTimeout);
}

async function graphRequest(endpoint, { method = "GET", params = {}, token = ACCESS_TOKEN } = {}) {
  const url = new URL(`${GRAPH_BASE}/${endpoint.replace(/^\/+/, "")}`);
  const payload = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null) {
      payload.set(k, String(v));
    }
  }
  payload.set("access_token", token);

  if (method === "GET") {
    for (const [k, v] of payload.entries()) {
      url.searchParams.set(k, v);
    }
  }

  const retryDelays = [2000, 5000];
  const maxAttempts = 3;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    let status = 0;
    try {
      const fetchOpts =
        method === "GET"
          ? { method: "GET", signal: AbortSignal.timeout(45000) }
          : {
              method,
              headers: { "Content-Type": "application/x-www-form-urlencoded" },
              body: payload.toString(),
              signal: AbortSignal.timeout(45000),
            };

      let response;
      try {
        response = await fetch(url, fetchOpts);
        status = response.status;
      } catch (networkErr) {
        const err = new Error(`Network/timeout error on ${endpoint}: ${networkErr.message}`);
        err.cause = networkErr;
        err.isNetworkOrTimeout = true;
        throw err;
      }

      const text = await response.text();
      let json;
      try {
        json = text ? JSON.parse(text) : {};
      } catch {
        const err = new Error(`Meta API returned non-JSON (${response.status}): ${text.slice(0, 300)}`);
        err.httpStatus = response.status;
        throw err;
      }

      if (!response.ok || json.error) {
        const err = json.error || {};
        const detail = `${err.message || response.statusText} (code=${err.code ?? "?"}, subcode=${err.error_subcode ?? "?"}, transient=${err.is_transient ?? false})`;
        const error = new Error(`Meta Graph API error on ${endpoint}: ${detail}`);
        error.metaError = err;
        error.httpStatus = response.status;
        if (err.code === 190 || err.code === 200 || err.error_subcode === 5258005) {
          console.error(
            `[AUTH/PERMISSION DIAGNOSTIC] Meta API error on ${endpoint} (code=${err.code ?? "?"}, subcode=${err.error_subcode ?? "?"}). Check Meta Developer Account verification/checkpoint, App Live mode, and access token validity.`
          );
        }
        throw error;
      }

      return json;
    } catch (err) {
      const canRetry = attempt < maxAttempts && isTransientGraphError(err, err.httpStatus ?? status);
      if (canRetry) {
        const delayMs = retryDelays[attempt - 1] ?? 5000;
        console.warn(
          `[graphRequest] Transient error on ${endpoint} (attempt ${attempt}/${maxAttempts}), retrying in ${delayMs}ms: ${err.message}`
        );
        await sleep(delayMs);
        continue;
      }
      throw err;
    }
  }
}

async function waitForIgContainer(creationId, maxAttempts = 15, delayMs = 3000) {
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const status = await graphRequest(creationId, {
      method: "GET",
      params: { fields: "status_code,status" },
    });
    const code = status.status_code || "FINISHED";
    console.log(`  IG container ${creationId} status (${attempt}/${maxAttempts}): ${code}`);
    if (code === "FINISHED" || code === "PUBLISHED") {
      return status;
    }
    if (code === "ERROR" || code === "EXPIRED") {
      throw new Error(
        `IG container ${creationId} failed with ${code}: ${JSON.stringify(status)}`
      );
    }
    await sleep(delayMs);
  }
  throw new Error(`IG container ${creationId} timed out waiting for FINISHED status.`);
}

async function resolvePageToken(pageId, rawToken, label) {
  if (!pageId || !rawToken) return rawToken;
  try {
    const me = await graphRequest("me", {
      method: "GET",
      token: rawToken,
      params: { fields: "id,name" },
    });
    if (String(me.id) === String(pageId)) {
      console.log(`[${label}] Token verified as Page token for "${me.name}".`);
      return rawToken;
    }

    console.warn(
      `[${label}] WARNING: Stored secret is a USER token ("${me.name}"), not a permanent Page token! Resolving Page token via /me/accounts in memory...`
    );
    const accounts = await graphRequest("me/accounts", {
      method: "GET",
      token: rawToken,
      params: { fields: "id,name,access_token", limit: "100" },
    });
    const match = (accounts.data || []).find((p) => String(p.id) === String(pageId));
    if (match && match.access_token) {
      console.log(`[${label}] Resolved Page token for "${match.name}" successfully.`);
      return match.access_token;
    }

    console.warn(
      `[${label}] Could not find Page matching FB_PAGE_ID in /me/accounts (${(accounts.data || []).length} pages returned). Using raw token.`
    );
    return rawToken;
  } catch (err) {
    console.warn(`[${label}] Token type check warning: ${err.message}. Proceeding with raw token.`);
    return rawToken;
  }
}

async function publishFbFeed(post, imageUrl, pageId = FB_PAGE_ID, token = ACCESS_TOKEN, label = "FB FEED") {
  console.log(`[${label}] Publishing ${post.id}: ${post.title}`);
  const res = await graphRequest(`${pageId}/photos`, {
    method: "POST",
    token,
    params: {
      url: imageUrl,
      caption: post.caption,
      published: "true",
    },
  });
  const id = res.post_id || res.id;
  console.log(`[${label}] Success -> ${id}`);
  return id;
}

async function publishIgFeed(post, imageUrl) {
  console.log(`[IG FEED] Creating container for ${post.id}: ${post.title}`);
  const container = await graphRequest(`${IG_USER_ID}/media`, {
    method: "POST",
    params: {
      image_url: imageUrl,
      caption: post.caption,
    },
  });
  await waitForIgContainer(container.id);
  const published = await graphRequest(`${IG_USER_ID}/media_publish`, {
    method: "POST",
    params: { creation_id: container.id },
  });
  console.log(`[IG FEED] Success -> ${published.id}`);
  return published.id;
}

async function publishFbStory(story, imageUrl, pageId = FB_PAGE_ID, token = ACCESS_TOKEN, label = "FB STORY") {
  console.log(`[${label}] Uploading unpublished photo for ${story.id}`);
  const upload = await graphRequest(`${pageId}/photos`, {
    method: "POST",
    token,
    params: {
      url: imageUrl,
      published: "false",
    },
  });
  const photoId = upload.id;
  await sleep(2500);

  let lastErr;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const res = await graphRequest(`${pageId}/photo_stories`, {
        method: "POST",
        token,
        params: { photo_id: photoId },
      });
      const storyId = res.post_id || res.id || photoId;
      console.log(`[${label}] Success -> ${storyId}`);
      return storyId;
    } catch (err) {
      lastErr = err;
      const transient = err.metaError?.is_transient || err.metaError?.code === 2;
      if (attempt < 2 && transient) {
        console.warn(`[${label}] Transient error, retrying in 4s: ${err.message}`);
        await sleep(4000);
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

async function publishIgStory(story, imageUrl) {
  console.log(`[IG STORY] Creating story container for ${story.id}`);
  const container = await graphRequest(`${IG_USER_ID}/media`, {
    method: "POST",
    params: {
      image_url: imageUrl,
      media_type: "STORIES",
    },
  });
  await waitForIgContainer(container.id);
  const published = await graphRequest(`${IG_USER_ID}/media_publish`, {
    method: "POST",
    params: { creation_id: container.id },
  });
  console.log(`[IG STORY] Success -> ${published.id}`);
  return published.id;
}

function escapeLinkedInCommentary(text) {
  // LinkedIn Posts API uses "little" text format; escape reserved punctuation
  // while leaving #hashtags unescaped so hashtags stay clickable on LinkedIn.
  return String(text || "").replace(/[\\{}@[\]()<>|*_~]/g, "\\$&");
}

function getMimeTypeForFile(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".png") return "image/png";
  if (ext === ".gif") return "image/gif";
  return "image/jpeg";
}

async function resolveLinkedInAuthorUrn() {
  if (LINKEDIN_PERSON_URN) {
    return LINKEDIN_PERSON_URN.startsWith("urn:li:")
      ? LINKEDIN_PERSON_URN
      : `urn:li:person:${LINKEDIN_PERSON_URN}`;
  }
  const res = await fetch("https://api.linkedin.com/v2/userinfo", {
    headers: { Authorization: `Bearer ${LINKEDIN_ACCESS_TOKEN}` },
  });
  const text = await res.text();
  let json;
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(`LinkedIn /v2/userinfo returned non-JSON (${res.status}): ${text.slice(0, 200)}`);
  }
  if (!res.ok || !json.sub) {
    throw new Error(`LinkedIn /v2/userinfo error (${res.status}): ${JSON.stringify(json)}`);
  }
  console.log(`[LINKEDIN] Resolved author URN for "${json.name || json.sub}" -> urn:li:person:${json.sub}`);
  return `urn:li:person:${json.sub}`;
}

async function publishLinkedInFeed(post, localImagePath, authorUrn) {
  console.log(`[LINKEDIN FEED] Initializing image upload for ${post.id}: ${post.title}`);
  const initRes = await fetch("https://api.linkedin.com/rest/images?action=initializeUpload", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${LINKEDIN_ACCESS_TOKEN}`,
      "LinkedIn-Version": LINKEDIN_VERSION,
      "X-Restli-Protocol-Version": "2.0.0",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      initializeUploadRequest: { owner: authorUrn },
    }),
  });
  const initText = await initRes.text();
  let initJson;
  try {
    initJson = initText ? JSON.parse(initText) : {};
  } catch {
    throw new Error(`LinkedIn initializeUpload non-JSON (${initRes.status}): ${initText.slice(0, 200)}`);
  }
  if (!initRes.ok || !initJson.value?.uploadUrl || !initJson.value?.image) {
    throw new Error(`LinkedIn initializeUpload error (${initRes.status}): ${JSON.stringify(initJson)}`);
  }

  const { uploadUrl, image: imageUrn } = initJson.value;
  const imageBuffer = fs.readFileSync(localImagePath);
  const uploadRes = await fetch(uploadUrl, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${LINKEDIN_ACCESS_TOKEN}`,
      "Content-Type": getMimeTypeForFile(localImagePath),
    },
    body: imageBuffer,
  });
  if (!uploadRes.ok) {
    const errText = await uploadRes.text();
    throw new Error(`LinkedIn image upload failed (${uploadRes.status}): ${errText.slice(0, 200)}`);
  }

  const postRes = await fetch("https://api.linkedin.com/rest/posts", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${LINKEDIN_ACCESS_TOKEN}`,
      "LinkedIn-Version": LINKEDIN_VERSION,
      "X-Restli-Protocol-Version": "2.0.0",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      author: authorUrn,
      commentary: escapeLinkedInCommentary(post.caption),
      visibility: "PUBLIC",
      distribution: {
        feedDistribution: "MAIN_FEED",
        targetEntities: [],
        thirdPartyDistributionChannels: [],
      },
      content: {
        media: {
          id: imageUrn,
          altText: String(post.title || "SAFAL Logistics freight route"),
        },
      },
      lifecycleState: "PUBLISHED",
      isReshareDisabledByAuthor: false,
    }),
  });
  if (!postRes.ok) {
    const errText = await postRes.text();
    throw new Error(`LinkedIn /rest/posts error (${postRes.status}): ${errText.slice(0, 300)}`);
  }

  const postId =
    postRes.headers.get("x-restli-id") ||
    postRes.headers.get("x-linkedin-id") ||
    imageUrn;
  console.log(`[LINKEDIN FEED] Success -> ${postId}`);
  return postId;
}

function validateLiveEnv() {
  const missing = [];
  if (!ACCESS_TOKEN) missing.push("META_ACCESS_TOKEN");
  if (!MEDIA_BASE_URL) missing.push("MEDIA_BASE_URL");
  if ((PUBLISH_FB_FEED || PUBLISH_FB_STORY) && !FB_PAGE_ID) missing.push("FB_PAGE_ID");
  if ((PUBLISH_IG_FEED || PUBLISH_IG_STORY) && !IG_USER_ID) missing.push("IG_USER_ID");
  if (missing.length > 0) {
    throw new Error(
      `Missing required environment variables/secrets: ${missing.join(", ")}`
    );
  }
  if (!MEDIA_BASE_URL.startsWith("https://")) {
    throw new Error(
      `MEDIA_BASE_URL must start with https:// (got "${MEDIA_BASE_URL}")`
    );
  }
}

async function main() {
  const istNow = getNowIST();
  const postsData = readJson(POSTS_PATH);
  const storiesData = readJson(STORIES_PATH);
  const state = fs.existsSync(STATE_PATH)
    ? readJson(STATE_PATH)
    : { version: 1, posts: {}, stories: {}, last_run_utc: null };

  console.log("====================================================");
  console.log("SAFAL LOGISTICS — META CLOUD AUTO-POSTER");
  console.log(`IST Time    : ${istNow.dateStr} ${istNow.timeStr} IST`);
  console.log(`API Version : ${API_VERSION}`);
  console.log(`Mode        : ${DRY_RUN ? "DRY RUN (no live posting)" : "LIVE PUBLISH"}`);
  console.log(`Start Date  : ${START_DATE || "(Queue mode — next unposted)"}`);
  console.log(
    `Targets     : FB_FEED=${PUBLISH_FB_FEED} FB2_FEED=${HAS_FB2 && PUBLISH_FB2_FEED} IG_FEED=${PUBLISH_IG_FEED} LINKEDIN_FEED=${HAS_LINKEDIN && PUBLISH_LINKEDIN_FEED} FB_STORY=${PUBLISH_FB_STORY} FB2_STORY=${HAS_FB2 && PUBLISH_FB2_STORY} IG_STORY=${PUBLISH_IG_STORY}`
  );
  console.log("====================================================");

  const target = selectTarget(postsData.posts, storiesData.stories, state, istNow);
  console.log(
    `Selected    : mode=${target.mode}, day=${target.day ?? "-"}, slot=${target.slot ?? "-"}`
  );

  if (target.mode === "before_start") {
    console.log(`Today (${istNow.dateStr}) is before START_DATE (${START_DATE}). Exiting cleanly.`);
    return;
  }

  if (!target.post && !target.story) {
    console.log("No scheduled post or story found for this slot (or all 40 days are complete!). Exiting cleanly.");
    return;
  }

  if (target.post) {
    ensureLocalMediaExists(target.post.media_path);
    const postUrl = buildPublicMediaUrl(target.post.media_path);
    console.log(`\nFEED POST   : [${target.post.id}] Day ${target.post.day} Slot ${target.post.slot} (${target.post.time_ist} IST) | ${target.post.category}`);
    console.log(`Title       : ${target.post.title}`);
    console.log(`Image URL   : ${postUrl}`);
    console.log(`Caption     :\n${target.post.caption}\n`);
  }

  if (target.story) {
    ensureLocalMediaExists(target.story.media_path);
    const storyUrl = buildPublicMediaUrl(target.story.media_path);
    console.log(`STORY       : [${target.story.id}] Day ${target.story.day} Slot ${target.story.slot} (${target.story.time_ist} IST)`);
    console.log(`Story URL   : ${storyUrl}\n`);
  }

  if (DRY_RUN) {
    console.log("DRY RUN complete. All local files exist and schedule parsed successfully.");
    return;
  }

  validateLiveEnv();

  // Ensure Facebook calls always use Page Access Tokens (auto-resolve if a User Token was pasted)
  const fbToken1 =
    PUBLISH_FB_FEED || PUBLISH_FB_STORY
      ? await resolvePageToken(FB_PAGE_ID, ACCESS_TOKEN, "FB1")
      : ACCESS_TOKEN;
  const fbToken2 =
    HAS_FB2 && (PUBLISH_FB2_FEED || PUBLISH_FB2_STORY)
      ? await resolvePageToken(FB_PAGE_ID_2, ACCESS_TOKEN_2, "FB2")
      : ACCESS_TOKEN_2;

  const linkedinAuthorUrn =
    HAS_LINKEDIN && PUBLISH_LINKEDIN_FEED
      ? await resolveLinkedInAuthorUrn().catch((err) => {
          console.warn(`[LINKEDIN] Could not resolve author URN: ${err.message}`);
          return null;
        })
      : null;

  let criticalErrors = [];
  let storyWarnings = [];
  let stateChanged = false;

  // --- FEED POST ---
  if (target.post) {
    const postUrl = buildPublicMediaUrl(target.post.media_path);
    state.posts[target.post.id] = state.posts[target.post.id] || {
      day: target.post.day,
      slot: target.post.slot,
      category: target.post.category,
      file: target.post.file,
    };
    const rec = state.posts[target.post.id];

    if (PUBLISH_FB_FEED) {
      if (rec.fb_post_id) {
        console.log(`[FB FEED] Already posted (${rec.fb_post_id}). Skipping.`);
      } else {
        try {
          rec.fb_post_id = await publishFbFeed(target.post, postUrl, FB_PAGE_ID, fbToken1, "FB FEED");
          rec.fb_posted_at = new Date().toISOString();
          stateChanged = true;
          saveState(state);
        } catch (err) {
          console.error(`[FB FEED] FAILED: ${err.message}`);
          criticalErrors.push(`FB Feed (${target.post.id}): ${err.message}`);
        }
      }
    }

    if (HAS_FB2 && PUBLISH_FB2_FEED) {
      if (rec.fb2_post_id) {
        console.log(`[FB2 FEED] Already posted (${rec.fb2_post_id}). Skipping.`);
      } else {
        try {
          rec.fb2_post_id = await publishFbFeed(target.post, postUrl, FB_PAGE_ID_2, fbToken2, "FB2 FEED");
          rec.fb2_posted_at = new Date().toISOString();
          stateChanged = true;
          saveState(state);
        } catch (err) {
          console.error(`[FB2 FEED] FAILED: ${err.message}`);
          criticalErrors.push(`FB2 Feed (${target.post.id}): ${err.message}`);
        }
      }
    }

    if (PUBLISH_IG_FEED) {
      if (rec.ig_media_id) {
        console.log(`[IG FEED] Already posted (${rec.ig_media_id}). Skipping.`);
      } else {
        try {
          rec.ig_media_id = await publishIgFeed(target.post, postUrl);
          rec.ig_posted_at = new Date().toISOString();
          stateChanged = true;
          saveState(state);
        } catch (err) {
          console.error(`[IG FEED] FAILED: ${err.message}`);
          criticalErrors.push(`IG Feed (${target.post.id}): ${err.message}`);
        }
      }
    }

    if (HAS_LINKEDIN && PUBLISH_LINKEDIN_FEED) {
      if (rec.linkedin_post_id) {
        console.log(`[LINKEDIN FEED] Already posted (${rec.linkedin_post_id}). Skipping.`);
      } else if (!linkedinAuthorUrn) {
        const msg = `LinkedIn Feed (${target.post.id}): author URN could not be resolved (check LINKEDIN_ACCESS_TOKEN / LINKEDIN_PERSON_URN).`;
        console.warn(`[LINKEDIN FEED] ${msg}`);
        storyWarnings.push(msg);
      } else {
        try {
          const localImagePath = ensureLocalMediaExists(target.post.media_path);
          rec.linkedin_post_id = await publishLinkedInFeed(target.post, localImagePath, linkedinAuthorUrn);
          rec.linkedin_posted_at = new Date().toISOString();
          stateChanged = true;
          saveState(state);
        } catch (err) {
          console.warn(`[LINKEDIN FEED] FAILED: ${err.message}`);
          storyWarnings.push(`LinkedIn Feed (${target.post.id}): ${err.message}`);
        }
      }
    }
  }

  // --- STORIES (isolated so a story permission hiccup never breaks feed tracking) ---
  if (target.story) {
    const storyUrl = buildPublicMediaUrl(target.story.media_path);
    state.stories[target.story.id] = state.stories[target.story.id] || {
      day: target.story.day,
      slot: target.story.slot,
      file: target.story.file,
    };
    const srec = state.stories[target.story.id];

    if (PUBLISH_FB_STORY) {
      if (srec.fb_story_id) {
        console.log(`[FB STORY] Already posted (${srec.fb_story_id}). Skipping.`);
      } else {
        try {
          srec.fb_story_id = await publishFbStory(target.story, storyUrl, FB_PAGE_ID, fbToken1, "FB STORY");
          srec.fb_posted_at = new Date().toISOString();
          stateChanged = true;
          saveState(state);
        } catch (err) {
          console.warn(`[FB STORY] FAILED: ${err.message}`);
          storyWarnings.push(`FB Story (${target.story.id}): ${err.message}`);
        }
      }
    }

    if (HAS_FB2 && PUBLISH_FB2_STORY) {
      if (srec.fb2_story_id) {
        console.log(`[FB2 STORY] Already posted (${srec.fb2_story_id}). Skipping.`);
      } else {
        try {
          srec.fb2_story_id = await publishFbStory(target.story, storyUrl, FB_PAGE_ID_2, fbToken2, "FB2 STORY");
          srec.fb2_posted_at = new Date().toISOString();
          stateChanged = true;
          saveState(state);
        } catch (err) {
          console.warn(`[FB2 STORY] FAILED: ${err.message}`);
          storyWarnings.push(`FB2 Story (${target.story.id}): ${err.message}`);
        }
      }
    }

    if (PUBLISH_IG_STORY) {
      if (srec.ig_story_id) {
        console.log(`[IG STORY] Already posted (${srec.ig_story_id}). Skipping.`);
      } else {
        try {
          srec.ig_story_id = await publishIgStory(target.story, storyUrl);
          srec.ig_posted_at = new Date().toISOString();
          stateChanged = true;
          saveState(state);
        } catch (err) {
          console.warn(`[IG STORY] FAILED: ${err.message}`);
          storyWarnings.push(`IG Story (${target.story.id}): ${err.message}`);
        }
      }
    }
  }

  if (stateChanged) {
    saveState(state);
  }

  console.log("\n--- SUMMARY ---");
  const totalPostsDone = Object.values(state.posts).filter(
    (p) => p.fb_post_id || p.ig_media_id
  ).length;
  const totalStoriesDone = Object.values(state.stories).filter(
    (s) => s.fb_story_id || s.ig_story_id
  ).length;
  console.log(`Posts tracked   : ${totalPostsDone} / ${postsData.posts.length}`);
  console.log(`Stories tracked : ${totalStoriesDone} / ${storiesData.stories.length}`);

  if (storyWarnings.length > 0) {
    console.warn("Story warnings:\n  - " + storyWarnings.join("\n  - "));
  }
  if (criticalErrors.length > 0) {
    console.error("Critical errors:\n  - " + criticalErrors.join("\n  - "));
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error("FATAL:", err.message);
  process.exit(1);
});
