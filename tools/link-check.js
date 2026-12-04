const puppeteer = require('C:/Users/10104/AppData/Local/Temp/wbtest/node_modules/puppeteer-core');
const path = require('path');
const fs = require('fs');
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const REAL = 'file:///D:/' + encodeURI('3D打印相关') + '/' + encodeURI('拓竹唱片样式工具') + '/' +
             encodeURI('花样唱片') + '/multicolor-disc/' + encodeURI('花样唱片.html');
const ALIAS = 'file:///C:/Users/10104/AMSRecords/' + encodeURI('花样唱片.html');

(async () => {
  const browser = await puppeteer.launch({
    executablePath: EDGE, headless: 'new',
    args: ['--allow-file-access-from-files', '--no-sandbox', '--use-gl=swiftshader'],
    defaultViewport: { width: 1440, height: 940 },
  });

  for (const [label, url] of [['真实路径', REAL], ['别名路径', ALIAS]]) {
    const page = await browser.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await page.goto(url, { waitUntil: 'load' });
    await wait(1800);
    const info = await page.evaluate(() => {
      const g = document.getElementById('lnkGallery');
      const c = document.getElementById('lnkCover');
      const dec = (u) => { try { return decodeURI(u); } catch (e) { return u; } };
      return {
        href: dec(location.href),
        gallery: dec(g && g.href),
        cover: dec(c && c.href),
        target: g && g.getAttribute('target'),
        parts: MD.app && MD.app.model ? MD.app.model.parts.length : -1,
        title: g && g.title,
      };
    });
    console.log('---', label, JSON.stringify(info, null, 1));
    console.log('    页面错误:', errs.length ? errs : '无');

    // 用真实点击验证：拦截新窗口
    const [popup] = await Promise.all([
      new Promise((res) => { page.once('popup', res); setTimeout(() => res(null), 2500); }),
      page.click('#lnkGallery'),
    ]);
    if (popup) {
      await wait(1500);
      const t = await popup.evaluate(() => ({ title: document.title, nodes: document.body ? document.body.children.length : 0 })).catch(() => ({}));
      console.log('    点击 ✦ 打开:', decodeURI(popup.url()).slice(0, 90), '| 标题:', t.title, '| 节点:', t.nodes);
      await popup.close();
    } else {
      console.log('    点击 ✦ 未打开新窗口（可能同标签跳转）:', decodeURI(page.url()).slice(0, 100));
    }
    await page.close();
  }
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
