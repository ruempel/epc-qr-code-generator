export class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ValidationError';
  }
}

const IBAN_LENGTHS = new Map([
  ['AD', 24],
  ['AL', 28],
  ['AT', 20],
  ['AZ', 28],
  ['BA', 20],
  ['BE', 16],
  ['BG', 22],
  ['BH', 22],
  ['BR', 29],
  ['BY', 28],
  ['CH', 21],
  ['CR', 22],
  ['CY', 28],
  ['CZ', 24],
  ['DE', 22],
  ['DK', 18],
  ['DO', 28],
  ['EE', 20],
  ['EG', 29],
  ['ES', 24],
  ['FI', 18],
  ['FO', 18],
  ['FR', 27],
  ['GB', 22],
  ['GE', 22],
  ['GI', 23],
  ['GL', 18],
  ['GR', 27],
  ['GT', 28],
  ['HR', 21],
  ['HU', 28],
  ['IE', 22],
  ['IL', 23],
  ['IQ', 23],
  ['IS', 26],
  ['IT', 27],
  ['JO', 30],
  ['KW', 30],
  ['KZ', 20],
  ['LB', 28],
  ['LC', 32],
  ['LI', 21],
  ['LT', 20],
  ['LU', 20],
  ['LV', 21],
  ['MC', 27],
  ['MD', 24],
  ['ME', 22],
  ['MK', 19],
  ['MR', 27],
  ['MT', 31],
  ['MU', 30],
  ['NL', 18],
  ['NO', 15],
  ['PK', 24],
  ['PL', 28],
  ['PS', 29],
  ['PT', 25],
  ['QA', 29],
  ['RO', 24],
  ['RS', 22],
  ['SA', 24],
  ['SC', 31],
  ['SD', 18],
  ['SE', 24],
  ['SI', 19],
  ['SK', 24],
  ['SM', 27],
  ['ST', 25],
  ['SV', 28],
  ['TL', 23],
  ['TN', 24],
  ['TR', 26],
  ['UA', 29],
  ['VA', 22],
  ['VG', 24],
  ['XK', 20],
]);

const EEA_COUNTRIES = new Set([
  'AT', 'BE', 'BG', 'CY', 'CZ', 'DE', 'DK', 'EE', 'ES', 'FI',
  'FR', 'GR', 'HR', 'HU', 'IE', 'IS', 'IT', 'LI', 'LT', 'LU',
  'LV', 'MT', 'NL', 'NO', 'PL', 'PT', 'RO', 'SE', 'SI', 'SK',
]);

const MAX_PAYLOAD_BYTES = 331;

export function normalizeIban(iban) {
  if (typeof iban !== 'string') {
    return '';
  }
  return iban.replace(/\s+/g, '').toUpperCase();
}

export function formatIbanForDisplay(iban) {
  const normalized = normalizeIban(iban);
  return normalized.replace(/(.{4})/g, '$1 ').trim();
}

export function validateIban(iban) {
  const normalized = normalizeIban(iban);
  if (!normalized) {
    throw new ValidationError('IBAN is required.');
  }

  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{1,30}$/.test(normalized) || normalized.length > 34) {
    throw new ValidationError(
      'Invalid IBAN format. Expected 2-letter country code, 2 check digits, and up to 30 alphanumeric characters.'
    );
  }

  const countryCode = normalized.slice(0, 2);
  const expectedLength = IBAN_LENGTHS.get(countryCode);
  if (expectedLength !== undefined) {
    if (normalized.length !== expectedLength) {
      throw new ValidationError(
        `Invalid IBAN length for ${countryCode}: expected ${expectedLength} characters, got ${normalized.length}.`
      );
    }
  } else if (normalized.length < 15) {
    throw new ValidationError(`IBAN is too short (${normalized.length} characters).`);
  }

  const rearranged = normalized.slice(4) + normalized.slice(0, 4);
  let numericString = '';
  for (const ch of rearranged) {
    const code = ch.charCodeAt(0);
    if (code >= 65 && code <= 90) {
      numericString += String(code - 55);
    } else {
      numericString += ch;
    }
  }

  if (BigInt(numericString) % 97n !== 1n) {
    throw new ValidationError('Invalid IBAN checksum (MOD-97 check failed).');
  }

  return normalized;
}

export function validateBic(bic) {
  if (bic === undefined || bic === null || String(bic).trim() === '') {
    return '';
  }

  const normalized = String(bic).replace(/\s+/g, '').toUpperCase();
  if (!/^[A-Z]{4}[A-Z]{2}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(normalized)) {
    throw new ValidationError(
      'Invalid BIC format. Expected 8 or 11 characters (e.g., DEUTDEFF or DEUTDEFF500).'
    );
  }
  return normalized;
}

