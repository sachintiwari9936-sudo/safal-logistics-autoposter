# Safal Logistics — GitHub Actions + Meta Graph API Cloud Auto-Poster (Hinglish Setup Guide)

Ab aapka **laptop band ho ya internet band ho** — GitHub ka free cloud server roz **5 exact IST times** pe aapke **Facebook Page + Instagram Business Account** pe **Feed Posts (3 SEA + 2 AIR) + Stories** automatically post karega!

---

## Daily Schedule (40 Days = 200 Posts + 65 Stories)

| Slot | IST Time | UTC Cron | Days 1–25 | Days 26–33 | Day 34 | Days 35–40 |
|---:|---|---|---|---|---|---|
| 1 | **09:00 AM** | `30 3 * * *` | SEA + Story | SEA + Story | SEA + Story | AIR + Story |
| 2 | **12:00 PM** | `30 6 * * *` | AIR | AIR | AIR | AIR |
| 3 | **03:00 PM** | `30 9 * * *` | SEA | SEA | AIR | AIR |
| 4 | **06:00 PM** | `30 12 * * *` | AIR + Story | AIR | AIR | AIR |
| 5 | **09:00 PM** | `30 15 * * *` | SEA | SEA | AIR | AIR |

- **Total Feed Posts:** 100 SEA + 100 AIR = **200 Posts** (saare SEO captions & hashtags ke saath)
- **Total Stories:** **65 Unique Vertical 9:16 Stories**
- **Auto JPEG Conversion:** Saare PNGs Instagram Graph API ke liye **sRGB JPEG** me already convert ho chuke hain (`media/sea`, `media/air`, `media/stories`).

---

## Step 1: Facebook & Instagram Check (Zaroori!)
1. Aapka **Instagram account** ek **Professional (Business ya Creator)** account hona chahiye.
2. Instagram account ko apne **Facebook Page** se link hona chahiye (`Facebook Page -> Settings -> Linked Accounts -> Instagram`).

---

## Step 2: Meta Developer App & Never-Expiring Token
1. https://developers.facebook.com/apps pe jao → **Create App** → Type: **Business** (ya *Manage everything on your Page* use case).
2. App banne ke baad **Settings → Basic** se copy karo:
   - `App ID` (`META_APP_ID`)
   - `App Secret` (`META_APP_SECRET`)
3. **Graph API Explorer** (`https://developers.facebook.com/tools/explorer/`) kholo:
   - Upar **Meta App** me apna naya app select karo.
   - **Permissions** me yeh permissions add karo:
     - `pages_show_list`
     - `pages_read_engagement`
     - `pages_manage_posts`
     - `instagram_basic`
     - `instagram_content_publish`
     - `business_management`
   - **Generate Access Token** pe click karo aur apna Facebook Page + Instagram account select karke approve karo.
   - Generated **short-lived User Token** copy karo.
4. Ab apne laptop ke PowerShell me yeh chalao (**Never-Expiring Page Token** + `FB_PAGE_ID` + `IG_USER_ID` nikalne ke liye):
   ```powershell
   cd D:\SAFAL_LOGISTICS_SOCIAL_MEDIA_KIT\05_GitHub_Cloud_AutoPoster
   $env:META_APP_ID="YOUR_APP_ID"
   $env:META_APP_SECRET="YOUR_APP_SECRET"
   $env:SHORT_USER_TOKEN="YOUR_SHORT_TOKEN"
   node scripts/get_permanent_token.mjs
   ```
   Output se 3 values save kar lo:
   - `FB_PAGE_ID`
   - `IG_USER_ID`
   - `META_ACCESS_TOKEN` *(Yeh never-expiring Page Token hai — kisi ko share mat karna!)*

---

## Step 3: GitHub Repository Banana aur Code Push Karna
1. https://github.com/new pe ek **Public** repository banao (Public zaroori hai taaki **GitHub Pages** free me images serve kar sake — token GitHub Secrets me **encrypted** rahega, bilkul safe hai!).
   - Example repo name: `safal-logistics-autoposter`
2. Apne laptop ke PowerShell me:
   ```powershell
   cd D:\SAFAL_LOGISTICS_SOCIAL_MEDIA_KIT\05_GitHub_Cloud_AutoPoster
   git init -b main
   git add .
   git commit -m "Initial Safal Logistics 40-day auto-poster"
   git remote add origin https://github.com/YOUR_USERNAME/safal-logistics-autoposter.git
   git push -u origin main
   ```
3. **GitHub Pages ON karo** (taaki Instagram API ko clean `image/jpeg` HTTPS URLs milein):
   - Repo → **Settings** → **Pages**
   - **Source:** `Deploy from a branch`
   - **Branch:** `main` / folder: `/ (root)` → **Save**
   - 1–2 minute baad aapka image URL base ban jayega:
     `https://YOUR_USERNAME.github.io/safal-logistics-autoposter`
   - Test link browser me khol ke check karo:
     `https://YOUR_USERNAME.github.io/safal-logistics-autoposter/media/sea/SEA_001_JNPT_Nhava_Sheva_to_Jebel_Ali_Port.jpg`

---

## Step 4: GitHub Secrets & Variables Add Karna
Repo → **Settings** → **Secrets and variables** → **Actions**

### A. **Secrets** tab → `New repository secret`:
| Name | Value |
|---|---|
| `META_ACCESS_TOKEN` | Step 2 se mila never-expiring Page Access Token |
| `FB_PAGE_ID` | Step 2 se mila Facebook Page ID |
| `IG_USER_ID` | Step 2 se mila Instagram Business Account ID |

### B. **Variables** tab → `New repository variable`:
| Name | Value |
|---|---|
| `MEDIA_BASE_URL` | `https://YOUR_USERNAME.github.io/safal-logistics-autoposter` *(no trailing slash)* |
| `START_DATE` | *(Optional)* e.g. `2026-12-22` — agar blank chhodoge to auto-queue mode me agla unposted post khud uthayega! |

---

## Step 5: Test Run (Dry Run → Live Test)
1. GitHub Repo → **Actions** tab → **Safal Logistics Daily FB & IG Auto-Poster** → **Run workflow**
2. Pehle **`dry_run: true`** rakh kar run karo — logs check karo ki image URL, caption aur day/slot sahi dikh rahe hain.
3. Sab OK dikhe to ek baar **`dry_run: false`** + `day_override: 1` + `slot_override: 1` se live test karo — FB + IG dono pe Day 1 ka 1st post + 1st Story live aa jayega!
4. Bas! Ab **laptop band karo, net band karo** — GitHub Actions roz 5 time pe automatically post karta rahega aur `state/posted.json` update karta rahega taaki **ek bhi duplicate post na ho**!

---

## Extra Tips
- Agar sirf Feed Posts chahiye (Stories band karni ho), to GitHub Variables me `PUBLISH_FB_STORY=false` ya `PUBLISH_IG_STORY=false` set kar do.
- Agar Facebook Graph API `photo_stories` me koi transient error aaye, to Feed Post phir bhi safely publish aur save hota hai — Story warning logs me dikhti hai.
- **Zero Duplicate Guarantee:** Har platform (`fb_post_id`, `ig_media_id`, `fb_story_id`, `ig_story_id`) alag se `state/posted.json` me record hota hai.
- **40 din poore hone ke baad:** Script gracefully `No scheduled post found` print karke bina kisi error ke stop ho jayega.
