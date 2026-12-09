// Vercel entry: the whole CloudPulse app (API, dashboard, MCP endpoint) runs as one function.
// Every path is rewritten here (vercel.json), so the browser login covers the dashboard too.
import { createApp, assertSafeToExpose } from '../backend/server.js';

assertSafeToExpose(); // refuses to run on Vercel without CLOUDPULSE_PASSWORD
const app = await createApp({ initialDemoMode: process.env.DEMO_MODE === 'true' });

export default app;
