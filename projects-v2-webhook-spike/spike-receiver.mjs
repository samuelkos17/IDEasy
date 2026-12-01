// THROWSAWAY spike receiver for the projects_v2_item webhook.
// Listens on :8787, appends every POST (headers + body) to deliveries.jsonl
// next to this file, and prints a short summary of the fields we care about.
// Run:  node spike-receiver.mjs     (Ctrl+C to stop)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(__dirname, 'deliveries.jsonl');
const PORT = Number(process.env.PORT || 8787);

const server = http.createServer((req, res) => {
  if (req.method !== 'POST') { res.writeHead(405).end('method not allowed'); return; }
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    fs.appendFile(OUT, JSON.stringify({
      time: new Date().toISOString(),
      'x-github-event': req.headers['x-github-event'] || null,
      'x-github-delivery': req.headers['x-github-delivery'] || null,
      'x-hub-signature-256': req.headers['x-hub-signature-256'] || null,
      body,
    }) + '\n', () => {});

    let summary = '(non-JSON body)';
    try {
      const p = JSON.parse(body);
      const fv = p.changes && p.changes.field_value;
      summary = JSON.stringify({
        action: p.action,
        sender: p.sender && p.sender.login,
        field_value: fv ? { field_name: fv.field_name, from: fv.from, to: fv.to } : null,
        previous_node: (p.changes && p.changes.previous_projects_v2_item_node_id) || null,
      }, null, 2);
    } catch { /* not JSON; already noted */ }

    console.log('\n==== delivery ====');
    console.log('event:', req.headers['x-github-event']);
    console.log(summary);
    res.writeHead(200).end('ok');
  });
});

server.listen(PORT, () => {
  console.log('Spike receiver listening on http://localhost:' + PORT);
  console.log('Deliveries appended to ' + OUT);
});
