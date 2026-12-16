import { test } from 'node:test';
import assert from 'node:assert/strict';
import pino from 'pino';
import { logOptions } from '../src/logger.js';

test('keeps transfer details and nested error messages out of logs', () => {
  const lines: string[] = [];
  const log = pino(
    { ...logOptions, level: 'info' },
    {
      write(line: string) {
        lines.push(line);
      },
    }
  );
  log.error(
    {
      key: 'AC24',
      filename: 'private.epub',
      filePath: '/private',
      url: 'https://private',
      err: new Error('AC24 private'),
      ref: 'reference',
    },
    'Transfer failed'
  );
  assert.match(lines.join(''), /reference/);
  assert.doesNotMatch(lines.join(''), /AC24|private/);
});
