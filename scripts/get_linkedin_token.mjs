/**
 * One-time helper script to generate:
 * 1. A 60-day LinkedIn Access Token (with openid, profile, w_member_social)
 * 2. Your LINKEDIN_PERSON_URN (urn:li:person:...)
 *
 * Usage (Windows PowerShell):
 *   $env:LINKEDIN_CLIENT_ID="YOUR_CLIENT_ID"
 *   $env:LINKEDIN_CLIENT_SECRET="YOUR_CLIENT_SECRET"
 *   $env:LINKEDIN_REDIRECT_URI="https://www.linkedin.com/developers/tools/oauth/redirect"
 *   $env:LINKEDIN_AUTH_CODE="YOUR_AUTH_CODE"
 *   node scripts/get_linkedin_token.mjs
 */

const CLIENT_ID = (process.env.LINKEDIN_CLIENT_ID || "").trim();
const CLIENT_SECRET = (process.env.LINKEDIN_CLIENT_SECRET || "").trim();
const REDIRECT_URI = (
  process.env.LINKEDIN_REDIRECT_URI ||
  "https://www.linkedin.com/developers/tools/oauth/redirect"
).trim();
const AUTH_CODE = (process.env.LINKEDIN_AUTH_CODE || "").trim();

if (!CLIENT_ID || !CLIENT_SECRET || !AUTH_CODE) {
  console.error("Missing env vars. Set LINKEDIN_CLIENT_ID, LINKEDIN_CLIENT_SECRET, and LINKEDIN_AUTH_CODE.");
  console.error("\nPowerShell example:");
  console.error('  $env:LINKEDIN_CLIENT_ID="YOUR_CLIENT_ID"');
  console.error('  $env:LINKEDIN_CLIENT_SECRET="YOUR_CLIENT_SECRET"');
  console.error('  $env:LINKEDIN_AUTH_CODE="YOUR_AUTH_CODE"');
  console.error("  node scripts/get_linkedin_token.mjs");
  if (CLIENT_ID) {
    const authUrl = new URL("https://www.linkedin.com/oauth/v2/authorization");
    authUrl.searchParams.set("response_type", "code");
    authUrl.searchParams.set("client_id", CLIENT_ID);
    authUrl.searchParams.set("redirect_uri", REDIRECT_URI);
    authUrl.searchParams.set("scope", "openid profile w_member_social");
    console.error("\nOpen this URL in browser (logged into SAFAL LOGISTICS MUMBAI LinkedIn) to get LINKEDIN_AUTH_CODE:");
    console.error("  " + authUrl.toString());
  }
  process.exit(1);
}

async function main() {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code: AUTH_CODE,
    redirect_uri: REDIRECT_URI,
    client_id: CLIENT_ID,
    client_secret: CLIENT_SECRET,
  });

  const tokenRes = await fetch("https://www.linkedin.com/oauth/v2/accessToken", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });
  const tokenJson = await tokenRes.json();
  if (!tokenRes.ok || !tokenJson.access_token) {
    throw new Error(`Token exchange failed (${tokenRes.status}): ${JSON.stringify(tokenJson)}`);
  }

  const accessToken = tokenJson.access_token;
  const expiresDays = tokenJson.expires_in ? Math.round(tokenJson.expires_in / 86400) : "unknown";

  const userRes = await fetch("https://api.linkedin.com/v2/userinfo", {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const userJson = await userRes.json();
  if (!userRes.ok || !userJson.sub) {
    throw new Error(`Failed to fetch userinfo (${userRes.status}): ${JSON.stringify(userJson)}`);
  }

  console.log("\n=== COPY THESE VALUES INTO GITHUB SECRETS ===");
  console.log("--------------------------------------------------");
  console.log(`LinkedIn Name         : ${userJson.name || "(unknown)"}`);
  console.log(`LINKEDIN_PERSON_URN   : urn:li:person:${userJson.sub}`);
  console.log(`LINKEDIN_ACCESS_TOKEN : ${accessToken}`);
  console.log(`Expires In            : ~${expiresDays} days`);
  console.log("--------------------------------------------------");
  console.log("\nNote: Keep LINKEDIN_ACCESS_TOKEN secret! Never commit it to Git.");
}

main().catch((err) => {
  console.error("Error:", err.message);
  process.exit(1);
});
