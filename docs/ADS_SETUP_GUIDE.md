# Topsqill ads: where to find each key and id you already have

You already have the Meta ad account, the Facebook Page, the Meta app and Razorpay. **Nothing needs creating**: this guide only shows where to find each existing key or id, and where to put it.

Where things go:
- **Admin → Ads** means https://topsqill-realty.vercel.app/admin/ads. Type the value, then press **Save**.
- **Server .env** is `~/apps/TopsqillRealty/topsqill-backend/.env` on the Hostinger server. Secrets go only here.

## Step 0: see which keys the server already has
This prints only "set" or "MISSING", never the values:
```bash
ssh -i ~/.ssh/topsqill_vps deploy@189.72.150.192 'cd ~/apps/TopsqillRealty/topsqill-backend && for k in WEB_URL META_APP_ID META_APP_SECRET ADS_META_ADS_TOKEN ADS_RAZORPAY_KEY_SECRET ADS_RAZORPAY_WEBHOOK_SECRET; do grep -q "^$k=." .env && echo "$k set" || echo "$k MISSING"; done'
```
Skip every item below that shows **set**.

To add a missing one:
```bash
ssh -i ~/.ssh/topsqill_vps deploy@189.72.150.192
```
```bash
nano ~/apps/TopsqillRealty/topsqill-backend/.env
```
1. Add a line `NAME=value`, with no quotes and no spaces.
2. Save with **Ctrl+O** then **Enter**, and exit with **Ctrl+X**.

---

### 1. `WEB_URL`
**Goes in:** server .env

**Where to find it:** it's your website address: `WEB_URL=https://topsqill-realty.vercel.app`

### 2. Meta ad account id
**Goes in:** Admin → Ads → "Ad account id"

**Where to find it:**
1. Open **business.facebook.com/settings**, then **Accounts → Ad accounts**.
2. Click Topsqill's ad account and copy the **ID** number under its name.
   - Or in **Ads Manager**, it's the number after `act=` in the address bar.
3. While you're there, check it shows **INR** and an active **payment method**.

### 3. Facebook Page id
**Goes in:** Admin → Ads → "Facebook Page id"

**Where to find it:**
1. In **business.facebook.com/settings**, open **Accounts → Pages** and click Topsqill's Page.
2. Copy the **ID** under the Page name.
   - Or on the Page itself: **About → Page transparency → Page ID**.

### 4. `META_APP_ID` and `META_APP_SECRET`
**Goes in:** server .env (probably already set: the "Connect Facebook" and WhatsApp features use them)

**Where to find them:**
1. Open **developers.facebook.com/apps** and click Topsqill's app.
2. Go to **App settings → Basic**:
   - **App ID** is at the top.
   - **App secret:** click **Show**.
3. Use this **same app** for the leads webhook in item 6.

### 5. `ADS_META_ADS_TOKEN` (system user token)
**Goes in:** server .env

**Where to find it:** a token is shown only once when it's made, so if it isn't in .env, generate a new one from your existing system user:
1. Open **business.facebook.com/settings**, then **Users → System users**, and click your system user.
2. Check that under **Assigned assets** it has the **ad account**, the **Page** and the **app**. If one is missing, add it with **Assign assets** and give it full control.
3. Click **Generate new token**:
   - **App:** Topsqill's app.
   - **Expiration:** **Never**.
   - Tick: `ads_management`, `ads_read`, `business_management`, `leads_retrieval`, `pages_manage_ads`, `pages_manage_metadata`, `pages_read_engagement`, `pages_show_list`.
4. Copy the token (it starts with `EAA`) and add it to .env as `ADS_META_ADS_TOKEN=…`

### 6. Webhook verify word
**Goes in:** Admin → Ads → "Webhook verify word", AND the Meta app

**Where to find it:** you make it up. It's any word, for example `tsq-leads-7342`.
1. Type it in Admin → Ads and **Save**.
2. In **developers.facebook.com**, open Topsqill's app → **Webhooks**, choose **Page**, then **Subscribe to this object** (or **Edit subscription** if it's already there):
   - **Callback URL:** `https://topsqill-realty.vercel.app/v1/ads/meta/webhook`
   - **Verify token:** the same word.
   - Click **Verify and save**, then **Subscribe** on the **leadgen** field.

### 7. Two one-time acceptances (no key to copy)
1. **Lead ads terms:** open **facebook.com/ads/leadgen/tos**, pick Topsqill's Page, and accept, if it isn't accepted already.
2. **Custom Audience terms:** open `https://business.facebook.com/ads/manage/customaudiences/tos/?act=AD_ACCOUNT_ID`, with the id from item 2 in place of `AD_ACCOUNT_ID`, and accept.

Check connections tells you whether either is still needed.

### 8. Razorpay key id
**Goes in:** Admin → Ads → "Razorpay key id"

**Where to find it:**
1. Open **dashboard.razorpay.com** in **Live mode** (the toggle at the top).
2. Go to **Account & Settings → API Keys**. The **Key Id** (`rzp_live_…`) is listed there.

### 9. `ADS_RAZORPAY_KEY_SECRET`
**Goes in:** server .env

**Where to find it:** Razorpay shows the secret only once, when the key is made.
1. If you saved it then, use that.
2. If not, on the same **API Keys** page click **Regenerate key**. This gives a new Key Id and secret, and the old ones stop working.
3. Put the new Key Id in item 8 and the secret in .env as `ADS_RAZORPAY_KEY_SECRET=…`

### 10. `ADS_RAZORPAY_WEBHOOK_SECRET`
**Goes in:** server .env, AND Razorpay's webhook

**Where to find it:**
1. In Razorpay, go to **Account & Settings → Webhooks**.
2. **If a webhook with this URL already exists:** `https://topsqill-realty.vercel.app/v1/payments/razorpay/webhook`
   - Use the secret you gave it, if you know it.
   - If you don't, click **Edit** and set a new one.
3. **If there's none:** click **Add new webhook** with that URL and the events `payment.captured`, `payment.failed` and `order.paid`.
4. To make a new secret:
   ```bash
   openssl rand -hex 24
   ```
5. Put the same value in Razorpay and in .env as `ADS_RAZORPAY_WEBHOOK_SECRET=…`

### 11. Invoice details
**Goes in:** Admin → Ads → "Invoice details"

**Where to find them:** Topsqill's GST certificate has the business name, GSTIN and registered address. The state code is the first 2 digits of the GSTIN. Ask your CA for the SAC code.

**Optional, skip for now:**
- Instagram account id: Business settings → Accounts → Instagram accounts → ID.
- CRM dataset.
- Google Ads keys.

---

## When everything is in: restart and check
```bash
ssh -i ~/.ssh/topsqill_vps deploy@189.72.150.192 'pm2 restart topsqill-api topsqill-worker --update-env'
```
1. In Admin → Ads, press **Check connections** and fix each ✕ using the text under it.
2. When it says **Ready to run ads**, tick **Members can run ads** and **Save**.
3. Run one small test campaign, then send a test lead from **developers.facebook.com/tools/lead-ads-testing**. It should appear in **My Business → Leads** within a minute.
