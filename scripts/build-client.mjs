// 用 esbuild 把各页面的前端脚本打包到 public/js/
import { build } from 'esbuild';
const pages = ['login', 'register', 'lobby', 'xiangqi', 'poker'];
await build({
  entryPoints: pages.map((p) => `src/client/pages/${p}.ts`),
  bundle: true,
  format: 'esm',
  target: 'es2022',
  outdir: 'public/js',
  minify: true,
  sourcemap: true,
  logLevel: 'warning',
});
