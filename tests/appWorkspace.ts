// Import before the server modules, which read UPLOAD_DIR during initialization.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const workspace = mkdtempSync(join(tmpdir(), 'bookdrop-app-'));
export const uploads = join(workspace, 'uploads');
process.env.UPLOAD_DIR = uploads;
