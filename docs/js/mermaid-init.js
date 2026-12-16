/* Mermaid 图表渲染（个人实践新增：图表渲染模块）
 * - 按需加载：只有页面中存在 .mermaid 代码块时才加载 Mermaid；
 * - 多 CDN 容错：依次尝试 cdnjs / unpkg / npmmirror / jsdelivr，任一成功即可；
 * - 主题联动：跟随页面暗色模式（data-md-color-scheme / prefers-color-scheme）切换主题并重绘；
 * - 失败降级：全部源不可用时为代码块添加 mermaid-fallback 类，保留源码文本显示。
 */
(function () {
  'use strict';

  var SOURCES = [
    'https://cdnjs.cloudflare.com/ajax/libs/mermaid/10.9.1/mermaid.min.js',
    'https://registry.npmmirror.com/mermaid/10.9.1/files/dist/mermaid.min.js',
    'https://unpkg.com/mermaid@10.9.1/dist/mermaid.min.js',
    'https://cdn.jsdelivr.net/npm/mermaid@10.9.1/dist/mermaid.min.js'
  ];
  var SOURCE_TIMEOUT = 8000;
  var loadPromise = null;

  function isDark() {
    var scheme = document.documentElement.getAttribute('data-md-color-scheme') ||
                 (document.body && document.body.getAttribute('data-md-color-scheme'));
    if (scheme) {
      return scheme === 'slate';
    }
    return !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  }

  function loadFrom(index) {
    if (window.mermaid) {
      return Promise.resolve(window.mermaid);
    }
    if (index >= SOURCES.length) {
      return Promise.reject(new Error('所有 Mermaid CDN 源均不可用'));
    }
    return new Promise(function (resolve, reject) {
      var settled = false;
      var script = document.createElement('script');
      var timer = window.setTimeout(function () {
        if (settled) {
          return;
        }
        settled = true;
        script.remove();
        loadFrom(index + 1).then(resolve, reject);
      }, SOURCE_TIMEOUT);
      script.src = SOURCES[index];
      script.async = true;
      script.onload = function () {
        if (settled) {
          return;
        }
        settled = true;
        window.clearTimeout(timer);
        if (window.mermaid) {
          resolve(window.mermaid);
        } else {
          reject(new Error('Mermaid 脚本加载后未注册全局对象'));
        }
      };
      script.onerror = function () {
        if (settled) {
          return;
        }
        settled = true;
        window.clearTimeout(timer);
        script.remove();
        loadFrom(index + 1).then(resolve, reject);
      };
      document.head.appendChild(script);
    });
  }

  function loadMermaid() {
    if (!loadPromise) {
      loadPromise = loadFrom(0).catch(function (err) {
        loadPromise = null;
        throw err;
      });
    }
    return loadPromise;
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
      return mermaid.run({ nodes: pending }).then(function () {
        pending.forEach(function (el) {
          el.classList.remove('mermaid-fallback');
        });
      });
    }).catch(function () {
      /* 仅当代码块确实没有渲染出图表时才标记为降级源码显示 */
      blocks.forEach(function (el) {
        if (!el.querySelector('svg')) {
          el.classList.add('mermaid-fallback');
        }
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