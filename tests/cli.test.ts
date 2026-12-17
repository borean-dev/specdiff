import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const cli = join(import.meta.dir, '../src/cli.ts');
test('CLI exit 0 / 1 / 2, gate, policy and all exports', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'specdiff-'));
  try {
    writeFileSync(join(cwd, 'old'), 'openapi: 3.1.0\npaths: {/x: {get: {}}}');
    writeFileSync(join(cwd, 'new'), 'openapi: 3.1.0\npaths: {/x: {get: {deprecated: true}}}');
    writeFileSync(join(cwd, 'empty'), '{"openapi":"3.0.3","paths":{}}');
    writeFileSync(join(cwd, 'policy.json'), '{"SD015":"BREAKING"}');
    const run = (...args: string[]) => {
      const result = Bun.spawnSync([process.execPath, cli, 'diff', 'old', ...args], { cwd });
      return [result.exitCode, result.stdout.toString().trim()];
    };
    expect(run('new')).toEqual([0, expect.stringContaining('PATCH')]);
    expect(run('new', '--fail-on', 'risky', '--format', 'github')).toEqual([1, expect.stringContaining('::warning file=new')]);
    expect(run('new', '--policy', 'policy.json', '--format', 'json')).toEqual([1, expect.stringContaining('"bump": "major"')]);
    expect(run('empty', '--format', 'markdown')).toEqual([1, expect.stringContaining('Consumer migration notes')]);
    expect(run('empty', '--format', 'sarif')).toEqual([1, expect.stringContaining('"level": "error"')]);
    expect(run('missing')[0]).toBe(2);
    expect(run('new', '--fail-on', 'invalid')[0]).toBe(2);
  } finally { rmSync(cwd, { recursive: true }); }
});
for (const runtime of [process.execPath, ...(Bun.which('node') && Number(Bun.spawnSync(['node', '-p', 'process.versions.node.split(".")[0]']).stdout.toString()) >= 24 ? ['node'] : [])]) {
  test(`MCP stdio negotiation and tool calls (${runtime})`, async () => {
    const old = { openapi: '3.1.0', paths: { '/orders': { post: {} } } };
    const requests = [
      { id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } },
      { method: 'notifications/initialized' }, { id: 2, method: 'tools/list' },
      { id: 3, method: 'tools/call', params: { name: 'diff_openapi_specs', arguments: { old, new: 'openapi: 3.1.0\npaths: {}' } } },
      { id: 'rule', method: 'tools/call', params: { name: 'explain_specdiff_rule', arguments: { ruleId: 'SD001' } } },
      { id: 5, method: 'tools/call', params: { name: 'unknown', arguments: {} } },
      { id: 6, method: 'invalid' }, { id: 7, method: 'ping' },
    ];
    const input = 'not json\n' + requests.map(request => JSON.stringify({ jsonrpc: '2.0', ...request })).join('\n') + '\n';
    const child = Bun.spawn([runtime, cli, 'mcp'], { stdin: new Blob([input]), stdout: 'pipe', stderr: 'pipe' });
    const output = await new Response(child.stdout).text();
    expect(await child.exited).toBe(0);
    const replies = output.trim().split('\n').map(line => JSON.parse(line));
    expect(replies.map(r => r.id)).toEqual([null, 1, 2, 3, 'rule', 5, 6, 7]);
    expect(replies[0].error.code).toBe(-32700);
    expect(replies[1].result.protocolVersion).toBe('2025-03-26');
    expect(replies[2].result.tools.map((t: { name: string }) => t.name)).toEqual(['diff_openapi_specs', 'explain_specdiff_rule']);
    expect(JSON.parse(replies[3].result.content[0].text).bump).toBe('major');
    expect(replies[4].result.structuredContent).toMatchObject({ ruleId: 'SD001', severity: 'BREAKING' });
    expect(replies[5].error.code).toBe(-32602);
    expect(replies[6].error.code).toBe(-32601);
    expect(replies[7].result).toEqual({});
  });
}
