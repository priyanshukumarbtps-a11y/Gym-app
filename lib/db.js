// Simple JSON-file database. No native compilation, works on any host.
// Data is held in memory and written to disk atomically on every change.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const FILE = process.env.DB_FILE || path.join(__dirname, '..', 'data', 'db.json');

const DEFAULTS = () => ({
  members: [],
  leads: [],
  convos: {},
  settings: {
    gymName: process.env.GYM_NAME || 'Your Gym',
    upiLink: process.env.UPI_LINK || 'upi://pay?pa=yourgym@upi',
    fees: { monthly: 1500, quarterly: 4000, halfYearly: 7500, annual: 12000 },
    trialSlots: ['6-7 AM', '7-8 AM', '5-6 PM', '6-7 PM'],
    discountPercent: 10,
  },
});

fs.mkdirSync(path.dirname(FILE), { recursive: true });
const data = fs.existsSync(FILE)
  ? JSON.parse(fs.readFileSync(FILE, 'utf8'))
  : DEFAULTS();

function save() {
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, FILE);
}

const all = (table) => data[table];
const get = (table, id) => data[table].find((r) => r.id === id);

function insert(table, row) {
  const record = { id: crypto.randomUUID(), createdAt: new Date().toISOString(), ...row };
  data[table].push(record);
  save();
  return record;
}

function update(table, id, patch) {
  const record = get(table, id);
  if (!record) return null;
  Object.assign(record, patch);
  save();
  return record;
}

function remove(table, id) {
  const i = data[table].findIndex((r) => r.id === id);
  if (i < 0) return false;
  data[table].splice(i, 1);
  save();
  return true;
}

const settings = () => data.settings;

function saveSettings(patch) {
  data.settings = {
    ...data.settings,
    ...patch,
    fees: { ...data.settings.fees, ...(patch.fees || {}) },
  };
  save();
  return data.settings;
}

module.exports = { data, all, get, insert, update, remove, settings, saveSettings, save };
