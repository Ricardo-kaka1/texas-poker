import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('.', import.meta.url));
const cli = path.join(root, 'node_modules/wrangler/bin/wrangler.js');
if (Number(process.versions.node.split('.')[0]) < 22) {
  console.error('本地预览需要 Node.js 22 或更新版本。');
  process.exit(1);
}
if (!existsSync(cli)) {
  console.error('缺少开发依赖，请在项目目录运行 pnpm install --frozen-lockfile。');
  process.exit(1);
}

console.log('德州扑克本地预览：http://127.0.0.1:8787');
console.log('保持这个窗口打开；按 Control+C 停止服务。');
const child = spawn(process.execPath, [cli, 'dev', '--local', '--ip', '127.0.0.1', '--port', '8787'], {
  cwd: root,
  stdio: 'inherit',
  env: {
    ...process.env,
    PATH: path.dirname(process.execPath) + path.delimiter + (process.env.PATH || ''),
    XDG_CONFIG_HOME: path.join(root, '.wrangler', 'config'),
    WRANGLER_SEND_METRICS: 'false',
    // This game does not use location metadata; avoid a network lookup at startup.
    CLOUDFLARE_CF_FETCH_ENABLED: 'false',
  },
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
child.on('error', error => {
  console.error('启动失败：' + error.message);
  process.exitCode = 1;
});
child.on('exit', (code, signal) => { process.exitCode = code ?? (signal === 'SIGINT' ? 0 : 1); });
