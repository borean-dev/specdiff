import { createInterface } from 'node:readline';
import { diff, rules } from './engine/index.ts';
import { isObject, object } from './engine/parser.ts';
import type { Rule } from './engine/rules.ts';

const spec = { description: 'OpenAPI 3.0/3.1 YAML or JSON string, or JSON object', type: ['string', 'object'] };
const tools = [
  { name: 'diff_openapi_specs', description: 'Compare two contracts and recommend a version bump with consumer migrations.', inputSchema: { type: 'object', required: ['old', 'new'], properties: { old: spec, new: spec, policy: { type: 'object' } }, additionalProperties: false } },
  { name: 'explain_specdiff_rule', description: 'Explain a SpecDiff rule and how consumers can migrate.', inputSchema: { type: 'object', required: ['ruleId'], properties: { ruleId: { type: 'string', enum: Object.keys(rules) } }, additionalProperties: false } },
];
const protocols = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
function dispatch(input: unknown) {
  const id = isObject(input) && (typeof input.id === 'string' || typeof input.id === 'number') ? input.id : null;
  const base = { jsonrpc: '2.0', id };
  const error = (code: number, message: string) => ({ ...base, error: { code, message } });
  if (!isObject(input) || input.jsonrpc !== '2.0' || typeof input.method !== 'string') return error(-32600, 'Invalid Request');
  if (!('id' in input)) return;
  if (input.params !== undefined && !isObject(input.params)) return error(-32602, 'Invalid params');
  const params = object(input.params);
  switch (input.method) {
    case 'initialize': {
      const version = String(params.protocolVersion);
      return { ...base, result: { protocolVersion: protocols.includes(version) ? version : protocols[0], capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'specdiff', version: '1.0.0' } } };
    }
    case 'ping': return { ...base, result: {} };
    case 'tools/list': return { ...base, result: { tools } };
    case 'tools/call': {
      const args = params.arguments;
      if (!isObject(args)) return error(-32602, 'Expected tool arguments');
      let result: unknown;
      try {
        if (params.name === 'diff_openapi_specs') {
          if (!('old' in args) || !('new' in args)) return error(-32602, 'Provide old and new');
          result = diff(args.old, args.new, args.policy);
        } else if (params.name === 'explain_specdiff_rule') {
          const ruleId = args.ruleId;
          if (typeof ruleId !== 'string' || !Object.hasOwn(rules, ruleId)) return error(-32602, 'Unknown rule');
          const [severity, description, migration] = rules[ruleId as Rule];
          result = { ruleId, severity, description, migration };
        } else return error(-32602, 'Unknown tool');
      } catch (e) {
        return { ...base, result: { isError: true, content: [{ type: 'text', text: e instanceof Error ? e.message : 'Invalid inputs' }] } };
      }
      return { ...base, result: { content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: result } };
    }
    default: return error(-32601, 'Method not found');
  }
}
export async function serveMcp() {
  for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
    let input: unknown;
    try { input = JSON.parse(line); } catch {
      process.stdout.write('{"jsonrpc":"2.0","id":null,"error":{"code":-32700,"message":"Parse error"}}\n');
      continue;
    }
    const reply = dispatch(input);
    if (reply) process.stdout.write(JSON.stringify(reply) + '\n');
  }
}
if (import.meta.main) await serveMcp();
