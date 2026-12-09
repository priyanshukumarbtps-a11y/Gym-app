// AI receptionist. Returns { reply, goal, trial_slot } for an incoming message.
// Uses OpenAI or Anthropic if a key is configured; otherwise a free rule-based flow.

function systemPrompt(s, convo) {
  const f = s.fees;
  return `You are the friendly WhatsApp receptionist for ${s.gymName}.
Reply in the same language mix the member uses (Hinglish or English). Keep replies under 60 words and ask only one question at a time.
Steps: (1) find out if their goal is "Weight loss" or "Muscle gain"; (2) offer a free trial slot from: ${s.trialSlots.join(', ')}; (3) once you have both, confirm the booking warmly.
If they ask about fees, share: Monthly Rs ${f.monthly}, Quarterly Rs ${f.quarterly}, Half-yearly Rs ${f.halfYearly}, Annual Rs ${f.annual}.
Known so far: goal = ${convo.goal || 'unknown'}, trial slot = ${convo.trialSlot || 'none'}.
Respond ONLY with JSON: {"reply": string, "goal": "Weight loss" | "Muscle gain" | null, "trial_slot": string | null}. Set goal or trial_slot to null unless the member just stated it.`;
}

async function callOpenAI(system, history) {
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
      response_format: { type: 'json_object' },
      messages: [{ role: 'system', content: system }, ...history],
    }),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(JSON.stringify(json).slice(0, 200));
  return json.choices[0].message.content;
}

async function callAnthropic(system, history) {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': process.env.ANTHROPIC_API_KEY,
      'anthropic-version': '2023-06-01',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: process.env.ANTHROPIC_MODEL || 'claude-haiku-5-5',
      max_tokens: 400,
      system,
      messages: history,
    }),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(JSON.stringify(json).slice(0, 200));
  return json.content.map((b) => b.text || '').join('');
}

// Pull the JSON object out of a model reply, even if it added extra text around it.
function parseJson(raw) {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  return JSON.parse(raw.slice(start, end + 1));
}

// Free fallback: simple keyword flow so the bot still works without any AI key.
function ruleBased(text, s, convo) {
  const t = text.toLowerCase();
  let goal = null;
  let slot = null;

  if (!convo.goal) {
    if (/loss|lose|fat|weight|vajan|kam/.test(t)) goal = 'Weight loss';
    else if (/muscle|gain|bulk|build|mass|body/.test(t)) goal = 'Muscle gain';
  }
  const effectiveGoal = convo.goal || goal;

  if (effectiveGoal && !convo.trialSlot) {
    const hit = s.trialSlots.find((x) => t.includes(x.toLowerCase()));
    if (hit) slot = hit;
    else if (/am|pm|\d|subah|shaam|morning|evening/.test(t)) slot = text.trim().slice(0, 40);
  }
  const effectiveSlot = convo.trialSlot || slot;

  const f = s.fees;
  const feeLine = /fee|price|cost|kitna|rate|charge/.test(t)
    ? `Fees: Monthly ₹${f.monthly}, Quarterly ₹${f.quarterly}, Half-yearly ₹${f.halfYearly}, Annual ₹${f.annual}. `
    : '';

  let reply;
  if (!effectiveGoal) {
    reply = `${feeLine}Welcome to ${s.gymName}! 💪 Aapka goal kya hai: Weight loss ya Muscle gain?`;
  } else if (!effectiveSlot) {
    reply = `${feeLine}Great, ${effectiveGoal} ke liye perfect! Free trial ke liye kaunsa slot best rahega: ${s.trialSlots.join(', ')}?`;
  } else {
    reply = `Done! Aapka Free Trial ${effectiveSlot} ke liye book ho gaya hai. Trainer aapka intro karenge. Water bottle aur comfortable shoes saath laayein. See you! 🙌`;
  }
  return { reply, goal, trial_slot: slot };
}

async function reply({ text, history, settings, convo }) {
  const provider = (process.env.AI_PROVIDER || '').toLowerCase()
    || (process.env.OPENAI_API_KEY ? 'openai' : process.env.ANTHROPIC_API_KEY ? 'anthropic' : 'rules');

  if (provider !== 'rules') {
    try {
      const system = systemPrompt(settings, convo);
      const raw = provider === 'anthropic'
        ? await callAnthropic(system, history)
        : await callOpenAI(system, history);
      const parsed = parseJson(raw);
      if (parsed && parsed.reply) return parsed;
    } catch (err) {
      console.error('AI call failed, using rule-based reply:', err.message);
    }
  }
  return ruleBased(text, settings, convo);
}

module.exports = { reply };
    
