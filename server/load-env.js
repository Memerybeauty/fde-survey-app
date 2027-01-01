// Service startup and non-destructive database tools share the same project file.
// Explicit environment variables take precedence over values in .env.
import { existsSync } from 'node:fs';

const file = new URL('../.env', import.meta.url);
if (existsSync(file)) process.loadEnvFile(file);
