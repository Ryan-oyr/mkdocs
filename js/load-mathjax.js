/* MathJax 按需加载脚本（个人实践新增：数学公式渲染模块）
 * 按顺序尝试多个 CDN 源（单源超时 8 秒），任一成功即停止；全部失败时由
 * mathjax-config.js 的降级检测给页面打上 mathjax-failed 标记，
 * 公式以 LaTeX 源码形式呈现，不影响阅读。
 */
(function () {
  'use strict';

  var SOURCES = [
    'https://cdnjs.cloudflare.com/ajax/libs/mathjax/3.2.2/es5/tex-mml-chtml.min.js',
    'https://registry.npmmirror.com/mathjax/3.2.2/files/es5/tex-mml-chtml.js',
    'https://unpkg.com/mathjax@3/es5/tex-mml-chtml.js',
    'https://cdn.jsdelivr.net/npm/mathjax@3/es5/tex-mml-chtml.js'
  ];
  var SOURCE_TIMEOUT = 8000;

  function markReady() {
    var root = document.documentElement;
    root.classList.remove('mathjax-failed');
    root.classList.add('mathjax-ready');
  }

  function tryLoad(index) {
    if (index >= SOURCES.length) {
      document.documentElement.classList.add('mathjax-failed');
      return;
    }
    var settled = false;
    var script = document.createElement('script');
    var timer = window.setTimeout(function () {
      if (settled) {
        return;
      }
      settled = true;
      script.remove();
      tryLoad(index + 1);
    }, SOURCE_TIMEOUT);

    script.src = SOURCES[index];
    script.async = true;
    script.onload = function () {
      if (settled) {
        return;
      }
      settled = true;
      window.clearTimeout(timer);
      if (window.MathJax && window.MathJax.startup && window.MathJax.startup.promise) {
        window.MathJax.startup.promise.then(markReady, markReady);
      } else {
        markReady();
      }
    };
    script.onerror = function () {
      if (settled) {
        return;
      }
      settled = true;
      window.clearTimeout(timer);
      script.remove();
      tryLoad(index + 1);
    };
    document.head.appendChild(script);
  }

  tryLoad(0);
})();