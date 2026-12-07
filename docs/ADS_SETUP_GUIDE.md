# Topsqill ads: every key and id, and how to get each one

Each item below gives the key or id first, then where it goes, then the steps to get it.

Where things go:
- **Admin → Ads** means https://topsqill-realty.vercel.app/admin/ads. Type the value, then press **Save**.
- **Server .env** is the file `~/apps/TopsqillRealty/topsqill-backend/.env` on the Hostinger server. Secrets go only here, never in chat or email.

To edit the server .env:
```bash
ssh -i ~/.ssh/topsqill_vps deploy@189.72.150.192
```
```bash
nano ~/apps/TopsqillRealty/topsqill-backend/.env
```
1. Add one line per key, like `NAME=value`, with no quotes and no spaces.
2. Save with **Ctrl+O** then **Enter**, and exit with **Ctrl+X**.
3. After all keys are in, restart (see the end of this guide).

---

## Required

### 1. `WEB_URL`
**Goes in:** server .env

**Steps:**
1. There's nothing to fetch. Use your live website address: `WEB_URL=https://topsqill-realty.vercel.app`
2. When your own domain is live, change it to that.

### 2. Meta ad account id
**Goes in:** Admin → Ads → "Ad account id"

**Steps:**
1. Open **business.facebook.com/settings**, then **Accounts → Ad accounts**.
2. If there's no ad account for Topsqill, click **Add → Create a new ad account** and choose:
   - **Currency:** INR.
   - **Time zone:** Asia/Kolkata (GMT+05:30).
   - Neither can be changed later.
3. Click the ad account and copy the **ID** number shown under its name.
4. In **Ads Manager → Billing & payments**, add a payment method. Otherwise the account isn't active.

### 3. Facebook Page id
**Goes in:** Admin → Ads → "Facebook Page id"

**Steps:**
1. In **business.facebook.com/settings**, open **Accounts → Pages** and click Topsqill's Page.
2. Copy the **ID** shown under the Page name.
3. Accept the lead ads terms once: open **facebook.com/ads/leadgen/tos**, pick Topsqill's Page, and accept.

### 4. `META_APP_SECRET` (and `META_APP_ID`)
**Goes in:** server .env

First, check the .env. If it already has `META_APP_ID` and `META_APP_SECRET`, they're done: use that same app in items 5 and 6.

**Steps, only if they aren't there:**
1. Open **developers.facebook.com/apps** and click **Create app**. Choose the use case **Other**, then the type **Business**, and connect it to Topsqill's business portfolio.
2. Go to **App settings → Basic**:
   - Set **Privacy policy URL** to `https://topsqill-realty.vercel.app/privacy`.
   - Add an icon and a category, then **Save**.
3. On the same page, copy the **App ID** and the **App secret** (click **Show**):
   - `META_APP_ID=…`
   - `META_APP_SECRET=…`
4. With **Add product**, add **Marketing API** and **Webhooks**.
5. Switch the app to **Live** using the toggle at the top. Meta only sends real leads to Live apps.

### 5. `ADS_META_ADS_TOKEN` (system user token)
**Goes in:** server .env

**Steps:**
1. In **business.facebook.com/settings**, open **Users → System users**, click **Add**, name it `topsqill-ads`, and choose the role **Admin**.
2. Click the user, then **Assign assets**, and give it full control of each:
   - your **app**
   - the **ad account**
   - the **Page**
3. Click **Generate new token**:
   - **App:** your app.
   - **Expiration:** **Never**.
   - Tick: `ads_management`, `ads_read`, `business_management`, `leads_retrieval`, `pages_manage_ads`, `pages_manage_metadata`, `pages_read_engagement`, `pages_show_list`.
4. Copy the token now; it's shown only once. It starts with `EAA`:
   - `ADS_META_ADS_TOKEN=…`
5. Let the app read the Page's leads: go to **Business settings → Integrations → Leads access**, choose the Page, and allow your app (CRMs tab) and `topsqill-ads` (People tab). If access is unrestricted, skip this.
6. If Meta says a permission needs **Advanced Access**, request it in the app under **App Review → Permissions and features**.

### 6. Webhook verify word
**Goes in:** Admin → Ads → "Webhook verify word", AND the Meta app

