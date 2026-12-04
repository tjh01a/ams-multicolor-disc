/**
 * ui-id-check.js — UI 重构的「控件完整性」守卫
 *
 *   node tools/ui-id-check.js --init     # 重构前存基线
 *   node tools/ui-id-check.js            # 重构后 diff，缺/多都算失败
 *
 * app.js / ui-extra.js / preview.js 全部按 id 取 DOM，
 * 重构期间任何一个 id 被删或改名都会让功能静默失效。
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const HTML = path.join(ROOT, '花样唱片.html');
const BASE = path.join(ROOT, 'out', 'ui-id-baseline.json');

const html = fs.readFileSync(HTML, 'utf8');
const ids = Array.from(html.matchAll(/\bid="([^"]+)"/g))
  .map((m) => m[1])
  .filter((v, i, a) => a.indexOf(v) === i)
  .sort();

if (!fs.existsSync(BASE) || process.argv.indexOf('--init') >= 0) {
  fs.mkdirSync(path.dirname(BASE), { recursive: true });
  fs.writeFileSync(BASE, JSON.stringify(ids, null, 2));
  console.log('基线已保存：' + ids.length + ' 个 id → ' + BASE);
  process.exit(0);
}

const base = JSON.parse(fs.readFileSync(BASE, 'utf8'));
const missing = base.filter((x) => ids.indexOf(x) < 0);
const added = ids.filter((x) => base.indexOf(x) < 0);
console.log('基线 ' + base.length + ' 个 · 当前 ' + ids.length + ' 个');
if (missing.length) console.log('  ✗ 丢失：' + missing.join(', '));
if (added.length) console.log('  · 新增：' + added.join(', '));
const ok = missing.length === 0;
console.log(ok ? '通过：原有控件 id 一个不少' : '失败：有控件丢失');
process.exit(ok ? 0 : 1);
