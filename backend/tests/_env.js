// Imported FIRST by every test file so tests never write snapshots into the real backend/data/snapshots folder.
import os from 'node:os';
import path from 'node:path';

if (!process.env.CLOUDPULSE_SNAPSHOT_DIR) {
  process.env.CLOUDPULSE_SNAPSHOT_DIR = path.join(os.tmpdir(), `cloudpulse-test-snapshots-${process.pid}`);
}
