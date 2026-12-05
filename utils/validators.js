// Small, dependency-free validation helpers shared across controllers.
const { ObjectId } = require('mongodb');

function isValidObjectId(id) {
  return typeof id === 'string' && ObjectId.isValid(id) && String(new ObjectId(id)) === id;
}

// Accepts any finite number, including decimals and negatives (e.g. "0.25", "-1.5").
function isValidNumber(value) {
  if (value === undefined || value === null || value === '') return false;
  const n = Number(value);
  return Number.isFinite(n);
}

function isValidInteger(value) {
  if (!isValidNumber(value)) return false;
  return Number.isInteger(Number(value));
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

// Correct-answer values can end up as 'A' (Excel import), ' a ' (stray whitespace),
// or 'a' depending on entry path — normalize so comparisons against option keys
// ('a'/'b'/'c'/'d') always work regardless of how the value was stored.
function normalizeAnswer(value) {
  return (value === undefined || value === null) ? '' : String(value).trim().toLowerCase();
}

module.exports = { isValidObjectId, isValidNumber, isValidInteger, isNonEmptyString, normalizeAnswer };
