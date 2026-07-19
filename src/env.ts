import dotenv from 'dotenv';
import { ENV_PATH } from './paths.js';

// Imported purely for this side effect, and it MUST be imported before
// anything that reads process.env (client.ts reads ANTHROPIC_API_KEY at
// module load). ES module imports evaluate in order, so `import './env.js'`
// placed first in the entry point does the job.
//
// This replaces `import 'dotenv/config'`, which resolves .env against
// process.cwd() and therefore finds nothing when the tool is launched from
// another directory.
dotenv.config({ path: ENV_PATH });
