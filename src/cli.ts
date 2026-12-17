#!/usr/bin/env bun
import { readFileSync } from 'node:fs';
import { diff } from './engine/index.ts';
import { format } from './engine/export.ts';
import { serveMcp } from './mcp.ts';

const usage = 'specdiff diff <old> <new> [--format text|markdown|json|sarif|github] [--fail-on breaking|risky] [--policy policy.json]\nspecdiff mcp';
async function main([cmd, oldFile, newFile, ...flags]: string[]) {
  if (cmd === 'mcp') { await serveMcp(); return 0; }
  if (cmd === '--help' || cmd === '-h') { console.log(usage); return 0; }
  if (cmd !== 'diff' || !oldFile || !newFile) throw new Error(usage);
  let output = 'text', gate = 'breaking', policy: unknown;
  for (let i = 0; i < flags.length; i += 2) {
    const value = flags[i + 1];
    if (!value) throw new Error(usage);
    switch (flags[i]) {
      case '--format': output = value; break;
      case '--fail-on': gate = value; break;
      case '--policy': policy = JSON.parse(readFileSync(value, 'utf8')); break;
      default: throw new Error(usage);
    }
  }
  if (gate !== 'breaking' && gate !== 'risky') throw new Error(usage);
  const report = diff(readFileSync(oldFile, 'utf8'), readFileSync(newFile, 'utf8'), policy);
  console.log(format(report, output, newFile));
  return report.counts.BREAKING || (gate === 'risky' && report.counts.RISKY) ? 1 : 0;
}
try { process.exitCode = await main(process.argv.slice(2)); }
catch (err) {
  console.error('specdiff:', err instanceof Error ? err.message.replace(/[\x00-\x1f]/g, ' ') : 'Invalid input');
  process.exitCode = 2;
}
