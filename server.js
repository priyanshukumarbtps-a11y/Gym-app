require('dotenv').config();
const path = require('path');
const express = require('express');
const cron = require('node-cron');
const db = require('./lib/db');
const wa = require('./lib/whatsapp');
const ai = require('./lib/ai');
const { TEMPLATES, buildVars } = require('./lib/templates');
const { ymd, daysBetween, normalizePhone } = require('./lib/util');

const app = express();
const PORT = process.env.PORT || 3000;
const TZ = process.env.TZ_NAME || 'Asia/Kolkata';
const today = () => ymd(new Date(), TZ);

app.use(express.json());
app.use(express.urlencoded({ extended: false })); // Twilio sends form data

// Open routes: health check and the WhatsApp webhook (providers must reach these without a login).
app.get('/health', (req, res) => res.json({ ok: true }));
const OPEN = (p) => p === '/health' || p.startsWith('/webhook/');

// HTTP Basic auth protects the dashboard and admin API. The browser shows a login prompt.
app.use((req, res, next) => {
  if (OPEN(req.path)) return next();
  const expected = process.env.ADMIN_PASSWORD;
  if (!expected) return res.status(500).send('Set ADMIN_PASSWORD in your environment variables.');
  const [scheme, b64] = (req.headers.authorization || '').split(' ');
  const pass = scheme === 'Basic' && b64 ? Buffer.from(b64, 'base64').toString().split(':').slice(1).join(':') : '';
  if (pass === expected) return next();
  res.set('WWW-Authenticate', 'Basic realm="Gym Admin"').status(401).send('Login required');
});

app.use(express.static(path.join(__dirname, 'public')));

// ---------- Helpers ----------
function reminderType(member) {
  if (!member.expiry) return 'wakeup';
  const d = daysBetween(member.expiry, today()); // days until expiry
  if (d > 0) return 'reminder3d';
  if (d === 0) return 'expiryDay';
  return 'comeback';
}

async function sendReminder(member, type) {
  const settings = db.settings();
  const tpl = TEMPLATES[type];
  if (!tpl) throw new Error(`Unknown reminder type: ${type}`);
  const v = buildVars(member, settings);
  const params = tpl.params ? tpl.params(v) : [v.name, v.gym, v.expiry, v.upi];
  const name = process.env[tpl.envKey] || tpl.defaultName;
  return wa.sendTemplate(member.phone, name, params, tpl.text(v));
}

function cleanMember(b) {
  const status = ['active', 'paused', 'left'].includes(b.status) ? b.status : 'active';
  return {
    name: String(b.name || '').trim(),
    phone: normalizePhone(b.phone),
    expiry: b.expiry || null,
    lastVisit: b.lastVisit || null,
    status,
  };
}

function withState(m) {
  const d = m.expiry ? daysBetween(m.expiry, today()) : null;
  const expiryState = d === null ? 'none' : d < 0 ? 'expired' : d <= 3 ? 'expiring' : 'active';
  return { ...m, daysToExpiry: d, expiryState };
}

// ---------- Members API ----------
app.get('/api/members', (req, res) => res.json(db.all('members').map(withState)));

app.post('/api/members', (req, res) => {
  const m = cleanMember(req.body);
  if (!m.name || m.phone.length < 10) return res.status(400).json({ error: 'Name and a valid phone number are required.' });
  res.status(201).json(db.insert('members', m));
});

app.put('/api/members/:id', (req, res) => {
  const m = cleanMember(req.body);
  if (!m.name || m.phone.length < 10) return res.status(400).json({ error: 'Name and a valid phone number are required.' });
  const updated = db.update('members', req.params.id, m);
  if (!updated) return res.status(404).json({ error: 'Member not found.' });
  res.json(updated);
});

app.delete('/api/members/:id', (req, res) => {
  db.remove('members', req.params.id)
    ? res.json({ ok: true })
    : res.status(404).json({ error: 'Member not found.' });
});

// One-click manual reminder. Type is chosen automatically from expiry unless given.
app.post('/api/members/:id/remind', async (req, res) => {
  const member = db.get('members', req.params.id);
  if (!member) return res.status(404).json({ error: 'Member not found.' });
  const type = req.body?.type || reminderType(member);
  try {
    await sendReminder(member, type);
    res.json({ ok: true, type });
  } catch (err) {
    res.status(502).json({ error: `Could not send: ${err.message}` });
  }
});

// ---------- Metrics ----------
app.get('/api/metrics', (req, res) => {
  const t = today();
  const members = db.all('members');
  const days = members.map((m) => (m.expiry ? daysBetween(m.expiry, t) : null));
  const activeIdx = members.map((m, i) => m.status === 'active' && days[i] !== null && days[i] >= 0);
  res.json({
    active: activeIdx.filter(Boolean).length,
    expiringIn3Days: members.filter((m, i) => m.status === 'active' && days[i] !== null && days[i] >= 0 && days[i] <= 3).length,
    expired: members.filter((m, i) => m.status === 'active' && days[i] !== null && days[i] < 0).length,
    newLeads: db.all('leads').filter((l) => l.status === 'new').length,
    totalMembers: members.length,
  });
});

