// Date and phone helpers. Dates are plain YYYY-MM-DD strings in the gym's timezone.

// Today's date (YYYY-MM-DD) in the given IANA timezone.
function ymd(date, tz) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(date);
}

// Whole days from `earlier` to `later` (both YYYY-MM-DD). Positive if later is after earlier.
function daysBetween(later, earlier) {
  return Math.round((Date.parse(later) - Date.parse(earlier)) / 86400000);
}

// Digits only. 10-digit Indian numbers get the 91 country code.
function normalizePhone(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  return digits.length === 10 ? '91' + digits : digits;
}

module.exports = { ymd, daysBetween, normalizePhone };
