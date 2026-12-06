import { ValidationError } from './errors.js';
import { parseDateString } from './dates.js';
import { normalizeText } from './sanitize.js';

export function requireNonEmptyString(value, fieldLabel) {
  const text = normalizeText(value);
  if (!text) {
    throw new ValidationError(`${fieldLabel} is required.`);
  }
  return text;
}

export function validateMaxLength(value, maxLength, fieldLabel) {
  const text = normalizeText(value);
  if (text.length > maxLength) {
    throw new ValidationError(`${fieldLabel} must not exceed ${maxLength} characters.`);
  }
  return text;
}

export function validateEnum(value, allowedValues, fieldLabel) {
  if (!allowedValues.includes(value)) {
    throw new ValidationError(`${fieldLabel} must be one of: ${allowedValues.join(', ')}.`);
  }
  return value;
}

export function requireValidDate(dateStr, fieldLabel) {
  try {
    parseDateString(dateStr);
    return dateStr.trim();
  } catch (err) {
    throw new ValidationError(`${fieldLabel}: ${err.message}`);
  }
}

export function normalizeCode(value, fieldLabel = 'Code') {
  const text = requireNonEmptyString(value, fieldLabel).toUpperCase();
  if (!/^[A-Z0-9_-]{2,32}$/.test(text)) {
    throw new ValidationError(
      `${fieldLabel} must be 2–32 characters using letters, numbers, hyphens, or underscores.`
    );
  }
  return text;
}
