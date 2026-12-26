// Corre todas las pruebas de pantalla (tests/*.spec.cjs) con API simulada: no usa backend ni base de datos.
// Uso: npm run test:pantallas   (o: node tests/correrPantallas.mjs tests/altaRapida.spec.cjs para una sola)
// Levanta los dos servidores que esperan las pruebas y los apaga al terminar:
//   5187: servidor de desarrollo (código actual);
//   5188: versión compilada (vite preview), necesaria para la prueba sin internet (service worker).
import { build, createServer, preview } from 'vite';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);

console.log('Compilando la versión de producción…');
await build({ root, logLevel: 'warn' });
const desarrollo = await createServer({ root, logLevel: 'warn', server: { host: '127.0.0.1', port: 5187, strictPort: true } });
await desarrollo.listen();
const compilada = await preview({ root, logLevel: 'warn', preview: { host: '127.0.0.1', port: 5188, strictPort: true } });

const correr = args => new Promise(resolve => spawn(process.execPath, args, { stdio: 'inherit' }).on('exit', c => resolve(c ?? 1)));
const archivos = process.argv.slice(2);
let codigo = await correr([path.join(root, 'node_modules', '@playwright', 'test', 'cli.js'), 'test', ...(archivos.length ? archivos : ['tests/']), '--reporter=list']);
// Sin archivos indicados, también la prueba de precios por porcentaje (usa su propio vite preview).
if (!archivos.length) codigo = (await correr(['tests/testPrecioPorcentajeNavegador.mjs'])) || codigo;

await desarrollo.close();
await new Promise(resolve => compilada.httpServer.close(resolve));
process.exit(codigo);
