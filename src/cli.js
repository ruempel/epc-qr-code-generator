import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import {
  ValidationError,
  buildEpcPayload,
  formatIbanForDisplay,
  validateAmount,
  validateIban,
  validateTextField,
} from './epc.js';
import {
  DEFAULT_MARGIN,
  DEFAULT_OUTPUT_FILE,
  DEFAULT_WIDTH,
  getQrMetadata,
  renderPngBuffer,
  renderTerminalQr,
  writeQrToFile,
} from './qr.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pkgPath = path.resolve(__dirname, '../package.json');

function getVersion() {
  try {
    const raw = fs.readFileSync(pkgPath, 'utf8');
    return JSON.parse(raw).version ?? '1.0.0';
  } catch {
    return '1.0.0';
  }
}

export function getHelpText() {
  return `EPC QR Code Generator (SEPA Credit Transfer / GiroCode, EPC069-12)

Usage:
  epc-qr [options]
  epc-qr --recipient "Max Mustermann" --iban DE89370400440532013000 --amount 25.50 --reference "Invoice 123"

If required options are omitted in an interactive terminal, you will be prompted for them.

Primary Options:
  -r, --recipient <name>       Beneficiary / recipient name (required, max 70 chars)
  -i, --iban <iban>            Beneficiary IBAN (required, validated with MOD-97)
  -a, --amount <eur>           Amount in EUR, 0.01 to 999999999.99 (optional)
  -p, --reference <text>       Payment reference / purpose (optional, max 140 chars)
      --purpose <text>         Alias for --reference

Output Options:
  -o, --output <file>          Save QR code to file (.png, .svg, .txt, or "-" for PNG stdout; default: epc-qr.png)
      --width <px>             Image width in pixels for PNG/SVG (default: 400)
      --scale <px>             Pixels per QR module for crisp PNG rendering (1-64, overrides --width)
      --margin <modules>       Quiet zone margin in modules (default: 4)
      --ecl <level>            QR error correction level: L, M, Q, H (default: M)
      --payload                Print the raw EPC069-12 text payload
      --no-terminal            Do not print QR code to terminal
      --terminal-only          Only print QR code to terminal without saving an image file

Additional EPC069-12 Options:
  -b, --bic <bic>              Beneficiary bank BIC (8 or 11 chars; optional in EEA)
      --purpose-code <code>    4-char ISO 20022 AT-44 purpose code (optional)
      --structured-ref <ref>   Structured creditor reference, e.g. RF... (max 35 chars)
      --info <text>            Beneficiary to originator note (max 70 chars)

General Options:
  -I, --interactive            Prompt interactively for inputs
  -h, --help                   Show this help message
  -v, --version                Show version number

Examples:
  epc-qr
  epc-qr -r "Jane Doe" -i DE89370400440532013000 -a 42.00 -p "Dinner split"
  epc-qr -r "Acme GmbH" -i AT611904300234573201 -a 199.90 -p "INV-2026-01" -o invoice.png
`;
}

async function promptValidated(ask, question, validator, stderr) {
  while (true) {
    const answer = await ask(question);
    try {
      return validator(answer);
    } catch (err) {
      if (err instanceof ValidationError) {
        stderr.write(`  Error: ${err.message}\n`);
      } else {
        throw err;
      }
    }
  }
}

async function promptForMissingInputs(values, { stdin, stdout, stderr }) {
  const rl = readline.createInterface({
    input: stdin,
    output: stdin.isTTY ? stdout : undefined,
    terminal: Boolean(stdin.isTTY),
  });
  const iterator = rl[Symbol.asyncIterator]();

  async function ask(question) {
    stdout.write(question);
    const { value, done } = await iterator.next();
    if (done) {
      throw new ValidationError('Input aborted.');
    }
    return value;
  }

  try {
    const result = { ...values };

    if (!result.recipient) {
      result.recipient = await promptValidated(
        ask,
        'Recipient name: ',
        (val) => validateTextField(val, 'Recipient', 70, { required: true }),
        stderr
      );
    }

    if (!result.iban) {
      result.iban = await promptValidated(
        ask,
        'IBAN: ',
        (val) => validateIban(val),
        stderr
      );
    }

    if (result.amount === undefined) {
      result.amount = await promptValidated(
        ask,
        'Amount in EUR (optional, press Enter to skip): ',
        (val) => {
          const formatted = validateAmount(val);
          return formatted ? formatted.slice(3) : '';
        },
        stderr
      );
    }

    if (result.reference === undefined && !result.structuredReference) {
      result.reference = await promptValidated(
        ask,
        'Reference / Purpose (optional, press Enter to skip): ',
        (val) => validateTextField(val, 'Reference', 140),
        stderr
      );
    }

    if (result.output === undefined && !result.terminalOnly) {
      let outAnswer = '';
      try {
        outAnswer = (
          await ask(`Output image file (.png, .svg, .txt; Enter for ${DEFAULT_OUTPUT_FILE}): `)
        ).trim();
      } catch {
        outAnswer = '';
      }
      result.output = outAnswer || DEFAULT_OUTPUT_FILE;
    }

    return result;
  } finally {
    rl.close();
  }
}

