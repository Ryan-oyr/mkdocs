/* Mermaid 图表渲染（个人实践新增：图表渲染模块）
 * - 按需加载：只有页面中存在 .mermaid 代码块时才从 CDN 动态 import mermaid；
 * - 主题联动：跟随页面暗色模式（data-md-color-scheme / prefers-color-scheme）切换主题并重绘；
 * - 失败降级：脚本加载失败时为代码块添加 mermaid-fallback 类，保留源码文本显示。
 */
(function () {
  'use strict';

  var MERMAID_CDN = 'https://cdn.jsdelivr.net/npm/mermaid@10.9.1/dist/mermaid.esm.min.mjs';
  var mermaidPromise = null;

  function isDark() {
    var scheme = document.documentElement.getAttribute('data-md-color-scheme') ||
                 (document.body && document.body.getAttribute('data-md-color-scheme'));
    if (scheme) {
      return scheme === 'slate';
    }
    return !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  }

  function loadMermaid() {
    if (!mermaidPromise) {
      mermaidPromise = import(MERMAID_CDN)
        .then(function (mod) { return mod.default || mod; })
        .catch(function (err) {
          mermaidPromise = null;
          throw err;
        });
    }
    return mermaidPromise;
  }

  function renderAll() {
    var blocks = Array.prototype.slice.call(document.querySelectorAll('.mermaid'));
    if (!blocks.length) {
      return;
    }
    var theme = isDark() ? 'dark' : 'default';
    var pending = blocks.filter(function (el) {
      if (!el.dataset.mermaidSrc) {
        el.dataset.mermaidSrc = el.textContent;
      }
      return el.dataset.mermaidTheme !== theme;
    });
    if (!pending.length) {
      return;
    }

    loadMermaid().then(function (mermaid) {
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: 'strict',
        theme: theme,
        flowchart: { useMaxWidth: true },
        sequence: { useMaxWidth: true }
      });
      pending.forEach(function (el) {
        el.removeAttribute('data-processed');
        el.textContent = el.dataset.mermaidSrc;
        el.dataset.mermaidTheme = theme;
        el.classList.remove('mermaid-fallback');
      });
      return mermaid.run({ nodes: pending });
    }).catch(function () {
      blocks.forEach(function (el) {
        el.classList.add('mermaid-fallback');
      });
    });
  }

  function init() {
    renderAll();

    /* 监听主题属性变化（Material 主题切换暗色模式时触发重绘） */
    if (window.MutationObserver) {
      var observer = new MutationObserver(function () { renderAll(); });
      observer.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-md-color-scheme', 'class']
      });
      if (document.body) {
        observer.observe(document.body, {
          attributes: true,
          attributeFilter: ['data-md-color-scheme', 'class']
        });
      }
    }

    /* 监听系统明暗模式变化 */
    if (window.matchMedia) {
      var mq = window.matchMedia('(prefers-color-scheme: dark)');
      if (mq.addEventListener) {
        mq.addEventListener('change', renderAll);
      } else if (mq.addListener) {
        mq.addListener(renderAll);
      }
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();