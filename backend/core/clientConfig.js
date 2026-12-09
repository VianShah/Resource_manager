import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOCAL = path.resolve(__dirname, '../config/clients.json'); // git-ignored: holds real client names
const EXAMPLE = path.resolve(__dirname, '../config/clients.example.json');

/**
 * Which client each agent, number and AWS product belongs to. Client names are confidential and the repo is public,
 * so the real mapping lives in CLIENTS_JSON (Render) or backend/config/clients.json (laptop, git-ignored).
 * Falls back to the example (placeholders) so the page still renders.
 */
export function loadClientConfig(env = process.env) {
  if (env.CLIENTS_JSON) {
    try {
      return { ...JSON.parse(env.CLIENTS_JSON), source: 'CLIENTS_JSON' };
    } catch {
      throw new Error('CLIENTS_JSON is not valid JSON.');
    }
  }
  for (const [file, source] of [[LOCAL, 'clients.json'], [EXAMPLE, 'example (placeholders)']]) {
    if (fs.existsSync(file)) return { ...JSON.parse(fs.readFileSync(file, 'utf8')), source };
  }
  return { clients: [], source: 'none' };
}
