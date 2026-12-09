// Stub child for dev-runner.test.mjs: node dev-stub.mjs <port> <mode> <pidFile>
// mode: ok (serves 200), never (never answers), crash (serves, then exits 3). Always spawns one grandchild.
import { spawn } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import http from 'node:http';

const [port, mode, pidFile] = process.argv.slice(2);
const grandchild = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
appendFileSync(pidFile, `${process.pid}\n${grandchild.pid}\n`);
if (mode !== 'never') {
  http.createServer((_req, res) => res.end('ok')).listen(Number(port), '127.0.0.1');
}
if (mode === 'crash') setTimeout(() => process.exit(3), 1500);
setInterval(() => {}, 1000);
