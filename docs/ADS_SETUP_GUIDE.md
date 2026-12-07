# Connecting Topsqill's ads: every key and id, step by step

Do the parts in order. Each part says **where to get** each item and **where to put** it:

- **Admin → Ads** means https://topsqill-realty.vercel.app/admin/ads. Ids typed here are not secret. Press **Save** after typing.
- **Server .env** is the file `~/apps/TopsqillRealty/topsqill-backend/.env` on the Hostinger server. Secrets go only here, never in Admin → Ads, chat or email.

At the end you restart the server once and press **Check connections**. Its list tells you what's still wrong and how to fix it.

**Before you start, you need:**
- Admin access to Topsqill's Meta business portfolio (business.facebook.com).
- Topsqill's Facebook Page.
- A Razorpay account.
- About an hour.

---

## How to edit the server .env (you'll do this a few times)

```bash
ssh -i ~/.ssh/topsqill_vps deploy@189.72.150.192
```
```bash
nano ~/apps/TopsqillRealty/topsqill-backend/.env
```

1. Use the arrow keys to go to the end of the file and add one line per item, like `ADS_META_ADS_TOKEN=EAAB...`. Use no quotes and no spaces around `=`. If a line with the same name already exists, change it rather than adding a second one.
2. Save with **Ctrl+O**, then **Enter**. Exit with **Ctrl+X**.
3. Type `exit` to leave the server.

The server only picks the changes up after a restart. That's Part 6, so collect everything first.

---

## Part 1: The website address (server .env)

Ads, lead forms and the privacy link all point to `WEB_URL`. If it isn't set, the server uses `https://topsqill.ai`, which doesn't open today.