// ---------- Leads & Settings API ----------
app.get('/api/leads', (req, res) => res.json([...db.all('leads')].reverse()));

app.patch('/api/leads/:id', (req, res) => {
  const allowed = ['new', 'trial_booked', 'converted', 'lost'];
  if (!allowed.includes(req.body.status)) return res.status(400).json({ error: 'Invalid status.' });
  const lead = db.update('leads', req.params.id, { status: req.body.status });
  lead ? res.json(lead) : res.status(404).json({ error: 'Lead not found.' });
});

app.get('/api/settings', (req, res) => res.json(db.settings()));

app.put('/api/settings', (req, res) => {
  const b = req.body || {};
  const patch = {};
  if (b.gymName) patch.gymName = String(b.gymName).trim();
  if (b.upiLink) patch.upiLink = String(b.upiLink).trim();
  if (b.discountPercent !== undefined) patch.discountPercent = Number(b.discountPercent) || 0;
  if (Array.isArray(b.trialSlots)) patch.trialSlots = b.trialSlots.map(String).filter(Boolean);
  if (b.fees) {
    patch.fees = {};
    for (const k of ['monthly', 'quarterly', 'halfYearly', 'annual']) {
      if (b.fees[k] !== undefined) patch.fees[k] = Number(b.fees[k]) || 0;
    }
  }
  res.json(db.saveSettings(patch));
});

// ---------- WhatsApp webhook (Meta verification + incoming messages) ----------
app.get('/webhook/whatsapp', (req, res) => {
  if (req.query['hub.mode'] === 'subscribe' && req.query['hub.verify_token'] === process.env.WA_VERIFY_TOKEN) {
    return res.status(200).send(req.query['hub.challenge']);
  }
  res.sendStatus(403);
});

app.post('/webhook/whatsapp', async (req, res) => {
  res.sendStatus(200); // acknowledge fast so the provider does not retry
  try {
    for (const msg of wa.parseIncoming(req.body)) {
      await handleIncoming(msg.from, msg.name, msg.text);
    }
  } catch (err) {
    console.error('Webhook error:', err.message);
  }
});

// The AI receptionist conversation: reply, remember goal and slot, save the lead.
async function handleIncoming(rawFrom, profileName, text) {
  const phone = normalizePhone(rawFrom);
  const settings = db.settings();
  const convo = db.data.convos[phone] || { history: [], goal: null, trialSlot: null };

  convo.history.push({ role: 'user', content: text });
  convo.history = convo.history.slice(-12);

  const result = await ai.reply({ text, history: convo.history, settings, convo });
  if (result.goal) convo.goal = result.goal;
  if (result.trial_slot) convo.trialSlot = result.trial_slot;
  convo.history.push({ role: 'assistant', content: result.reply });
  db.data.convos[phone] = convo;
  db.save();

  let lead = db.all('leads').find((l) => l.phone === phone);
  const status = convo.goal && convo.trialSlot ? 'trial_booked' : 'new';
  if (!lead) {
    lead = db.insert('leads', { phone, name: profileName || null, source: 'whatsapp' });
  }
  db.update('leads', lead.id, {
    name: lead.name || profileName || null,
    goal: convo.goal,
    trialSlot: convo.trialSlot,
    status: lead.status === 'converted' ? 'converted' : status,
    lastMessage: text,
  });

  await wa.sendText(phone, result.reply);
}

// ---------- Daily automation: 10:00 AM gym time ----------
async function runDailyReminders() {
  const t = today();
  let sent = 0;
  for (const m of db.all('members')) {
    if (m.status !== 'active' || !m.phone) continue;
    m.sent = m.sent || {};

    const jobs = [];
    const d = m.expiry ? daysBetween(m.expiry, t) : null;
    if (d === 3) jobs.push(['reminder3d', `reminder3d:${m.expiry}`]);
    if (d === 0) jobs.push(['expiryDay', `expiryDay:${m.expiry}`]);
    if (d === -3) jobs.push(['comeback', `comeback:${m.expiry}`]);
    // Dead-member wake-up: last visit more than 7 days ago, and no fee reminder today.
    if (!jobs.length && m.lastVisit && daysBetween(t, m.lastVisit) > 7) {
      jobs.push(['wakeup', `wakeup:${m.lastVisit}`]);
    }

    for (const [type, key] of jobs) {
      if (m.sent[key]) continue; // never send the same message twice
      try {
        await sendReminder(m, type);
        m.sent[key] = true;
        sent++;
      } catch (err) {
        console.error(`Reminder ${type} failed for ${m.name}: ${err.message}`);
      }
    }
    db.update('members', m.id, { sent: m.sent });
  }
  console.log(`[cron ${t}] Reminders sent: ${sent}`);
}

cron.schedule('0 10 * * *', runDailyReminders, { timezone: TZ });

app.listen(PORT, () => {
  console.log(`Gym Growth app running on port ${PORT} (WhatsApp provider: ${wa.PROVIDER}, timezone: ${TZ})`);
  if (!process.env.ADMIN_PASSWORD) console.warn('WARNING: ADMIN_PASSWORD is not set. Dashboard is locked until you set it.');
});
