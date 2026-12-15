// 의존성 규칙(Architecture Law) 자동 검사: `npm run check:arch`
// /Core 와 /Data 는 /Rigs, /Harvest, /World, /Bunker 를 import 하면 안 된다.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve, dirname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const guarded = ['Core', 'Data'];
const forbidden = ['Rigs', 'Harvest', 'World', 'Bunker'];
// from 구문, 동적 import(), 부수 효과 import '…' 세 형태를 모두 잡는다.
const importPattern =
  /(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]\s*\)|import\s+['"]([^'"]+)['"]/g;

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : /\.(ts|tsx|js|mjs)$/.test(name) ? [full] : [];
  });
}

const violations = [];
for (const top of guarded) {
  for (const file of walk(join(root, top))) {
    const text = readFileSync(file, 'utf8');
    for (const match of text.matchAll(importPattern)) {
      const spec = match[1] ?? match[2] ?? match[3];
      if (!spec.startsWith('.')) continue;
      const target = relative(root, resolve(dirname(file), spec)).split(sep)[0];
      if (forbidden.includes(target)) violations.push(`${relative(root, file)} → ${spec}`);
    }
  }
}

if (violations.length > 0) {
  console.error(`[check:arch] FAIL: Core/Data가 구체 모듈을 참조합니다 (${violations.length}건)\n- ${violations.join('\n- ')}`);
  process.exitCode = 1;
} else {
  console.log('[check:arch] PASS: Core/Data → Rigs/Harvest/World/Bunker 참조 0건');
}