| Put in .env | Value |
|---|---|
| `WEB_URL` | `https://topsqill-realty.vercel.app` (or your real domain, once it's live) |

---

## Part 2: Meta (Facebook and Instagram)

### 2.1 Ad account id → Admin → Ads "Ad account id"
1. Open **business.facebook.com/settings**, then **Accounts → Ad accounts**.
2. If there's no ad account for Topsqill, click **Add → Create a new ad account**:
   - **Currency: Indian Rupee (INR).**
   - **Time zone: (GMT+05:30) Asia/Kolkata.**
   - Neither can be changed later. Topsqill charges wallets in rupees and counts days in India time, so both must be exactly these.
3. Click the ad account. Its **ID** is the number under the name. Copy the digits only; "act_" is optional.
4. Add a way to pay Meta: **Ads Manager → Billing & payments → Add payment method** (card, UPI or net banking). Without it the account shows as not active.

### 2.2 Facebook Page id → Admin → Ads "Facebook Page id"
1. In Business settings, open **Accounts → Pages** and click Topsqill's Page. The **ID** is under the name.
2. Accept the lead ads terms for the Page once: open **facebook.com/ads/leadgen/tos**, choose Topsqill's Page and accept. Without this, lead-form ads can't run.

### 2.3 Instagram account id (optional) → Admin → Ads "Instagram account id"
1. The Instagram account must be a professional (business) account linked to the Page.
2. In Business settings, open **Accounts → Instagram accounts** and click the account. Copy the **ID**.
3. If you leave this empty, Instagram ads show under the Facebook Page's name and picture.

### 2.4 The Meta app and its secret → server .env `META_APP_SECRET`
**First check whether the server already has an app.** If the server .env already contains `META_APP_ID` and `META_APP_SECRET` (used by "Connect Facebook" or WhatsApp), use that same app and skip creating one. The leads webhook must live on the app whose secret the server has.

To create one, only if there's none:
1. Open **developers.facebook.com/apps**, click **Create app**, choose the use case **Other**, then the type **Business**.
2. Connect it to Topsqill's business portfolio.
3. Go to **App settings → Basic**:
   - **Privacy policy URL:** `https://topsqill-realty.vercel.app/privacy`
   - Add an app icon and a category, then **Save changes**.
4. On the same page, click **Show** next to **App secret** and copy it. Put it in .env:

| Put in .env | Value |
|---|---|
| `META_APP_SECRET` | the app secret |
| `META_APP_ID` | the App ID (same page), if it isn't there yet |

5. Add the products **Marketing API** and **Webhooks** to the app (the **Add product** button).
6. Switch the app to **Live** (the toggle at the top of the app dashboard). Meta only sends real leads to Live apps.

### 2.5 System user and token → server .env `ADS_META_ADS_TOKEN`
This is the "robot" login Topsqill uses to create ads. It doesn't expire and isn't tied to anyone's personal Facebook.

1. In Business settings, open **Users → System users** and click **Add**. Name it `topsqill-ads` and give it the role **Admin**.
2. Click the system user, then **Assign assets**:
   - **Apps:** your app, with full control.
   - **Ad accounts:** Topsqill's ad account, with full control (manage campaigns).
   - **Pages:** Topsqill's Page, with full control (including ads and leads).
3. Click **Generate new token**:
   - **App:** your app.
   - **Token expiration:** **Never**.
   - Tick these permissions: `ads_management`, `ads_read`, `business_management`, `leads_retrieval`, `pages_manage_ads`, `pages_manage_metadata`, `pages_read_engagement`, `pages_show_list`.
4. Click **Generate token** and copy it straight away; it's shown once.

| Put in .env | Value |
|---|---|
| `ADS_META_ADS_TOKEN` | the token (starts with `EAA`) |

If Meta says a permission needs **Advanced Access** or **App Review**, request it on the app's **App Review → Permissions and features** page. That mostly comes up for `leads_retrieval` and `pages_manage_metadata`.

### 2.6 Let the app read the Page's leads
1. In Business settings, open **Integrations → Leads access** and choose Topsqill's Page.
2. On the **CRMs** tab, make sure your app is allowed. On the **People** tab, make sure the `topsqill-ads` system user is allowed.

If access is "unrestricted" (the default), there's nothing to change.

### 2.7 Leads webhook (how form leads reach Topsqill)
1. In **Admin → Ads**, type any word in **Webhook verify word** (for example `tsq-leads-7342`) and press **Save**.
2. In **developers.facebook.com**, open your app → **Webhooks**. Choose **Page** in the dropdown and click **Subscribe to this object**.
   - **Callback URL:** `https://topsqill-realty.vercel.app/v1/ads/meta/webhook`
   - **Verify token:** the same word as step 1.
   - Click **Verify and save**. If it fails, check the word matches exactly and that you saved it in Admin → Ads.
3. In the field list, find **leadgen** and click **Subscribe**.
4. After the restart (Part 6), **Check connections** may show "Page sends leads to Topsqill ✕". If so, press **Subscribe the Page** there.

### 2.8 Custom Audience terms (needed for "audiences from my leads")
Open this link, with your ad account id in place of `AD_ACCOUNT_ID`, and accept:
`https://business.facebook.com/ads/manage/customaudiences/tos/?act=AD_ACCOUNT_ID`

### 2.9 Lead-quality feedback, Conversion Leads (optional, later)
Skip this until campaigns bring roughly 200 leads a month. When you're ready:
1. In **Events Manager**, choose **Connect data sources → CRM → Manual code**, and share the new dataset with the ad account.
2. Copy the dataset id into **Admin → Ads → CRM dataset id**.
3. If Check connections says the token can't reach the dataset, generate a token under the dataset's **Settings → Conversions API**. Put it in .env as `ADS_META_CAPI_TOKEN`.

### 2.10 Housing category (Admin → Ads checkbox)
Leave it **off** unless Meta rejects an ad for not declaring the Housing category. With it on, Meta forbids age targeting, lookalikes and excluded areas.

---

## Part 3: Razorpay (members adding money to their ad wallet)

### 3.1 Live keys → Admin → Ads "Razorpay key id" and server .env `ADS_RAZORPAY_KEY_SECRET`
1. Open **dashboard.razorpay.com**. Your account must be activated (KYC done) before live keys work: **Account & Settings → Activation**.
2. Switch the dashboard to **Live mode** (the toggle at the top).
3. Go to **Account & Settings → API Keys** and click **Generate key**. Download or copy both values; the secret is shown once.
   - **Key Id** (`rzp_live_…`) goes in **Admin → Ads → Razorpay key id**.
   - **Key Secret** goes in .env:

| Put in .env | Value |
|---|---|
| `ADS_RAZORPAY_KEY_SECRET` | the key secret |

Want to try without real money first? Use **Test mode** keys (`rzp_test_…`) the same way, then swap in the live ones.

### 3.2 Webhook → server .env `ADS_RAZORPAY_WEBHOOK_SECRET`
This credits a member's wallet even if they close the payment page early.
1. Make a long random secret on your Mac:
   ```bash
   openssl rand -hex 24
   ```
2. In Razorpay, go to **Account & Settings → Webhooks → Add new webhook**:
   - **Webhook URL:** `https://topsqill-realty.vercel.app/v1/payments/razorpay/webhook`
   - **Secret:** the value from step 1.
   - **Active events:** `payment.captured`, `payment.failed`, `order.paid`.
   - Click **Create webhook**.

| Put in .env | Value |
|---|---|
| `ADS_RAZORPAY_WEBHOOK_SECRET` | the same secret |

---

## Part 4: Invoice details and fee (Admin → Ads)
- **Business name, GSTIN, registered address, billing email:** as on Topsqill's GST registration.
- **State code:** the first 2 digits of the GSTIN.
- **SAC code:** ask your CA which applies to prepaid advertising credit.
- **Topsqill fee on ad spend (%):** your margin on top of what the ads spend. 0 means no fee.
- **Smallest top-up / smallest campaign:** the defaults of ₹2,000 and ₹5,000 are fine.

Press **Save**.

## Part 5: Google Ads (optional, skip for now)
Facebook and Instagram are enough to start. Google needs a manager account, a developer token (Google approves it, which takes days) and an OAuth client. Leave it empty; the checklist shows it as "not set up", which is fine.

## Part 6: Restart and check
```bash
ssh -i ~/.ssh/topsqill_vps deploy@189.72.150.192 'pm2 restart topsqill-api topsqill-worker --update-env'
```
1. In **Admin → Ads**, press **Check connections**. Fix each ✕ using the text under it; **!** items work but deserve a look.
2. When the top line says **Ready to run ads**, tick **Members can run ads** and press **Save**.
3. Add money to a wallet, then create one small campaign (₹5,000, default settings) and approve it in **Admin → Campaign reviews**.
4. Once it's live, open **developers.facebook.com/tools/lead-ads-testing**, choose the Page and the campaign's form, and click **Create lead**. The lead should appear in the member's **My Business → Leads** within a minute. Check connections then shows the leads webhook ✓.

### What goes where, at a glance
| Item | Where to get it | Where it goes |
|---|---|---|
| Website address | your live site | .env `WEB_URL` |
| Ad account id | Business settings → Accounts → Ad accounts | Admin → Ads |
| Page id | Business settings → Accounts → Pages | Admin → Ads |
| Instagram id (optional) | Business settings → Accounts → Instagram accounts | Admin → Ads |
| App secret | developers.facebook.com → app → App settings → Basic | .env `META_APP_SECRET` |
| System user token | Business settings → Users → System users → Generate token | .env `ADS_META_ADS_TOKEN` |
| Webhook verify word | you make it up | Admin → Ads, and the Meta app's Webhooks page |
| CRM dataset id (optional) | Events Manager | Admin → Ads |
| Dataset token (optional) | Events Manager → dataset → Settings | .env `ADS_META_CAPI_TOKEN` |
| Razorpay key id | Razorpay → Account & Settings → API Keys | Admin → Ads |
| Razorpay key secret | same place | .env `ADS_RAZORPAY_KEY_SECRET` |
| Razorpay webhook secret | you make it (`openssl rand -hex 24`) | Razorpay Webhooks page, and .env `ADS_RAZORPAY_WEBHOOK_SECRET` |