export function validateAmount(amount) {
  if (amount === undefined || amount === null) {
    return '';
  }

  const raw = String(amount).trim();
  if (raw === '') {
    return '';
  }

  let cleaned = raw.replace(/^EUR\s*/i, '').trim();

  // Support European decimal comma when no dot is present (e.g. "12,50")
  if (/^\d+,\d{1,2}$/.test(cleaned)) {
    cleaned = cleaned.replace(',', '.');
  }

  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) {
    throw new ValidationError(
      `Invalid amount "${raw}". Use a positive number with up to 2 decimal places (e.g., 12.50).`
    );
  }

  const [wholePart, fracPart = ''] = cleaned.split('.');
  const cents = BigInt(wholePart) * 100n + BigInt(fracPart.padEnd(2, '0'));

  if (cents < 1n || cents > 99999999999n) {
    throw new ValidationError('Amount must be between EUR 0.01 and EUR 999999999.99.');
  }

  const euros = cents / 100n;
  const remCents = cents % 100n;
  return `EUR${euros}.${String(remCents).padStart(2, '0')}`;
}

export function validateTextField(value, fieldName, maxLength, { required = false } = {}) {
  if (value === undefined || value === null) {
    if (required) {
      throw new ValidationError(`${fieldName} is required.`);
    }
    return '';
  }

  const trimmed = String(value).trim();
  if (!trimmed) {
    if (required) {
      throw new ValidationError(`${fieldName} is required.`);
    }
    return '';
  }

  if (/[\x00-\x1F\x7F]/.test(trimmed)) {
    throw new ValidationError(`${fieldName} must not contain line breaks or control characters.`);
  }

  if (trimmed.length > maxLength) {
    throw new ValidationError(
      `${fieldName} exceeds maximum length of ${maxLength} characters (got ${trimmed.length}).`
    );
  }

  return trimmed;
}

export function validatePurposeCode(purposeCode) {
  if (purposeCode === undefined || purposeCode === null || String(purposeCode).trim() === '') {
    return '';
  }

  const normalized = String(purposeCode).trim().toUpperCase();
  if (!/^[A-Z0-9]{1,4}$/.test(normalized)) {
    throw new ValidationError(
      'Invalid purpose code. Expected 1 to 4 alphanumeric characters (ISO 20022 AT-44 code).'
    );
  }
  return normalized;
}

export function buildEpcPayload({
  recipient,
  iban,
  amount,
  reference,
  structuredReference,
  bic,
  purposeCode,
  info,
} = {}) {
  const validRecipient = validateTextField(recipient, 'Recipient', 70, { required: true });
  const validIban = validateIban(iban);
  const validBic = validateBic(bic);
  const validAmount = validateAmount(amount);
  const validPurposeCode = validatePurposeCode(purposeCode);
  const validStructuredRef = validateTextField(structuredReference, 'Structured reference', 35);
  const validReference = validateTextField(reference, 'Reference', 140);
  const validInfo = validateTextField(info, 'Beneficiary information', 70);

  if (validStructuredRef && validReference) {
    throw new ValidationError(
      'Cannot specify both a structured reference and an unstructured reference (EPC069-12 allows only one).'
    );
  }

  const warnings = [];
  const countryCode = validIban.slice(0, 2);
  if (!validBic && !EEA_COUNTRIES.has(countryCode)) {
    warnings.push(
      `IBAN country "${countryCode}" is outside the EEA; EPC069-12 requires a BIC for non-EEA SEPA transfers.`
    );
  }

  const lines = [
    'BCD',                // Line 1: Service Tag
    '002',                // Line 2: Version (002: BIC optional in EEA)
    '1',                  // Line 3: Character set (1 = UTF-8)
    'SCT',                // Line 4: Identification (SEPA Credit Transfer)
    validBic,             // Line 5: BIC of Beneficiary Bank
    validRecipient,       // Line 6: Name of Beneficiary
    validIban,            // Line 7: Account number (IBAN)
    validAmount,          // Line 8: Amount in EUR
    validPurposeCode,     // Line 9: Purpose code (AT-44)
    validStructuredRef,   // Line 10: Remittance Info (Structured)
    validReference,       // Line 11: Remittance Info (Unstructured)
    validInfo,            // Line 12: Beneficiary to Originator Information
  ];

  // EPC069-12: No separator (LF) after the last populated element
  while (lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop();
  }

  const payload = lines.join('\n');
  const byteLength = Buffer.byteLength(payload, 'utf8');

  if (byteLength > MAX_PAYLOAD_BYTES) {
    throw new ValidationError(
      `EPC payload exceeds the 331-byte limit (${byteLength} bytes). Shorten the recipient name or reference.`
    );
  }

  return {
    payload,
    byteLength,
    warnings,
    data: {
      bic: validBic,
      recipient: validRecipient,
      iban: validIban,
      amount: validAmount,
      purposeCode: validPurposeCode,
      structuredReference: validStructuredRef,
      reference: validReference,
      info: validInfo,
    },
  };
}
