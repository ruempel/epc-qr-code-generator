import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  getPngDimensions,
  getQrMetadata,
  renderPngBuffer,
  writeQrToFile,
} from '../src/qr.js';

const SAMPLE_PAYLOAD = 'BCD\n002\n1\nSCT\n\nMax Mustermann\nDE89370400440532013000\nEUR10.00\n\n\nTest';

describe('QR pixel image rendering', () => {
  it('renders a valid PNG buffer with default 400x400 dimensions', async () => {
    const buffer = await renderPngBuffer(SAMPLE_PAYLOAD);
    assert.deepEqual(
      buffer.subarray(0, 8),
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    );
    assert.deepEqual(getPngDimensions(buffer), { width: 400, height: 400 });
  });

  it('supports exact integer pixel scaling via scale and margin', async () => {
    const meta = getQrMetadata(SAMPLE_PAYLOAD);
    const scale = 8;
    const margin = 2;
    const expectedWidth = (meta.size + margin * 2) * scale;

    const buffer = await renderPngBuffer(SAMPLE_PAYLOAD, { scale, margin });
    assert.deepEqual(getPngDimensions(buffer), {
      width: expectedWidth,
      height: expectedWidth,
    });
  });

  it('appends .png when no extension is given and writes default file into directory targets', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'epc-qr-unit-'));
    try {
      const noExtResult = await writeQrToFile(SAMPLE_PAYLOAD, 'invoice', { cwd: tmpDir });
      assert.equal(noExtResult.format, 'png');
      assert.equal(noExtResult.path, 'invoice.png');
      assert.equal(noExtResult.width, 400);
      assert.equal(noExtResult.height, 400);
      const noExtStat = await fs.stat(path.join(tmpDir, 'invoice.png'));
      assert.ok(noExtStat.size > 0);

      const subDir = path.join(tmpDir, 'nested');
      await fs.mkdir(subDir);
      const dirResult = await writeQrToFile(SAMPLE_PAYLOAD, 'nested', { cwd: tmpDir });
      assert.equal(dirResult.format, 'png');
      assert.equal(dirResult.path, path.join('nested', 'epc-qr.png'));
      const dirStat = await fs.stat(path.join(subDir, 'epc-qr.png'));
      assert.ok(dirStat.size > 0);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('rejects unsupported file extensions', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'epc-qr-unit-'));
    try {
      await assert.rejects(
        () => writeQrToFile(SAMPLE_PAYLOAD, 'qr.jpg', { cwd: tmpDir }),
        /Unsupported output format/
      );
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
