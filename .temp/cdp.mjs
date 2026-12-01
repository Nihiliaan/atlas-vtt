/** Minimal CDP eval: node .temp/cdp.mjs <title-substring> <expression> [--await] */
const port = process.env.CDP_PORT ?? '9223';
const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const wanted = process.argv[2];
const expression = process.argv[3];
const awaitp = process.argv.includes('--await');
const page = targets.find((t) => t.type === 'page' && (t.title ?? '').includes(wanted) || (t.type === 'page' && (t.url ?? '').includes(wanted)));
if (!page) {
  console.error('no target for', wanted, '— have:', targets.filter((t) => t.type === 'page').map((t) => t.title));
  process.exit(1);
}
const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const call = ++id;
  pending.set(call, { resolve, reject });
  ws.send(JSON.stringify({ id: call, method, params }));
});
ws.onmessage = (message) => {
  const data = JSON.parse(message.data);
  if (data.id !== undefined && pending.has(data.id)) {
    const { resolve, reject } = pending.get(data.id);
    pending.delete(data.id);
    data.error ? reject(new Error(JSON.stringify(data.error))) : resolve(data.result);
  }
};
await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
const result = await send('Runtime.evaluate', { expression, awaitPromise: awaitp, returnByValue: true, userGesture: true });
if (result.exceptionDetails) console.error('EXCEPTION:', JSON.stringify(result.exceptionDetails, null, 1));
else console.log(JSON.stringify(result.result?.value ?? result.result, null, 1));
ws.close();
process.exit(0);
