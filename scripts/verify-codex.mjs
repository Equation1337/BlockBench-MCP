import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import assert from 'node:assert/strict';

// Discovery via a fresh Codex host; no chat thread, agent turn or model request.
const proc = spawn('codex', ['app-server', '--stdio'], {
  windowsHide: true, stdio: ['pipe','pipe','ignore']
});
const lines = createInterface({input: proc.stdout})[Symbol.asyncIterator]();
const timeout = setTimeout(() => proc.kill(), 30000);
function send(obj) { proc.stdin.write(JSON.stringify(obj) + '\n'); }
async function request(id, method, params) {
  send({id,method,params});
  for (;;) {
    const {value,done} = await lines.next();
    if (done) throw Error('Codex exited before ' + method + ' returned');
    const msg = JSON.parse(value);
    if (msg.id !== id) continue;
    if (msg.error) throw Error(msg.error.message);
    return msg.result;
  }
}
try {
  await request(1,'initialize',{clientInfo:{name:'local_bb_check',version:'1.0.0'}});
  send({method:'initialized',params:{}});
  const response = await request(2,'mcpServerStatus/list',{serverName:'blockbench',detail:'toolsAndAuthOnly'});
  const bb = response.data.find(s => s.name === 'blockbench');
  assert.ok(bb, 'Codex did not discover blockbench');
  const tools = Object.values(bb.tools).map(t => t.name).sort();
  console.log('Codex mcpServerStatus/list: ' + bb.name, tools);
  assert.deepEqual(tools,['create_project','edit_project','export_model','inspect_project','list_projects','preview','status']);
} finally {
  clearTimeout(timeout);
  proc.stdin.end();
  const stop = setTimeout(() => proc.kill(), 3000);
  stop.unref();
}
