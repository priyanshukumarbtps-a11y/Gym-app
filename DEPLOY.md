# Gym Growth & Retention Automation: Setup and Deployment

This guide assumes no prior experience. Follow the steps in order.

---

## 1. What you're getting

| Feature | Where it lives |
|---|---|
| Member list, add/edit, status, “Send reminder” button | Dashboard (`/`) |
| Metrics: Active, Expiring in 3 days, Expired, New leads | Top cards on dashboard |
| AI WhatsApp receptionist (Hinglish/English, goal, fees, free trial) | `POST /webhook/whatsapp` |
| Leads saved automatically | “Leads” tab |
| Daily fee reminders at 10:00 AM (3 days before, on expiry, 3 days after with 10% off) | Cron job in `server.js` |
| Dead-member wake-up (no visit for 7+ days) | Cron job in `server.js` |

```
gym-growth-app/
├── server.js            # Express server, API, webhook, daily cron
├── package.json
├── .env.example         # Copy to .env and fill in
├── DEPLOY.md            # This file
├── lib/
│   ├── db.js            # JSON-file database (no install issues)
│   ├── ai.js            # OpenAI / Claude receptionist + free fallback
│   ├── whatsapp.js      # Meta / Twilio / Wati adapter
│   ├── templates.js     # Reminder message text
│   └── util.js          # Date and phone helpers
├── public/
│   └── index.html       # Tailwind admin dashboard
└── data/                # Created automatically; holds db.json
```

---

## 2. Run it on your computer first (optional but recommended)

1. Install **Node.js 18 or newer** from https://nodejs.org (choose the LTS version).
2. Open a terminal inside the `gym-growth-app` folder.
3. Install the packages:
   ```bash
   npm install
   ```
4. Create your settings file:
   - **Windows:** `copy .env.example .env`
   - **Mac/Linux:** `cp .env.example .env`
5. Open `.env` in a text editor. At minimum, set `ADMIN_PASSWORD` to a long random string. Leave `WA_PROVIDER=log` for now.
6. Start the app:
   ```bash
   npm start
   ```
7. Open http://localhost:3000 in your browser. Log in with any username and your `ADMIN_PASSWORD`.

With `WA_PROVIDER=log` and no AI key, messages are printed in the terminal instead of being sent. This lets you test everything for free.

---

## 3. Get your API keys

### A. WhatsApp (pick one provider)

**Option 1: Meta WhatsApp Cloud API (cheapest for production)**
1. Go to https://developers.facebook.com and create an app of type **Business**.
2. Add the **WhatsApp** product. Note the **Phone number ID** and create a **permanent access token** under System Users in Meta Business Settings.
3. Under **Message Templates** (in WhatsApp Manager), create and get approved these four templates. Use **English** and keep the variable order exactly as shown:

| Template name (put in `.env`) | Body text | Variables |
|---|---|---|
| `fee_reminder_3d` | Hi {{1}}! Your {{2}} membership expires on {{3}} (in 3 days). Renew now to keep your progress going. Pay via UPI: {{4}} | name, gym, expiry, UPI link |
| `fee_expiry_day` | Urgent: {{1}}, your {{2}} membership expires TODAY ({{3}}). Renew now to avoid missing sessions. Pay via UPI: {{4}} | name, gym, expiry, UPI link |
| `fee_comeback_offer` | Hi {{1}}, we miss you at {{2}}! Rejoin this week and get 10% OFF your renewal. Pay via UPI: {{3}} | name, gym, UPI link |
| `member_wakeup` | Hey {{1}}, it's been a while since your last visit to {{2}}. Just 20 minutes today restarts the momentum. See you soon! | name, gym |

   Meta requires templates for any message sent more than 24 hours after the member last messaged you, which is what the reminders are. Approval usually takes minutes to a few hours.

   Note: the `fee_comeback_offer` template text should say **10%** directly, because it's hard-coded in the approved text. If you change the discount, create a new template. Variable order matters: the comeback template takes 3 values, the other reminders take 4.

4. Set `WA_PROVIDER=meta`, `WA_TOKEN`, `WA_PHONE_NUMBER_ID`, and `WA_VERIFY_TOKEN` (any secret string you invent) in `.env`.

**Option 2: Twilio WhatsApp:** set `WA_PROVIDER=twilio` and fill the `TWILIO_*` values. Twilio sends reminders as plain text, so template approval is handled in Twilio's console for production use.

**Option 3: Wati:** set `WA_PROVIDER=wati` and fill `WATI_API_ENDPOINT` and `WATI_TOKEN`.

### B. AI receptionist (pick one)

- **OpenAI:** create a key at https://platform.openai.com/api-keys. Set `AI_PROVIDER=openai` and `OPENAI_API_KEY`.
- **Claude:** create a key at https://console.anthropic.com. Set `AI_PROVIDER=anthropic` and `ANTHROPIC_API_KEY`.
- **No AI:** set `AI_PROVIDER=rules`. The built-in keyword flow still captures goals, books trial slots, and answers fee questions.

---

## 4. Deploy to Render (easiest for beginners)

1. **Put the code on GitHub.** Create a free account at https://github.com, click **New repository**, and upload all the files in `gym-growth-app` (drag and drop works). **Do not upload `.env`**, only `.env.example`.
2. Create a free account at https://render.com and sign in with GitHub.
3. Click **New → Web Service**, select your repository, and set:
   - **Runtime:** Node
   - **Build command:** `npm install`
   - **Start command:** `npm start`
