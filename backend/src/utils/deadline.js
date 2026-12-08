const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

function toDeadline(value) {
  if (!value) return null;

  // A date-only deadline means the final second of that date in Malaysia (UTC+8).
  // Explicitly offset ISO date-times pass through Date parsing as the same instant.
  const dateTime = DATE_ONLY.test(value) ? `${value}T23:59:59+08:00` : value;
  return new Date(dateTime);
}

module.exports = toDeadline;
