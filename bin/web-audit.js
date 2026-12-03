#!/usr/bin/env node
import { run } from '../src/cli.js';

try {
  process.exitCode = await run(process.argv.slice(2));
} catch (err) {
  console.error(`Unexpected error: ${err?.stack ?? err}`);
  process.exitCode = 2;
}
