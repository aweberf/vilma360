// Copia o texto da Companheira (COMP e COMP_TASK) do app web para o servidor.
const fs = require('node:fs');
const path = require('node:path');
const src = fs.readFileSync(path.join(__dirname, '..', 'web', 'index.html'), 'utf8');
const a = src.indexOf('const COMP=`'), b = src.indexOf('function compCtx()');
if (a < 0 || b < 0) throw new Error('Texto da Companheira não encontrado em web/index.html');
const { COMP, COMP_TASK } = new Function(src.slice(a, b) + ';return {COMP,COMP_TASK}')();
fs.writeFileSync(path.join(__dirname, 'persona.js'), '// GERADO a partir de web/index.html (mesmo texto da Companheira no app). Não edite aqui: rode `npm run persona`.\n'
  + 'const COMP = ' + JSON.stringify(COMP) + ';\nconst COMP_TASK = ' + JSON.stringify(COMP_TASK, null, 2) + ';\nmodule.exports = { COMP, COMP_TASK };\n');
console.log('persona.js atualizado');
