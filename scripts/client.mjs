import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

export async function connect(installed, env = {}) {
  const config = installed
    ? JSON.parse(execFileSync('codex', ['mcp', 'get', 'blockbench', '--json'], {encoding: 'utf8', windowsHide: true})).transport
    : {command: process.execPath, args: [resolve(import.meta.dirname, '../server.mjs')]};
  const client = new Client({name: 'blockbench-acceptance', version: '1.0.0'});
  const transport = new StdioClientTransport({
    command: config.command, args: config.args, env: {...config.env, ...env}, cwd: config.cwd ?? undefined
  });
  await client.connect(transport);
  return client;
}

export async function call(client, name, args = {}) {
  const response = await client.callTool({name, arguments: args});
  if (response.isError) throw Error(name + ': ' + response.content[0].text);
  const data = response.structuredContent;
  if (!data) throw Error('Missing structured result for ' + name);
  return data;
}
