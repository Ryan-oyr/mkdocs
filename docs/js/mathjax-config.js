/* MathJax 配置（个人实践新增：数学公式渲染模块）
 * 由 pymdownx.arithmatex(generic: true) 输出 \(...\) / \[...\] 定界符，
 * 再由 CDN 上的 MathJax 3 在浏览器端渲染。MathJax 加载失败时保留 LaTeX 源码。
 */
window.MathJax = {
  tex: {
    inlineMath: [['$', '$'], ['\\(', '\\)']],
    displayMath: [['$$', '$$'], ['\\[', '\\]']],
    processEscapes: true,
    processEnvironments: true
  },
  options: {
    ignoreHtmlClass: 'tex2jax_ignore',
    processHtmlClass: 'tex2jax_process'
  }
};

/* 降级检测：12 秒后 MathJax 仍未完成启动，则给页面打上失败标记，由 CSS 以源码样式展示公式 */
window.setTimeout(function () {
  var ok = window.MathJax && window.MathJax.startup && window.MathJax.startup.document;
  document.documentElement.classList.add(ok ? 'mathjax-ready' : 'mathjax-failed');
}, 12000);