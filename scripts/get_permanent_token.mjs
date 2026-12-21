/**
 * One-time helper script to generate:
 * 1. A NEVER-EXPIRING Facebook Page Access Token
 * 2. Your FB_PAGE_ID
 * 3. Your linked IG_USER_ID (Instagram Business/Creator account ID)
 *
 * Usage (Windows PowerShell):
 *   $env:META_APP_ID="YOUR_APP_ID"
 *   $env:META_APP_SECRET="YOUR_APP_SECRET"
 *   $env:SHORT_USER_TOKEN="YOUR_SHORT_LIVED_USER_TOKEN"
 *   node scripts/get_permanent_token.mjs
 */

const API_VERSION = (process.env.GRAPH_API_VERSION || "v26.0").trim();
const BASE = `https://graph.facebook.com/${API_VERSION}`;

const APP_ID = (process.env.META_APP_ID || "").trim();
const APP_SECRET = (process.env.META_APP_SECRET || "").trim();
const SHORT_TOKEN = (process.env.SHORT_USER_TOKEN || "").trim();

if (!APP_ID || !APP_SECRET || !SHORT_TOKEN) {
  console.error("Missing env vars. Please set META_APP_ID, META_APP_SECRET, and SHORT_USER_TOKEN.");
  console.error("\nPowerShell example:");
  console.error('  $env:META_APP_ID="1234567890"');
  console.error('  $env:META_APP_SECRET="abcdef123456"');
  console.error('  $env:SHORT_USER_TOKEN="EAAG..."');
  console.error("  node scripts/get_permanent_token.mjs");
  process.exit(1);
}

async function getJson(url) {
  const res = await fetch(url);
  const data = await res.json();
  if (!res.ok || data.error) {
    throw new Error(JSON.stringify(data.error || data, null, 2));
  }
  return data;
}

async function main() {
  console.log(`Using Meta Graph API ${API_VERSION}...\n`);

  // Step 1: Exchange short-lived user token -> 60-day long-lived user token
  const exchangeUrl = new URL(`${BASE}/oauth/access_token`);
  exchangeUrl.searchParams.set("grant_type", "fb_exchange_token");
  exchangeUrl.searchParams.set("client_id", APP_ID);
  exchangeUrl.searchParams.set("client_secret", APP_SECRET);
  exchangeUrl.searchParams.set("fb_exchange_token", SHORT_TOKEN);

  const longLived = await getJson(exchangeUrl);
  const longUserToken = longLived.access_token;
  console.log("Step 1 OK: Obtained 60-day long-lived user token.");

  // Step 2: Fetch Pages + linked Instagram Business Accounts
  // Page tokens fetched using a long-lived user token NEVER expire!
  const accountsUrl = new URL(`${BASE}/me/accounts`);
  accountsUrl.searchParams.set(
    "fields",
    "id,name,access_token,instagram_business_account{id,username}"
  );
  accountsUrl.searchParams.set("access_token", longUserToken);

  const accounts = await getJson(accountsUrl);
  if (!accounts.data || accounts.data.length === 0) {
    console.error("No Facebook Pages found for this token. Make sure pages_show_list permission was granted.");
    process.exit(1);
  }

  console.log("\n=== COPY THESE VALUES INTO GITHUB SECRETS ===");
  for (const page of accounts.data) {
    console.log("--------------------------------------------------");
    console.log(`Page Name         : ${page.name}`);
    console.log(`FB_PAGE_ID        : ${page.id}`);
    console.log(
      `IG_USER_ID        : ${page.instagram_business_account?.id || "(NOT LINKED — link IG Business account to this FB Page!)"}`
    );
    if (page.instagram_business_account?.username) {
      console.log(`IG Username       : @${page.instagram_business_account.username}`);
    }
    console.log(`META_ACCESS_TOKEN : ${page.access_token}`);
  }
  console.log("--------------------------------------------------");
  console.log("\nNote: Keep META_ACCESS_TOKEN secret! Never commit it to Git.");
}

main().catch((err) => {
  console.error("Error:", err.message);
  process.exit(1);
});
