const port = process.env.CDP_PORT ?? '9223';
const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const wanted = process.argv[2];
const out = process.argv[3];
const page = targets.find((t) => t.type === 'page' && (t.title ?? '').includes(wanted));
if (!page) { console.error('no target', wanted); process.exit(1); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const call = ++id;
  pending.set(call, { resolve, reject });
  ws.send(JSON.stringify({ id: call, method, params }));
});
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id !== undefined && pending.has(d.id)) { const p = pending.get(d.id); pending.delete(d.id); d.error ? p.reject(new Error(JSON.stringify(d.error))) : p.resolve(d.result); }
};
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
const shot = await send('Page.captureScreenshot', { format: 'png' });
const fs = await import('fs');
fs.writeFileSync(out, Buffer.from(shot.data, 'base64'));
console.log('saved', out);
ws.close();
process.exit(0);