export function parseCliArgs(argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      recipient: { type: 'string', short: 'r' },
      name: { type: 'string' },
      iban: { type: 'string', short: 'i' },
      amount: { type: 'string', short: 'a' },
      reference: { type: 'string', short: 'p' },
      purpose: { type: 'string' },
      bic: { type: 'string', short: 'b' },
      'purpose-code': { type: 'string' },
      'structured-ref': { type: 'string' },
      info: { type: 'string' },
      output: { type: 'string', short: 'o' },
      payload: { type: 'boolean', default: false },
      ecl: { type: 'string', default: 'M' },
      width: { type: 'string' },
      scale: { type: 'string' },
      margin: { type: 'string', default: String(DEFAULT_MARGIN) },
      'no-terminal': { type: 'boolean', default: false },
      'terminal-only': { type: 'boolean', default: false },
      interactive: { type: 'boolean', short: 'I', default: false },
      help: { type: 'boolean', short: 'h', default: false },
      version: { type: 'boolean', short: 'v', default: false },
    },
    strict: true,
    allowPositionals: false,
  });

  if (values.recipient && values.name && values.recipient !== values.name) {
    throw new ValidationError('Cannot specify both --recipient and --name with different values.');
  }
  if (values.reference && values.purpose && values.reference !== values.purpose) {
    throw new ValidationError('Cannot specify both --reference and --purpose with different values.');
  }
  if (values.output && values['terminal-only']) {
    throw new ValidationError('Cannot specify both --output and --terminal-only.');
  }
  if (values['terminal-only'] && values['no-terminal']) {
    throw new ValidationError('Cannot specify both --terminal-only and --no-terminal.');
  }
  if (values.width !== undefined && values.scale !== undefined) {
    throw new ValidationError('Cannot specify both --width and --scale.');
  }

  const ecl = values.ecl.toUpperCase();
  if (!['L', 'M', 'Q', 'H'].includes(ecl)) {
    throw new ValidationError(`Invalid error correction level "${values.ecl}". Expected L, M, Q, or H.`);
  }

  let width;
  let scale;
  if (values.scale !== undefined) {
    if (!/^\d+$/.test(values.scale)) {
      throw new ValidationError(`Invalid --scale "${values.scale}". Expected an integer between 1 and 64.`);
    }
    scale = Number.parseInt(values.scale, 10);
    if (scale < 1 || scale > 64) {
      throw new ValidationError(`Invalid --scale "${values.scale}". Expected an integer between 1 and 64.`);
    }
  } else {
    const rawWidth = values.width ?? String(DEFAULT_WIDTH);
    if (!/^\d+$/.test(rawWidth)) {
      throw new ValidationError(`Invalid --width "${rawWidth}". Expected an integer between 64 and 4096.`);
    }
    width = Number.parseInt(rawWidth, 10);
    if (width < 64 || width > 4096) {
      throw new ValidationError(`Invalid --width "${rawWidth}". Expected an integer between 64 and 4096.`);
    }
  }

  if (!/^\d+$/.test(values.margin)) {
    throw new ValidationError(`Invalid --margin "${values.margin}". Expected an integer between 0 and 20.`);
  }
  const margin = Number.parseInt(values.margin, 10);
  if (margin < 0 || margin > 20) {
    throw new ValidationError(`Invalid --margin "${values.margin}". Expected an integer between 0 and 20.`);
  }

  return {
    recipient: values.recipient ?? values.name,
    iban: values.iban,
    amount: values.amount,
    reference: values.reference ?? values.purpose,
    bic: values.bic,
    purposeCode: values['purpose-code'],
    structuredReference: values['structured-ref'],
    info: values.info,
    output: values.output,
    showPayload: values.payload,
    ecl,
    width,
    scale,
    margin,
    noTerminal: values['no-terminal'],
    terminalOnly: values['terminal-only'],
    interactive: values.interactive,
    help: values.help,
    version: values.version,
  };
}

