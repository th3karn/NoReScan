#!/usr/bin/env node
import { CodeRecallCore } from '@coderecall/core';

async function main() {
  const core = new CodeRecallCore(process.cwd());
  const config = await core.loadConfig();
  if (!config) {
    console.error('coderecall is not initialized in this workspace. Run "coderecall init".');
    process.exit(1);
  }
  const status = core.getStatus();
  console.log(JSON.stringify(status, null, 2));
  core.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

