/* 搜索增强（个人实践新增：搜索功能完善模块）
 * 1. 中文查询改写：本站索引已由 docs/hooks.py 把中文按单字编码为 u<十六进制码点> 词元，
 *    这里在查询进入 Web Worker 前把中文词拆成单字 AND 查询（“演示” -> “+u6f14 +u793a”），
 *    解决 MkDocs 内置搜索（Lunr）默认 trimmer 会丢弃中文、无法检索中文的问题；
 * 2. 结果高亮：在搜索结果页把命中的关键词用 <mark> 标出；
 * 3. 结果展示：标题与摘要优先展示页面标题/标签命中项（由索引中的 tags 字段提供）。
 */
(function () {
  'use strict';

  var CJK_CHAR = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;

  /* 与 docs/hooks.py 中 _segment_cjk 保持一致的中文单字编码规则 */
  function encodeCjkChar(ch) {
    var hex = ch.codePointAt(0).toString(16);
    while (hex.length < 4) {
      hex = '0' + hex;
    }
    return 'u' + hex;
  }

  /* 把查询串改写为 Lunr 可检索的形式：中文单字使用 + 前缀（AND 语义），英文/数字保持原样 */
  function rewriteQuery(query) {
    if (!CJK_CHAR.test(query)) {
      return query;
    }
    var terms = [];
    var re = /([\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff])|([A-Za-z0-9_]+)/g;
    var m;
    while ((m = re.exec(query)) !== null) {
      if (m[1]) {
        terms.push('+' + encodeCjkChar(m[1]));
      } else if (m[2]) {
        terms.push(m[2]);
      }
    }
    return terms.length ? terms.join(' ') : query;
  }

  /* 在 search/main.js 创建 Worker 之前包装 Worker，从而拦截查询语句 */
  if (window.Worker) {
    var NativeWorker = window.Worker;
    var WrappedWorker = function (url, options) {
      var worker = options ? new NativeWorker(url, options) : new NativeWorker(url);
      var nativePostMessage = worker.postMessage.bind(worker);
      worker.postMessage = function (message) {
        if (message && typeof message.query === 'string') {
          var copy = {};
          for (var key in message) {
            if (Object.prototype.hasOwnProperty.call(message, key)) {
              copy[key] = message[key];
            }
          }
          copy.query = rewriteQuery(message.query);
          return nativePostMessage(copy);
        }
        return nativePostMessage(message);
      };
      return worker;
    };
    WrappedWorker.prototype = NativeWorker.prototype;
    window.Worker = WrappedWorker;
  }

  /* 从查询串提取用于高亮的词元：中文按单字连续片段 + 英文单词 */
  function extractTerms(query) {
    var terms = [];
    var cjkRuns = query.match(/[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]+/g) || [];
    cjkRuns.forEach(function (run) {
      if (run.length >= 2) {
        for (var i = 0; i < run.length - 1; i++) {
          terms.push(run.slice(i, i + 2));
        }
      }
      terms.push(run);
    });
    (query.match(/[A-Za-z0-9_]+/g) || []).forEach(function (word) {
      if (word.length >= 2) {
        terms.push(word);
      }
    });
    /* 长词优先，避免短词先匹配导致高亮碎片化 */
    terms.sort(function (a, b) { return b.length - a.length; });
    var seen = {};
    return terms.filter(function (term) {
      var lower = term.toLowerCase();
      if (seen[lower]) {
        return false;
      }
      seen[lower] = true;
      return true;
    });
  }

  function escapeRegExp(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  /* 清理摘要中追加的“单字编码检索文本”（u6f14 形式），只向读者展示正常中文原文 */
  function cleanSummary(root) {
    if (!root) {
      return;
    }
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    var nodes = [];
    var node;
    while ((node = walker.nextNode())) {
      if (node.parentNode && node.parentNode.closest && node.parentNode.closest('mark.search-hit')) {
        continue;
      }
      if (node.nodeValue && /\su[0-9a-f]{1,4}(?=\s|$)/.test(node.nodeValue)) {
        nodes.push(node);
      }
    }
    nodes.forEach(function (textNode) {
      var cleaned = textNode.nodeValue
        .replace(/\s+u[0-9a-f]{1,4}(?=\s|$)/g, ' ')
        .replace(/\s{2,}/g, ' ');
      textNode.nodeValue = cleaned;
    });
  }

  /* 仅遍历文本节点并在其中插入 <mark>，不破坏链接等结构；已高亮节点跳过，避免嵌套标记 */
  function highlightElement(root, terms) {
    if (!root || !terms.length) {
      return;
    }
    var pattern = new RegExp('(' + terms.map(escapeRegExp).join('|') + ')', 'gi');
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    var nodes = [];
    var node;
    while ((node = walker.nextNode())) {
      if (node.parentNode && node.parentNode.closest && node.parentNode.closest('mark.search-hit')) {
        continue;
      }
      if (node.nodeValue && pattern.test(node.nodeValue)) {
        nodes.push(node);
      }
      pattern.lastIndex = 0;
    }
    nodes.forEach(function (textNode) {
      var text = textNode.nodeValue;
      pattern.lastIndex = 0;
      var fragment = document.createDocumentFragment();
      var lastIndex = 0;
      var match;
      while ((match = pattern.exec(text)) !== null) {
        if (match.index > lastIndex) {
          fragment.appendChild(document.createTextNode(text.slice(lastIndex, match.index)));
        }
        var mark = document.createElement('mark');
        mark.className = 'search-hit';
        mark.textContent = match[0];
        fragment.appendChild(mark);
        lastIndex = match.index + match[0].length;
        if (match[0].length === 0) {
          pattern.lastIndex += 1;
        }
      }
      if (lastIndex < text.length) {
        fragment.appendChild(document.createTextNode(text.slice(lastIndex)));
      }
      if (fragment.childNodes.length) {
        textNode.parentNode.replaceChild(fragment, textNode);
      }
    });
  }

  function enhanceResults() {
    var box = document.getElementById('mkdocs-search-results');
    if (!box) {
      return;
    }
    var input = document.getElementById('mkdocs-search-query');
    if (!input) {
      return;
    }
    var pending = null;
    var observer = null;
    function apply() {
      var query = (input.value || '').trim();
      if (query.length < 2) {
        return;
      }
      var terms = extractTerms(query);
      var articles = box.querySelectorAll('article');
      if (observer) {
        observer.disconnect();
      }
      try {
        Array.prototype.forEach.call(articles, function (article) {
          var title = article.querySelector('h3');
          var summary = article.querySelector('p');
          /* 仅对仍含未高亮文本的节点执行一次清洗与高亮 */
          cleanSummary(summary);
          highlightElement(title, terms);
          highlightElement(summary, terms);
        });
      } finally {
        if (observer) {
          observer.observe(box, { childList: true, subtree: true });
        }
      }
    }
    if (window.MutationObserver) {
      observer = new MutationObserver(function () {
        if (pending) {
          clearTimeout(pending);
        }
        pending = setTimeout(apply, 30);
      });
      observer.observe(box, { childList: true, subtree: true });
    }
  }

  function init() {
    enhanceResults();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();