export async function runCli(
  argv,
  {
    stdin = process.stdin,
    stdout = process.stdout,
    stderr = process.stderr,
    isTTY = Boolean(process.stdin.isTTY),
    cwd = process.cwd(),
  } = {}
) {
  let options;
  try {
    options = parseCliArgs(argv);
  } catch (err) {
    stderr.write(`Error: ${err.message}\n`);
    stderr.write('Run with --help for usage information.\n');
    return 1;
  }

  if (options.help) {
    stdout.write(getHelpText());
    return 0;
  }

  if (options.version) {
    stdout.write(`${getVersion()}\n`);
    return 0;
  }

  const missingRequired = !options.recipient || !options.iban;
  if (options.interactive || (missingRequired && isTTY)) {
    try {
      options = await promptForMissingInputs(options, { stdin, stdout, stderr });
    } catch (err) {
      stderr.write(`Error: ${err.message}\n`);
      return 1;
    }
  } else if (missingRequired) {
    const missing = [];
    if (!options.recipient) missing.push('--recipient');
    if (!options.iban) missing.push('--iban');
    stderr.write(`Error: Missing required option(s): ${missing.join(', ')}\n`);
    stderr.write('Run with --help for usage information or invoke in an interactive terminal.\n');
    return 1;
  }

  let epcResult;
  try {
    epcResult = buildEpcPayload({
      recipient: options.recipient,
      iban: options.iban,
      amount: options.amount,
      reference: options.reference,
      structuredReference: options.structuredReference,
      bic: options.bic,
      purposeCode: options.purposeCode,
      info: options.info,
    });
  } catch (err) {
    stderr.write(`Error: ${err.message}\n`);
    return 1;
  }

  for (const warning of epcResult.warnings) {
    stderr.write(`Warning: ${warning}\n`);
  }

  const { payload, byteLength, data } = epcResult;
  const meta = getQrMetadata(payload, { errorCorrectionLevel: options.ecl });

  if (options.output === '-') {
    try {
      const pngBuffer = await renderPngBuffer(payload, {
        errorCorrectionLevel: options.ecl,
        width: options.width,
        scale: options.scale,
        margin: options.margin,
      });
      stdout.write(pngBuffer);
      return 0;
    } catch (err) {
      stderr.write(`Error rendering PNG QR code: ${err.message}\n`);
      return 1;
    }
  }

  if (!options.terminalOnly) {
    const targetOutput = options.output ?? DEFAULT_OUTPUT_FILE;
    try {
      const written = await writeQrToFile(payload, targetOutput, {
        errorCorrectionLevel: options.ecl,
        width: options.width,
        scale: options.scale,
        margin: options.margin,
        cwd,
      });
      if (written.format === 'png') {
        stdout.write(`Saved PNG QR code to ${written.path} (${written.width}x${written.height} px)\n`);
      } else {
        stdout.write(`Saved ${written.format.toUpperCase()} QR code to ${written.path}\n`);
      }
    } catch (err) {
      stderr.write(`Error saving QR code: ${err.message}\n`);
      return 1;
    }
  }

  if (!options.noTerminal) {
    const qrAscii = await renderTerminalQr(payload, { errorCorrectionLevel: options.ecl });
    stdout.write(`\n${qrAscii}`);
  }

  stdout.write('\nSEPA Transfer Summary:\n');
  stdout.write(`  Recipient : ${data.recipient}\n`);
  stdout.write(`  IBAN      : ${formatIbanForDisplay(data.iban)}\n`);
  if (data.bic) {
    stdout.write(`  BIC       : ${data.bic}\n`);
  }
  stdout.write(`  Amount    : ${data.amount || '(unspecified)'}\n`);
  if (data.reference) {
    stdout.write(`  Reference : ${data.reference}\n`);
  } else if (data.structuredReference) {
    stdout.write(`  Ref (ISO) : ${data.structuredReference}\n`);
  }
  if (data.purposeCode) {
    stdout.write(`  Purpose   : ${data.purposeCode}\n`);
  }
  stdout.write(`  EPC069-12 : v002, ${byteLength}/331 bytes, QR v${meta.version} (ECL ${meta.errorCorrectionLevel})\n`);

  if (options.showPayload) {
    stdout.write('\nRaw EPC069-12 Payload:\n');
    stdout.write(`${payload}\n`);
  }

  return 0;
}
