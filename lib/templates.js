// Message templates for automated reminders.
// `text` is used for Twilio, Wati, and the console log. For Meta, the same
// variables are sent as ordered parameters to the approved template named in .env.
// Keep the variable order in your Meta template: {{1}}=name {{2}}=gym {{3}}=expiry {{4}}=UPI link.

const TEMPLATES = {
  reminder3d: {
    envKey: 'WA_TPL_REMINDER_3D',
    defaultName: 'fee_reminder_3d',
    text: (v) =>
      `Hi ${v.name}! 👋 Your ${v.gym} membership expires on ${v.expiry} (in 3 days). ` +
      `Renew now to keep your progress going. Pay via UPI: ${v.upi}`,
  },
  expiryDay: {
    envKey: 'WA_TPL_EXPIRY_DAY',
    defaultName: 'fee_expiry_day',
    text: (v) =>
      `Urgent: ${v.name}, your ${v.gym} membership expires TODAY (${v.expiry}). ` +
      `Renew now to avoid missing sessions. Pay via UPI: ${v.upi}`,
  },
  comeback: {
    envKey: 'WA_TPL_COMEBACK',
    defaultName: 'fee_comeback_offer',
    // Comeback template uses name, gym, and UPI link only (no expiry).
    params: (v) => [v.name, v.gym, v.upi],
    text: (v) =>
      `Hi ${v.name}, we miss you at ${v.gym}! Rejoin this week and get ${v.discount}% OFF your renewal. ` +
      `Pay via UPI: ${v.upi}`,
  },
  wakeup: {
    envKey: 'WA_TPL_WAKEUP',
    defaultName: 'member_wakeup',
    // Wake-up template only uses name and gym, so it gets 2 parameters.
    params: (v) => [v.name, v.gym],
    text: (v) =>
      `Hey ${v.name}, it's been a while since your last visit to ${v.gym}. ` +
      `Just 20 minutes today restarts the momentum. See you soon! 💪`,
  },
};

function buildVars(member, settings) {
  return {
    name: (member.name || 'there').split(' ')[0],
    gym: settings.gymName,
    expiry: member.expiry || '-',
    upi: settings.upiLink,
    discount: settings.discountPercent,
  };
}

module.exports = { TEMPLATES, buildVars };
