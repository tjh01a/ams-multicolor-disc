# 第三方组件与致谢

本项目为**独立新建**的纯前端工具（2026-11-02 起本地开发），未 fork 任何上游仓库。
开发过程中参考 / 内嵌了下列第三方组件与实现思路，它们各自保留原许可证；
本项目自身代码采用 MIT（见 `LICENSE`）。

| 组件 | 用途 | 许可证 | 来源 |
|---|---|---|---|
| [affectui](https://github.com/flohoeller/affectui) 的 motion 组件 | HUD 数字滚动、加载微光、背景漂移网格的动效思路 | MIT | 原实现为 React 版本，本项目改写为无依赖的原生 JS/CSS，并保留 `prefers-reduced-motion` 降级策略 |
| [Clipper](http://www.angusj.com/delphi/clipper.php) | 多边形布尔（并/交/差/异或）与偏移 | Boost Software License 1.0 | `js/vendor/clipper.js` |
| [earcut](https://github.com/mapbox/earcut) | 多边形三角化 | ISC | `js/vendor/earcut.min.js` |
| [three.js](https://threejs.org/) | 3D 预览 | MIT | `js/vendor/three.min.js`，版权声明见文件头 |
| [JSZip](https://stuk.github.io/jszip/) | 3MF / STL ZIP 打包 | MIT 或 GPLv3（双许可） | `js/vendor/jszip.min.js`，本项目按 MIT 条款使用 |

本仓库不复制任何上游项目的源码，仅内嵌上表所列库的发行文件并保留其版权声明。
若你是其中任一组件的作者并希望调整署名或许可条款，请通过 GitHub Issue 联系，我会及时更新。
