import { expect, test } from 'bun:test';
import { diff, parseOpenAPI, resolver } from '../src/engine/index.ts';
import { format, markdown, sarif } from '../src/engine/export.ts';
import { parseYaml } from '../src/engine/yaml.ts';

const yaml = `---
openapi: 3.0.3
info:
  title: 'It''s #1' # test
  description: |-
    First: this
    # literal
  summary: >
    Hello
    world
paths:
  /cats/{id}:
    parameters:
    - name: id
      in: path
      required: true
      schema: {type: string}
    get:
      responses:
        '200':
          description: OK
          content:
            application/json:
              schema: {$ref: '#/components/schemas/Cat'}
components:
  schemas:
    Base: &base
      type: object
      required: [id, "name"]
    Cat:
      <<: *base
      properties:
        id: {type: integer, minimum: 1}
        name: {type: string, enum: ['a,b',
          'c#d']}
        parent:
          $ref: '#/components/schemas/Cat'
...`;

test('block and flow YAML, comments, quoted scalars, aliases, merge and indentless lists', () => {
  const doc = parseOpenAPI(yaml);
  expect(doc.info).toEqual({ title: "It's #1", description: 'First: this\n# literal', summary: 'Hello world\n' });
  expect(doc.paths).toMatchObject({ '/cats/{id}': { parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }] } });
  const cat = resolver(doc)({ $ref: '#/components/schemas/Cat' });
  expect(cat).toMatchObject({ required: ['id', 'name'], properties: { name: { enum: ['a,b', 'c#d'] } } });
  expect(parseYaml('x: &x [1, null, false]\ny: *x')).toEqual({ x: [1, null, false], y: [1, null, false] });
  expect(parseYaml('foo: "line one\n  line two"')).toEqual({ foo: 'line one line two' });
  expect(diff(yaml, JSON.stringify(doc)).bump).toBe('none');
});
test('JSON pointers preserve recursive identity and compare concrete changes once', () => {
  const result = diff(yaml, yaml.replace('type: integer', 'type: string'));
  expect(result.changes.map(c => [c.rule, c.operation, c.location])).toEqual([['SD009', 'GET /cats/{id}', 'response 200 application/json.id']]);
  const resolve = resolver({ 'a/b': { '~ x': { type: 'number' } }, loop: { $ref: '#/loop' } });
  expect(resolve({ $ref: '#/a~1b/~0%20x' })).toEqual({ type: 'number' });
  for (const ref of ['#/loop', '#/missing', '#/__proto__', 'https://example.com/other']) expect(() => resolve({ $ref: ref })).toThrow();
});
test('malformed inputs and unsupported dialects do not silently pass', () => {
  for (const text of ['openapi: 2.0.0\npaths: {}', 'openapi: 3.0.1', 'openapi: 3.0.3\npaths: [', 'openapi: 3.1.0\npaths: *missing', 'openapi: 3.0.3\npaths: {}\npaths: {}', 'openapi: 3.0.3\npaths: {}\n---\npaths: {}']) expect(() => parseOpenAPI(text)).toThrow();
});
const spec = (paths: object) => ({ openapi: '3.1.0', paths });
const op = (value: object) => spec({ '/x': { post: value } });
function schema(shape: object, request = true) {
  const media = { content: { 'application/json': { schema: shape } } };
  return op(request ? { requestBody: media } : { responses: { 200: media } });
}
const field = (type: string) => ({ type });
const ids = (a: unknown, b: unknown) => diff(a, b).changes.map(c => c.rule);
test('methods vs paths, added operations, deprecation and semver policy', () => {
  const a = op({}), b = spec({}), risk = op({ deprecated: true });
  expect(ids(a, b)).toEqual(['SD001']);
  expect(ids(a, spec({ '/x': {} }))).toEqual(['SD002']);
  expect(diff(a, b).bump).toBe('major');
  expect(diff(b, a).bump).toBe('minor');
  expect(diff(a, risk)).toMatchObject({ bump: 'patch', counts: { RISKY: 1 }, changes: [{ rule: 'SD015' }] });
  expect(diff(a, risk, { rules: { SD015: 'BREAKING' } }).bump).toBe('major');
  expect(() => diff(a, risk, { SD100: 'BREAKING' })).toThrow();
  expect(diff(a, a).bump).toBe('none');
});
test('parameter inheritance, header casing and required body', () => {
  const parameters = ['path', 'query', 'header'].map(k => ({ name: 'X', in: k, required: true }));
  const a = spec({ '/x': { parameters, post: { requestBody: { required: true } } } });
  expect(ids(op({}), a)).toEqual(['SD003', 'SD003', 'SD003', 'SD005']);
  expect(ids(op({ parameters: [parameters[2]] }), op({ parameters: [{ ...parameters[2], name: 'x' }] }))).toEqual([]);
  expect(ids(a, spec({ '/x': { parameters, post: { parameters: [{ ...parameters[1], required: false }], requestBody: { required: true } } } }))).toEqual(['SD018']);
});
test('directional request and response fields, arrays, statuses and media types', () => {
  const properties = { id: field('string') };
  const a = { type: 'object', properties }, b = { ...a, required: ['id'] };
  expect(ids(schema(a), schema(b))).toEqual(['SD004']);
  expect(ids(schema(b, false), schema(a, false))).toEqual(['SD020']);
  expect(ids(schema({ type: 'object' }), schema(a))).toEqual(['SD017']);
  expect(ids(schema(a, false), schema({ type: 'object' }, false))).toEqual(['SD006']);
  expect(ids(schema({ items: field('string') }), schema({ items: field('integer') }))).toEqual(['SD008']);
  expect(ids(op({ responses: { 200: {}, 401: {} } }), op({ responses: { 201: {}, 401: {} } }))).toEqual(['SD007', 'SD022']);
  expect(ids(schema({}), op({ requestBody: { content: { 'text/plain': {} } } }))).toEqual(['SD014', 'SD018']);
  expect(ids(schema({ type: 'object' }), schema({ type: 'object', properties: { id: { readOnly: true } }, required: ['id'] }))).toEqual([]);
});
test('3.0 nullable == 3.1 type union; request narrowing and response widening break', () => {
  const a = { ...schema({ type: 'string', nullable: true }), openapi: '3.0.3' };
  const b = { type: ['null', 'string'] };
  expect(diff(a, schema(b)).bump).toBe('none');
  expect(ids(a, schema(field('string')))).toEqual(['SD008']);
  expect(ids(schema(field('string'), false), schema(b, false))).toEqual(['SD009']);
  expect(diff(schema(field('string')), schema(b)).bump).toBe('minor');
});
test('tightening, enums and key-order independent results', () => {
  const a = { minLength: 1, maxLength: 10, minimum: 0, maximum: 100 };
  const b = { minLength: 2, maxLength: 9, minimum: 1, maximum: 99, pattern: 'a' };
  expect(ids(schema(a), schema(b))).toEqual(Array(5).fill('SD010'));
  expect(diff(schema(b), schema(a)).bump).toBe('minor');
  const few = { enum: ['a'] }, many = { enum: ['a', 'b'] };
  expect(ids(schema(many), schema(few))).toEqual(['SD011']);
  expect(ids(schema(few, false), schema(many, false))).toEqual(['SD012']);
  expect(ids(schema(many), schema({ enum: ['b', 'a'] }))).toEqual([]);
  const original = spec({ '/z': { patch: {} }, '/a': { get: {} } });
  expect(diff(original, spec({}))).toEqual(diff(spec({ '/a': { get: {} }, '/z': { patch: {} } }), spec({})));
});
test('global security changes respect operation overrides, schemes and scope order', () => {
  const secured = (scopes: string[], scheme: string) => ({ ...spec({ '/x': { get: {}, post: { security: [] } } }), security: [{ key: scopes }], components: { securitySchemes: { key: { type: 'http', scheme } } } });
  const a = secured(['a', 'b'], 'bearer');
  expect(ids(a, secured(['b', 'a'], 'bearer'))).toEqual([]);
  expect(ids(a, secured(['a', 'c'], 'bearer'))).toEqual(['SD013']);
  expect(ids(a, secured(['a', 'b'], 'basic'))).toEqual(['SD027']);
});
test('SARIF, markdown and annotations encode untrusted contract text', () => {
  const report = diff(spec({ '/bad|<script>\n::error::%': { get: {} } }), spec({}));
  const data = sarif(report, 'new file.yaml');
  expect(data.version).toBe('2.1.0');
  expect(data.runs[0].results[0]).toMatchObject({ ruleId: 'SD001', level: 'error', locations: [{ physicalLocation: { artifactLocation: { uri: 'new%20file.yaml' } } }] });
  expect(markdown(report)).toContain('\\|&lt;script&gt;');
  const github = format(report, 'github', 'new:\n,%.yaml');
  expect(github).toStartWith('::error file=new%3A%0A%2C%25.yaml,title=SpecDiff SD001::');
  expect(github).not.toContain('\n');
  expect(github).toContain('%0A::error::%25');
});
