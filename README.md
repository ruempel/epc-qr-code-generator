# EPC QR Code Generator

A Node.js command-line application for generating **EPC QR Codes** (also known as **SEPA QR Codes** or **GiroCodes**) according to the European Payments Council **EPC069-12 (v002)** standard.

## Features

- Accepts **recipient**, **reference (purpose)**, **IBAN**, and **amount** via CLI flags or interactive prompts.
- Validates IBANs with country-specific lengths and ISO 7064 **MOD-97** checksum verification.
- Validates EUR amounts (`0.01` to `999999999.99`, supporting `.` or `,` decimal input), field lengths, and the 331-byte UTF-8 EPC069-12 limit.
- Prints scannable QR codes directly in the terminal and renders a PNG pixel image (`epc-qr.png`) by default (with optional `.svg` or `.txt` export and PNG stdout streaming).
- Uses EPC069-12 version `002` (UTF-8, SEPA Credit Transfer `SCT`, error correction level `M`, optional BIC inside the EEA).

## Installation

```bash
npm install
```

Optionally link the `epc-qr` command globally:

```bash
npm link
```

## Usage

### Interactive Mode

Run without arguments to be prompted for recipient, IBAN, amount, reference/purpose, and output file (defaults to `epc-qr.png`):

```bash
node bin/cli.js
# or if linked:
epc-qr
```

### Command-Line Flags

Generate `epc-qr.png` (400×400 px PNG pixel image by default) plus a terminal preview:

```bash
node bin/cli.js \
  --recipient "Max Mustermann" \
  --iban "DE89 3704 0044 0532 0130 00" \
  --amount 25.50 \
  --reference "Invoice 2026-001"
```

Customize the PNG pixel output path, pixel scale, or stream raw PNG bytes to stdout:

```bash
node bin/cli.js \
  -r "Max Mustermann" \
  -i "DE89 3704 0044 0532 0130 00" \
  -a 25.50 \
  -p "Invoice 2026-001" \
  --scale 10 \
  --no-terminal \
  -o payment.png

# Stream PNG directly to stdout
node bin/cli.js -r "Max Mustermann" -i "DE89 3704 0044 0532 0130 00" -o - > payment.png
```

### Options

| Flag | Description |
| --- | --- |
| `-r, --recipient <name>` | Beneficiary / recipient name (required, max 70 chars) |
| `-i, --iban <iban>` | Beneficiary IBAN (required, validated with MOD-97) |
| `-a, --amount <eur>` | Amount in EUR, `0.01` to `999999999.99` (optional) |
| `-p, --reference <text>` | Payment reference / purpose (optional, max 140 chars) |
| `--purpose <text>` | Alias for `--reference` |
| `-o, --output <file>` | Save QR code to `.png`, `.svg`, `.txt`, or `-` for PNG stdout (default: `epc-qr.png`) |
| `--width <px>` | Width in pixels for PNG/SVG output (default: `400`) |
| `--scale <px>` | Pixels per QR module for crisp PNG rendering (`1`–`64`, overrides `--width`) |
| `--margin <modules>` | Quiet zone margin in modules (default: `4`) |
| `--ecl <level>` | Error correction level: `L`, `M`, `Q`, `H` (default: `M`) |
| `--payload` | Also print the raw EPC069-12 payload string |
| `--no-terminal` | Suppress terminal QR output |
| `--terminal-only` | Only print QR code to terminal without saving an image file |
| `-b, --bic <bic>` | Beneficiary bank BIC (8 or 11 chars; optional inside EEA) |
| `--purpose-code <code>` | 4-character ISO 20022 AT-44 purpose code |
| `--structured-ref <ref>` | Structured creditor reference (ISO 11649, max 35 chars) |
| `--info <text>` | Beneficiary to originator note (max 70 chars) |
| `-I, --interactive` | Prompt interactively for inputs |
| `-h, --help` | Show help |
| `-v, --version` | Show version |

## Running Tests

```bash
npm test
```
