import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ValidationError,
  buildEpcPayload,
  formatIbanForDisplay,
  normalizeIban,
  validateAmount,
  validateBic,
  validateIban,
  validatePurposeCode,
} from '../src/epc.js';

describe('IBAN normalization and validation', () => {
  it('normalizes whitespace and casing', () => {
    assert.equal(normalizeIban(' de89 3704 0044 0532 0130 00 '), 'DE89370400440532013000');
    assert.equal(formatIbanForDisplay('DE89370400440532013000'), 'DE89 3704 0044 0532 0130 00');
  });

  it('accepts valid SEPA IBANs across countries', () => {
    assert.equal(validateIban('DE89 3704 0044 0532 0130 00'), 'DE89370400440532013000');
    assert.equal(validateIban('AT61 1904 3002 3457 3201'), 'AT611904300234573201');
    assert.equal(validateIban('FR14 2004 1010 0505 0001 3M02 606'), 'FR1420041010050500013M02606');
    assert.equal(validateIban('NL91 ABNA 0417 1643 00'), 'NL91ABNA0417164300');
    assert.equal(validateIban('BE68 5390 0754 7034'), 'BE68539007547034');
  });

  it('rejects invalid IBAN checksum, length, or format', () => {
    assert.throws(() => validateIban(''), ValidationError);
    assert.throws(() => validateIban('DE89370400440532013001'), /MOD-97/);
    assert.throws(() => validateIban('DE893704004405320130'), /expected 22 characters/);
    assert.throws(() => validateIban('123456'), /Invalid IBAN format/);
  });
});

describe('Amount validation', () => {
  it('formats valid EUR amounts', () => {
    assert.equal(validateAmount('12.5'), 'EUR12.50');
    assert.equal(validateAmount('12,50'), 'EUR12.50');
    assert.equal(validateAmount('EUR 100'), 'EUR100.00');
    assert.equal(validateAmount('0.01'), 'EUR0.01');
    assert.equal(validateAmount('999999999.99'), 'EUR999999999.99');
    assert.equal(validateAmount(''), '');
    assert.equal(validateAmount(undefined), '');
  });

  it('rejects out-of-range or malformed amounts', () => {
    assert.throws(() => validateAmount('0'), ValidationError);
    assert.throws(() => validateAmount('-10.00'), ValidationError);
    assert.throws(() => validateAmount('1000000000.00'), ValidationError);
    assert.throws(() => validateAmount('12.345'), ValidationError);
    assert.throws(() => validateAmount('abc'), ValidationError);
  });
});

describe('BIC and purpose code validation', () => {
  it('validates 8 and 11 char BICs', () => {
    assert.equal(validateBic('deutdeff'), 'DEUTDEFF');
    assert.equal(validateBic('DEUTDEFF500'), 'DEUTDEFF500');
    assert.equal(validateBic(''), '');
    assert.throws(() => validateBic('BAD'), ValidationError);
  });

  it('validates AT-44 purpose codes', () => {
    assert.equal(validatePurposeCode('gdds'), 'GDDS');
    assert.equal(validatePurposeCode(''), '');
    assert.throws(() => validatePurposeCode('TOOLONG'), ValidationError);
  });
});

describe('buildEpcPayload (EPC069-12)', () => {
  it('builds a standard v002 payload with recipient, IBAN, amount, and reference', () => {
    const { payload, byteLength, warnings } = buildEpcPayload({
      recipient: 'Max Mustermann',
      iban: 'DE89 3704 0044 0532 0130 00',
      amount: '49.95',
      reference: 'Invoice 2026-001',
    });

    assert.deepEqual(warnings, []);
    assert.equal(
      payload,
      [
        'BCD',
        '002',
        '1',
        'SCT',
        '',
        'Max Mustermann',
        'DE89370400440532013000',
        'EUR49.95',
        '',
        '',
        'Invoice 2026-001',
      ].join('\n')
    );
    assert.equal(byteLength, Buffer.byteLength(payload, 'utf8'));
    assert.ok(!payload.endsWith('\n'));
  });

  it('omits trailing empty lines when amount and reference are omitted', () => {
    const { payload } = buildEpcPayload({
      recipient: 'Jane Doe',
      iban: 'AT611904300234573201',
    });

    assert.equal(
      payload,
      ['BCD', '002', '1', 'SCT', '', 'Jane Doe', 'AT611904300234573201'].join('\n')
    );
  });

  it('supports optional BIC, structured reference, purpose code, and info', () => {
    const { payload } = buildEpcPayload({
      recipient: 'François D’Alsace',
      iban: 'FR1420041010050500013M02606',
      bic: 'BNPAFRPP',
      amount: '12.3',
      purposeCode: 'GDDS',
      structuredReference: 'RF18539007547034',
      info: 'Thank you',
    });

    assert.equal(
      payload,
      [
        'BCD',
        '002',
        '1',
        'SCT',
        'BNPAFRPP',
        'François D’Alsace',
        'FR1420041010050500013M02606',
        'EUR12.30',
        'GDDS',
        'RF18539007547034',
        '',
        'Thank you',
      ].join('\n')
    );
  });

  it('warns when BIC is missing for non-EEA IBAN', () => {
    const { warnings } = buildEpcPayload({
      recipient: 'Swiss Co',
      iban: 'CH93 0076 2011 6238 5295 7',
      amount: '10',
    });
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /outside the EEA/i);
  });

  it('rejects both structured and unstructured references', () => {
    assert.throws(
      () =>
        buildEpcPayload({
          recipient: 'Max',
          iban: 'DE89370400440532013000',
          reference: 'Free text',
          structuredReference: 'RF18539007547034',
        }),
      /only one/i
    );
  });

  it('rejects newlines in text fields and enforces 331-byte UTF-8 limit', () => {
    assert.throws(
      () =>
        buildEpcPayload({
          recipient: 'Max\nEvil',
          iban: 'DE89370400440532013000',
        }),
      /line breaks/i
    );

    // 70 4-byte emoji chars = 280 bytes in recipient + 140 chars in reference > 331 bytes
    assert.throws(
      () =>
        buildEpcPayload({
          recipient: '€'.repeat(70),
          iban: 'DE89370400440532013000',
          amount: '10.00',
          reference: 'A'.repeat(120),
        }),
      /331-byte limit/
    );
  });
});
