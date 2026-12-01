import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { runCli } from '../src/cli.js';
import { getPngDimensions, getQrMetadata } from '../src/qr.js';

function createStreams() {
  const stdin = new PassThrough();
  const stdoutChunks = [];
  const stderrChunks = [];

  const stdout = new PassThrough();
  stdout.on('data', (chunk) => stdoutChunks.push(chunk));

  const stderr = new PassThrough();
  stderr.on('data', (chunk) => stderrChunks.push(chunk));

  return {
    stdin,
    stdout,
    stderr,
    getStdoutBuffer: () => Buffer.concat(stdoutChunks),
    getStdout: () => Buffer.concat(stdoutChunks).toString('utf8'),
    getStderr: () => Buffer.concat(stderrChunks).toString('utf8'),
  };
}

describe('CLI execution', () => {
  it('prints help and version', async () => {
    const helpStreams = createStreams();
    const helpCode = await runCli(['--help'], { ...helpStreams, isTTY: false });
    assert.equal(helpCode, 0);
    assert.match(helpStreams.getStdout(), /EPC QR Code Generator/);

    const verStreams = createStreams();
    const verCode = await runCli(['--version'], { ...verStreams, isTTY: false });
    assert.equal(verCode, 0);
    assert.match(verStreams.getStdout().trim(), /^\d+\.\d+\.\d+$/);
  });

  it('fails cleanly when required flags are missing in non-interactive mode', async () => {
    const streams = createStreams();
    const code = await runCli(['--recipient', 'Alice'], { ...streams, isTTY: false });
    assert.equal(code, 1);
    assert.match(streams.getStderr(), /Missing required option\(s\): --iban/);
  });

  it('renders default PNG pixel image, terminal QR, and payload with --recipient, --iban, --amount, --purpose', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'epc-qr-default-'));
    try {
      const streams = createStreams();
      const code = await runCli(
        [
          '--recipient',
          'Alice Example',
          '--iban',
          'DE89 3704 0044 0532 0130 00',
          '--amount',
          '19.99',
          '--purpose',
          'Coffee',
          '--payload',
        ],
        { ...streams, isTTY: false, cwd: tmpDir }
      );

      assert.equal(code, 0);
      const out = streams.getStdout();
      assert.match(out, /Saved PNG QR code to epc-qr\.png \(400x400 px\)/);
      assert.match(out, /Alice Example/);
      assert.match(out, /DE89 3704 0044 0532 0130 00/);
      assert.match(out, /EUR19\.99/);
      assert.match(out, /Coffee/);
      assert.match(out, /BCD\n002\n1\nSCT\n\nAlice Example\nDE89370400440532013000\nEUR19\.99\n\n\nCoffee/);

      const pngBytes = await fs.readFile(path.join(tmpDir, 'epc-qr.png'));
      assert.deepEqual(getPngDimensions(pngBytes), { width: 400, height: 400 });
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('rejects conflicting CLI options', async () => {
    const streams1 = createStreams();
    const code1 = await runCli(
      ['-r', 'Alice', '-i', 'DE89370400440532013000', '--reference', 'A', '--purpose', 'B'],
      { ...streams1, isTTY: false }
    );
    assert.equal(code1, 1);
    assert.match(streams1.getStderr(), /Cannot specify both --reference and --purpose/);

    const streams2 = createStreams();
    const code2 = await runCli(
      ['-r', 'Alice', '-i', 'DE89370400440532013000', '--width', '300', '--scale', '8'],
      { ...streams2, isTTY: false }
    );
    assert.equal(code2, 1);
    assert.match(streams2.getStderr(), /Cannot specify both --width and --scale/);

    const streams3 = createStreams();
    const code3 = await runCli(
      ['-r', 'Alice', '-i', 'DE89370400440532013000', '-o', 'out.png', '--terminal-only'],
      { ...streams3, isTTY: false }
    );
    assert.equal(code3, 1);
    assert.match(streams3.getStderr(), /Cannot specify both --output and --terminal-only/);
  });

  it('writes PNG (with --scale and --margin) and SVG files when --output is provided', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'epc-qr-test-'));
    try {
      const pngPath = path.join(tmpDir, 'payment.png');
      const pngStreams = createStreams();
      const pngCode = await runCli(
        [
          '-r',
          'Bob',
          '-i',
          'AT611904300234573201',
          '-a',
          '15.00',
          '-p',
          'Lunch',
          '--scale',
          '10',
          '--margin',
          '2',
          '-o',
          pngPath,
          '--no-terminal',
        ],
        { ...pngStreams, isTTY: false, cwd: tmpDir }
      );
      assert.equal(pngCode, 0);
      const pngBytes = await fs.readFile(pngPath);
      const expectedPayload = 'BCD\n002\n1\nSCT\n\nBob\nAT611904300234573201\nEUR15.00\n\n\nLunch';
      const meta = getQrMetadata(expectedPayload);
      const expectedSize = (meta.size + 2 * 2) * 10;
      assert.deepEqual(getPngDimensions(pngBytes), { width: expectedSize, height: expectedSize });

      const svgPath = path.join(tmpDir, 'payment.svg');
      const svgStreams = createStreams();
      const svgCode = await runCli(
        ['-r', 'Bob', '-i', 'AT611904300234573201', '-o', svgPath, '--no-terminal'],
        { ...svgStreams, isTTY: false, cwd: tmpDir }
      );
      assert.equal(svgCode, 0);
      const svgText = await fs.readFile(svgPath, 'utf8');
      assert.match(svgText, /<svg[\s>]/);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('streams raw PNG bytes to stdout when --output - is used', async () => {
    const streams = createStreams();
    const code = await runCli(
      ['-r', 'Alice', '-i', 'DE89370400440532013000', '-a', '12.50', '-o', '-'],
      { ...streams, isTTY: false }
    );
    assert.equal(code, 0);
    const pngBuffer = streams.getStdoutBuffer();
    assert.deepEqual(getPngDimensions(pngBuffer), { width: 400, height: 400 });
  });

  it('skips creating a file when --terminal-only is passed', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'epc-qr-term-'));
    try {
      const streams = createStreams();
      const code = await runCli(
        ['-r', 'Alice', '-i', 'DE89370400440532013000', '--terminal-only'],
        { ...streams, isTTY: false, cwd: tmpDir }
      );
      assert.equal(code, 0);
      const entries = await fs.readdir(tmpDir);
      assert.equal(entries.length, 0);
      assert.doesNotMatch(streams.getStdout(), /Saved PNG QR code/);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('prompts interactively, retries invalid IBAN, and saves default epc-qr.png', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'epc-qr-tty-'));
    try {
      const streams = createStreams();
      const cliPromise = runCli(['--interactive', '--payload'], {
        ...streams,
        isTTY: true,
        cwd: tmpDir,
      });

      streams.stdin.write('Max Mustermann\n');
      streams.stdin.write('DE00000000000000000000\n');
      streams.stdin.write('DE89370400440532013000\n');
      streams.stdin.write('25,50\n');
      streams.stdin.write('Rent May\n');
      streams.stdin.write('\n');
      streams.stdin.end();

      const code = await cliPromise;
      assert.equal(code, 0);
      assert.match(streams.getStderr(), /MOD-97/);
      assert.match(streams.getStdout(), /Saved PNG QR code to epc-qr\.png/);
      assert.match(streams.getStdout(), /EUR25\.50/);
      assert.match(streams.getStdout(), /Rent May/);

      const pngBytes = await fs.readFile(path.join(tmpDir, 'epc-qr.png'));
      assert.deepEqual(getPngDimensions(pngBytes), { width: 400, height: 400 });
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