**Steps:**
1. Make up any word, for example `tsq-leads-7342`. Type it in Admin → Ads and **Save**.
2. In **developers.facebook.com**, open your app → **Webhooks**, choose **Page**, then **Subscribe to this object**:
   - **Callback URL:** `https://topsqill-realty.vercel.app/v1/ads/meta/webhook`
   - **Verify token:** the same word.
   - Click **Verify and save**.
3. In the field list, find **leadgen** and click **Subscribe**.
4. After the restart, if Check connections shows "Page sends leads to Topsqill ✕", press **Subscribe the Page** there.

### 7. Custom Audience terms (an acceptance, not a key)
**Goes in:** nothing to copy; you accept once

**Steps:**
1. Open `https://business.facebook.com/ads/manage/customaudiences/tos/?act=AD_ACCOUNT_ID`, putting your ad account id (item 2) in place of `AD_ACCOUNT_ID`.
2. Click **Accept**. This lets members build audiences from their leads.

### 8. Razorpay key id
**Goes in:** Admin → Ads → "Razorpay key id"

**Steps:**
1. Open **dashboard.razorpay.com**. The account must be activated (KYC) under **Account & Settings → Activation**.
2. Switch to **Live mode** using the toggle at the top.
3. Go to **Account & Settings → API Keys → Generate key**.
4. Copy the **Key Id** (`rzp_live_…`). The key secret is shown on the same screen, so keep that screen open for item 9.

### 9. `ADS_RAZORPAY_KEY_SECRET`
**Goes in:** server .env

**Steps:**
1. On the screen from item 8, copy the **Key Secret**. It's shown once; download it if offered.
   - `ADS_RAZORPAY_KEY_SECRET=…`

### 10. `ADS_RAZORPAY_WEBHOOK_SECRET`
**Goes in:** server .env, AND Razorpay's webhook page

**Steps:**
1. Make one on your Mac:
   ```bash
   openssl rand -hex 24
   ```
2. In Razorpay, go to **Account & Settings → Webhooks → Add new webhook**:
   - **URL:** `https://topsqill-realty.vercel.app/v1/payments/razorpay/webhook`
   - **Secret:** the value from step 1.
   - **Events:** `payment.captured`, `payment.failed`, `order.paid`.
   - Click **Create**.
3. Put the same value in .env:
   - `ADS_RAZORPAY_WEBHOOK_SECRET=…`

### 11. Invoice details
**Goes in:** Admin → Ads → "Invoice details"

**Steps:**
1. From Topsqill's GST registration:
   - business name
   - GSTIN
   - registered address
   - billing email
   - state code (the first 2 digits of the GSTIN)
2. **SAC code:** ask your CA.

---

## Optional (skip for now)

### 12. Instagram account id
**Goes in:** Admin → Ads → "Instagram account id"

**Steps:**
1. In **business.facebook.com/settings**, open **Accounts → Instagram accounts**. The account must be a professional account linked to the Page.
2. Copy the **ID**.

Leaving it empty is fine: Instagram ads then show under the Facebook Page's name and picture.

### 13. CRM dataset id and `ADS_META_CAPI_TOKEN`
**Goes in:** Admin → Ads → "CRM dataset id"; the token in server .env

Only needed once campaigns bring about 200 leads a month.

**Steps:**
1. In **Events Manager**, choose **Connect data sources → CRM → Manual code**, and share the dataset with the ad account.
2. Copy the dataset id into Admin → Ads.
3. Only if Check connections says the token can't reach it: generate a token under the dataset's **Settings → Conversions API**, then add `ADS_META_CAPI_TOKEN=…` to .env.

### 14. Google Ads keys
Skip for now. Facebook and Instagram are enough to start.

---

## When everything is in: restart and check
```bash
ssh -i ~/.ssh/topsqill_vps deploy@189.72.150.192 'pm2 restart topsqill-api topsqill-worker --update-env'
```
1. In Admin → Ads, press **Check connections** and fix each ✕ using the text under it.
2. When it says **Ready to run ads**, tick **Members can run ads** and **Save**.
3. Run one small test campaign (₹5,000, default settings) and approve it in **Admin → Campaign reviews**.
4. Send a test lead from **developers.facebook.com/tools/lead-ads-testing**. It should appear in **My Business → Leads** within a minute.
