/* VideoBot (videobot/): sus pruebas son de node:test y viven en videobot/test/.
   Aquí solo se lanzan y se cuentan. Las que necesitan FFmpeg o Playwright se saltan solas si faltan. */
const fs = require('fs'), path = require('path'), { spawn } = require('child_process');

module.exports = async ({ ROOT, fail, ok }) => {
  const dir = path.join(ROOT, 'videobot/test');
  const archivos = fs.readdirSync(dir).filter((f) => f.endsWith('.test.js')).sort().map((f) => path.join(dir, f));
  const salida = await new Promise((resolve) => {
    const p = spawn(process.execPath, ['--test', '--test-reporter=tap', ...archivos], { cwd: ROOT, env: process.env });
    let out = '';
    p.stdout.on('data', (c) => { out += c; });
    p.stderr.on('data', (c) => { out += c; });
    p.on('close', (codigo) => resolve({ codigo, out }));
  });
  const lineas = salida.out.split('\n');
  const n = (que) => Number((salida.out.match(new RegExp('^# ' + que + ' (\\d+)', 'm')) || [])[1] || 0);
  lineas.filter((l) => /^\s*not ok \d+ - /.test(l)).forEach((l) => fail(l.trim().replace(/^not ok \d+ - /, '')));
  if (salida.codigo !== 0 && !n('fail')) fail('node --test terminó con código ' + salida.codigo + '\n' + lineas.slice(-15).join('\n'));
  lineas.filter((l) => /# SKIP/.test(l)).forEach((l) => ok('saltada: ' + l.trim()));
  ok(`${n('pass')} bien, ${n('fail')} mal, ${n('skipped')} saltadas`);
};
