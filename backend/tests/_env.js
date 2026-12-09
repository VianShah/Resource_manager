// Imported FIRST by every test file so tests never write snapshots into the real backend/data/snapshots folder.
import os from 'node:os';
import path from 'node:path';

process.env.SARVAM_REQUEST_GAP_MS = '0'; // tests use a fake Sarvam, so no pacing delay

if (!process.env.CLOUDPULSE_SNAPSHOT_DIR) {
  process.env.CLOUDPULSE_SNAPSHOT_DIR = path.join(os.tmpdir(), `cloudpulse-test-snapshots-${process.pid}`);
}