4. Under **Environment**, add each variable from your `.env` one at a time (name on the left, value on the right). Include `ADMIN_PASSWORD`, `WA_*`, `AI_*`, `GYM_NAME`, `UPI_LINK`, and `TZ_NAME=Asia/Kolkata`.
5. **Important, keep your data:** Render's free disk is wiped on every redeploy. Under **Disks**, add a disk mounted at `/var/data` (1 GB, paid plan). Then set the environment variable `DB_FILE=/var/data/db.json`.
6. Click **Create Web Service**. After a few minutes you get a URL like `https://your-gym-app.onrender.com`.
7. Open that URL, log in, and check the dashboard loads.

**Paid plan note:** Render's free web services go to sleep after 15 minutes without traffic, and the 10:00 AM cron job won't run while asleep. For reliable daily reminders, use the Starter plan (or Railway, or a VPS below).

### Alternative: Railway
1. Sign in at https://railway.app, choose **New Project → Deploy from GitHub repo**.
2. Add variables under **Variables** (same as step 4 above).
3. Under **Volumes**, add a volume mounted at `/data`, then set `DB_FILE=/data/db.json`.

### Alternative: VPS (Ubuntu, e.g., DigitalOcean or Hostinger)
```bash
sudo apt update && sudo apt install -y nodejs npm git
git clone <your-repo-url> gym-growth-app && cd gym-growth-app
npm install
cp .env.example .env && nano .env      # fill in values, then Ctrl+O, Enter, Ctrl+X
sudo npm install -g pm2
pm2 start server.js --name gym-app && pm2 save && pm2 startup
```
Put Nginx or Caddy in front of it for HTTPS on your domain, proxying to port 3000.

---

## 5. Connect WhatsApp to your webhook

1. Your webhook URL is: `https://YOUR-APP-URL/webhook/whatsapp`
2. In the Meta developer dashboard, go to **WhatsApp → Configuration → Webhook**.
3. Paste the webhook URL and the **same** `WA_VERIFY_TOKEN` value from your `.env`.
4. Click **Verify and save**, then subscribe to the **messages** field.
5. Send a message from your phone to the WhatsApp Business number. The receptionist should reply within seconds, and the lead appears in the **Leads** tab.

For Twilio, paste the same URL into the Sandbox's “WHEN A MESSAGE COMES IN” field. For Wati, use its webhook settings.

---

## 6. Set up your gym in the dashboard

1. Open **Settings**. Set the gym name, your UPI link (for example `upi://pay?pa=yourname@upi&pn=YourGym`), fees, discount, and trial slots. Save.
   These settings override the `GYM_NAME` and `UPI_LINK` values in `.env` after the first run.
2. Open **Members → Add member** and add a test member with your own number and an expiry date 3 days from today.
3. Click **Send reminder** to test the message.

---

## 7. How the automation works

| Time / trigger | Condition | Message |
|---|---|---|
| Every day, 10:00 AM (gym timezone) | Expiry is exactly 3 days away | Polite reminder with UPI link |
| Every day, 10:00 AM | Expiry is today | Urgent renewal alert |
| Every day, 10:00 AM | Expired 3 days ago | Comeback offer, 10% off |
| Every day, 10:00 AM | Last visit more than 7 days ago (and no fee message today) | Motivational check-in |

- Members marked **Paused** or **Left** never receive automatic messages.
- Each message is sent once per expiry date or per inactivity period. It won't spam the same member.
- The **Send reminder** button sends the right message for that member right away.

---

## 8. Test checklist before you sell or go live

- [ ] Dashboard loads and asks for your password.
- [ ] You can add, edit, and delete a member.
- [ ] The four metric cards update.
- [ ] “Send reminder” delivers a WhatsApp message (or shows in the console with `log` mode).
- [ ] Sending a WhatsApp message to your business number gets a reply and creates a lead.
- [ ] Settings changes show up in the next message.
- [ ] Logs show `[cron ...] Reminders sent:` each morning after 10:00 AM.

---

## 9. Selling it to gyms (white-label tips)

- Change `GYM_NAME`, `UPI_LINK`, and the fees in **Settings** for each client. Deploy one instance per gym so data stays separate.
- Replace the title “Gym Admin” in `public/index.html` and the logo text with the client's brand.
- Each client needs its own WhatsApp Business number and its own Meta templates, approved under their name.
- Charge a setup fee plus a monthly hosting fee, which covers Render/Railway plus WhatsApp and AI usage.

---

## 10. Troubleshooting

| Problem | Fix |
|---|---|
| “Set ADMIN_PASSWORD” message | Add `ADMIN_PASSWORD` to your environment variables and redeploy. |
| Webhook verification fails | `WA_VERIFY_TOKEN` in `.env` must match exactly what you typed in Meta. |
| Reminder says “Could not send” | Check the Meta template name and variable order; check the token has not expired. |
| Reply is generic / no AI | Check `OPENAI_API_KEY` or `ANTHROPIC_API_KEY`; the logs will say “AI call failed”. |
| Data disappeared after redeploy | You haven't attached a persistent disk/volume. See step 4.5 or the Railway note. |
| No reminders sent in the morning | Your host may be sleeping (Render free plan). Use a paid plan or a VPS. |
| Phone number not working | Include the country code (for example 919876543210). A 10-digit Indian number gets 91 added automatically. |

---

**Security reminder:** Keep `.env` private. If you ever paste a key into a chat, email, or public repo, revoke it in the provider's dashboard and create a new one.
