// WhatsApp provider adapter. Switch providers with WA_PROVIDER in .env.
// Meta WhatsApp Cloud API | Twilio | Wati | log (console only, for testing).
const { normalizePhone } = require('./util');

const PROVIDER = (process.env.WA_PROVIDER || 'log').toLowerCase();

async function post(url, headers, body) {
  const res = await fetch(url, { method: 'POST', headers, body });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${PROVIDER} ${res.status}: ${JSON.stringify(json).slice(0, 300)}`);
  return json;
}

// Free-form text. Meta only allows this inside the 24-hour window after the member's last message.
async function sendText(to, text) {
  const phone = normalizePhone(to);
  switch (PROVIDER) {
    case 'meta':
      return post(
        `https://graph.facebook.com/v20.0/${process.env.WA_PHONE_NUMBER_ID}/messages`,
        { Authorization: `Bearer ${process.env.WA_TOKEN}`, 'Content-Type': 'application/json' },
        JSON.stringify({ messaging_product: 'whatsapp', to: phone, type: 'text', text: { body: text } })
      );
    case 'twilio':
      return post(
        `https://api.twilio.com/2010-04-01/Accounts/${process.env.TWILIO_ACCOUNT_SID}/Messages.json`,
        {
          Authorization: 'Basic ' + Buffer.from(`${process.env.TWILIO_ACCOUNT_SID}:${process.env.TWILIO_AUTH_TOKEN}`).toString('base64'),
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        new URLSearchParams({
          From: `whatsapp:${process.env.TWILIO_WHATSAPP_FROM}`,
          To: `whatsapp:+${phone}`,
          Body: text,
        })
      );
    case 'wati':
      return post(
        `${process.env.WATI_API_ENDPOINT}/api/v1/sendSessionMessage/${phone}?messageText=${encodeURIComponent(text)}`,
        { Authorization: `Bearer ${process.env.WATI_TOKEN}` },
        null
      );
    default:
      console.log(`[WhatsApp log -> ${phone}] ${text}`);
      return { logged: true };
  }
}

// Approved template message (required for messages sent outside the 24-hour window).
async function sendTemplate(to, templateName, params, fallbackText) {
  if (PROVIDER !== 'meta') return sendText(to, fallbackText);
  const phone = normalizePhone(to);
  return post(
    `https://graph.facebook.com/v20.0/${process.env.WA_PHONE_NUMBER_ID}/messages`,
    { Authorization: `Bearer ${process.env.WA_TOKEN}`, 'Content-Type': 'application/json' },
    JSON.stringify({
      messaging_product: 'whatsapp',
      to: phone,
      type: 'template',
      template: {
        name: templateName,
        language: { code: process.env.WA_TEMPLATE_LANG || 'en' },
        components: [{ type: 'body', parameters: params.map((p) => ({ type: 'text', text: String(p) })) }],
      },
    })
  );
}

// Normalises incoming webhook payloads from all three providers into [{ from, name, text }].
function parseIncoming(body) {
  const out = [];
  // Meta Cloud API
  if (body && body.object === 'whatsapp_business_account') {
    for (const entry of body.entry || []) {
      for (const change of entry.changes || []) {
        const value = change.value || {};
        const name = value.contacts?.[0]?.profile?.name;
        for (const m of value.messages || []) {
          if (m.type === 'text') out.push({ from: m.from, name, text: m.text.body });
        }
      }
    }
    return out;
  }
  // Twilio (form-encoded: From, Body, ProfileName)
  if (body && body.From && body.Body) {
    out.push({ from: body.From.replace('whatsapp:', ''), name: body.ProfileName, text: body.Body });
    return out;
  }
  // Wati
  if (body && body.waId && body.text) {
    out.push({ from: body.waId, name: body.senderName, text: body.text });
  }
  return out;
}

module.exports = { sendText, sendTemplate, parseIncoming, PROVIDER };
