import test from 'node:test';
import assert from 'node:assert/strict';
import { runDoctor, pickConnector } from '../lib/doctor.mjs';
const conn = (name, connected, needsAuth = false) => ({
  name,
  connected,
  needsAuth,
  prefix: 'mcp__' + name.replace(/[^A-Za-z0-9]+/g, '_').replace(/_$/, ''),
});
const base = (o = {}) => ({
  claudeVersion: async () => '2.1.0',
  authStatus: async () => ({ loggedIn: true }),
  connectorList: async () => [
    conn('claude.ai Ashby (Official)', true),
    conn('claude.ai Granola', true),
  ],
  chromeInstalled: () => true,
  dataWritable: async () => true,
  nodeVersion: () => 'v22.1.0',
  getConfig: async () => ({
    connectorPrefix: 'mcp__claude_ai_Ashby_Official',
    noteTakerPrefix: 'mcp__claude_ai_Granola',
  }),
  readJSON: async () => [
    { key: 'january', name: 'January', windowPort: 9334, ashbyUrl: 'https://app.ashbyhq.com' },
  ],
  windowStatus: async () => ({ open: true, signedIn: true, hasProfile: true }),
  ...o,
});
const by = (r, id) => r.checks.find(c => c.id === id);
test('everything fine reports ok', async () => {
  const r = await runDoctor(base());
  assert.equal(r.ok, true);
  assert.equal(r.fails, 0);
  assert.equal(r.warns, 0);
  assert.match(r.summary, /Everything/);
});
test('old node fails with a fix', async () => {
  const r = await runDoctor(base({ nodeVersion: () => 'v18.0.0' }));
  assert.equal(by(r, 'node').status, 'fail');
  assert.match(by(r, 'node').fix, /nodejs\.org/);
  assert.equal(r.ok, false);
});
test('claude missing and signed-out are different failures; connectors not checked', async () => {
  let r = await runDoctor(
    base({ claudeVersion: async () => null, authStatus: async () => ({ missing: true }) }),
  );
  assert.equal(by(r, 'claude-installed').status, 'fail');
  r = await runDoctor(base({ authStatus: async () => ({ loggedIn: false }) }));
  assert.equal(by(r, 'claude-signed-in').action, 'sign-in');
  assert.equal(by(r, 'granola-connector').status, 'warn');
  assert.match(by(r, 'granola-connector').detail, /not signed in/);
});
test('a missing or unauthorised Granola says so with exact steps', async () => {
  let r = await runDoctor(
    base({ connectorList: async () => [conn('claude.ai Ashby (Official)', true)] }),
  );
  assert.equal(by(r, 'granola-connector').state, 'missing');
  assert.match(by(r, 'granola-connector').fix, /Settings, then Connectors/);
  r = await runDoctor(
    base({
      connectorList: async () => [
        conn('claude.ai Ashby (Official)', true),
        conn('claude.ai Granola', false, true),
      ],
    }),
  );
  assert.equal(by(r, 'granola-connector').state, 'needs-auth');
});
test('a saved prefix that differs from the real one is flagged', async () => {
  const r = await runDoctor(
    base({
      getConfig: async () => ({
        connectorPrefix: 'mcp__claude_ai_Ashby',
        noteTakerPrefix: 'mcp__claude_ai_Granola',
      }),
    }),
  );
  assert.equal(by(r, 'ashby-connector').prefixMismatch, true);
  assert.equal(by(r, 'ashby-connector').prefix, 'mcp__claude_ai_Ashby_Official');
});
test('an empty connector list is "could not read", not "missing"', async () => {
  const r = await runDoctor(base({ connectorList: async () => [] }));
  assert.match(by(r, 'granola-connector').detail, /Could not read/);
});
test('client window: never connected fails, signed-out fails, closed-with-profile is fine', async () => {
  let r = await runDoctor(base({ windowStatus: async () => ({ open: false, hasProfile: false }) }));
  assert.equal(by(r, 'window-january').status, 'fail');
  assert.equal(by(r, 'window-january').action, 'connect');
  r = await runDoctor(base({ windowStatus: async () => ({ open: true, signedIn: false }) }));
  assert.equal(by(r, 'window-january').status, 'fail');
  r = await runDoctor(base({ windowStatus: async () => ({ open: false, hasProfile: true }) }));
  assert.equal(by(r, 'window-january').status, 'warn');
  assert.equal(r.ok, true);
});
test('only sample clients: asks for a first client, never checks a window', async () => {
  const r = await runDoctor(
    base({
      readJSON: async () => [{ key: 'pied-piper', name: 'Pied Piper', sample: true }],
      windowStatus: async () => {
        throw new Error('must not be called');
      },
    }),
  );
  assert.equal(by(r, 'clients').status, 'warn');
});
test('unwritable data folder fails', async () => {
  const r = await runDoctor(base({ dataWritable: async () => false }));
  assert.equal(by(r, 'data').status, 'fail');
});
test('pickConnector prefers a connected one', () => {
  assert.equal(
    pickConnector(
      [conn('claude.ai ashby', false, true), conn('claude.ai Ashby (Official)', true)],
      /ashby/i,
    ).name,
    'claude.ai Ashby (Official)',
  );
});
