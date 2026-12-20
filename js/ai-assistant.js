/* AI 阅读助手（个人实践新增：AI 阅读助手模块）
 * 功能：
 *   1. 页面自动摘要：点击“生成摘要”后才请求，不自动发起；
 *   2. 站内问答：基于当前页面内容回答读者问题，分点呈现；
 *   3. 右侧面板交互，默认 30 秒超时，失败时友好提示并降级为本地摘要，不阻断阅读；
 *   4. 界面固定标注“AI 生成内容仅供参考”；
 *   5. API 密钥仅保存在浏览器 localStorage，不写入仓库与站点文件。
 */
(function () {
  'use strict';

  var STORAGE_KEY = 'mkdocs-ai-settings';
  var config = window.MKDOCS_AI_CONFIG || {};
  if (config.enabled === false) {
    return;
  }

  var TIMEOUT_MS = Number(config.timeoutMs) > 0 ? Number(config.timeoutMs) : 20000;

  /* ------------------------------ 工具函数 ------------------------------ */

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (key) {
        if (key === 'text') {
          node.textContent = attrs[key];
        } else if (key === 'className') {
          node.className = attrs[key];
        } else if (key === 'type' || key === 'placeholder' || key === 'value' || key === 'id' || key === 'ariaLabel') {
          if (key === 'ariaLabel') {
            node.setAttribute('aria-label', attrs[key]);
          } else {
            node.setAttribute(key, attrs[key]);
          }
        } else {
          node.setAttribute(key, attrs[key]);
        }
      });
    }
    (children || []).forEach(function (child) {
      if (child == null) {
        return;
      }
      node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
    });
    return node;
  }

  function loadStoredSettings() {
    try {
      return JSON.parse(window.localStorage.getItem(STORAGE_KEY) || '{}') || {};
    } catch (err) {
      return {};
    }
  }

  function saveStoredSettings(settings) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch (err) {
      /* 浏览器禁用 localStorage 时忽略，仅本次会话生效 */
    }
  }

  function getSettings() {
    var stored = loadStoredSettings();
    var apiBase = String(stored.apiBase || config.apiBase || '').trim().replace(/\/+$/, '');
    var model = String(stored.model || config.model || '').trim();
    var apiKey = String(stored.apiKey || '').trim();
    return {
      apiBase: apiBase,
      model: model,
      apiKey: apiKey,
      ready: !!(apiBase && model)
    };
  }

  function getContentRoot() {
    return document.querySelector('.rst-content') ||
      document.querySelector('div[role="main"]') ||
      document.querySelector('article') ||
      document.querySelector('main') ||
      document.body;
  }

  function getPageTitle() {
    var root = getContentRoot();
    var h1 = root.querySelector('h1');
    if (h1) {
      var clone = h1.cloneNode(true);
      var links = clone.querySelectorAll('.headerlink');
      Array.prototype.forEach.call(links, function (link) { link.remove(); });
      var text = clone.textContent.trim();
      if (text) {
        return text;
      }
    }
    return document.title || '当前页面';
  }

  /* 提取页面可见正文，供摘要/AI 问答使用（跳过标签栏、数学公式源码块、导航等） */
  function extractPageText(limit) {
    var root = getContentRoot();
    var parts = [];
    var nodes = root.querySelectorAll('h1, h2, h3, p, li');
    for (var i = 0; i < nodes.length && parts.length < 120; i++) {
      var node = nodes[i];
      if (node.closest('.page-tags, .ai-assistant-panel, nav, .toctree-wrapper, .wy-nav-side, .admonition-title')) {
        continue;
      }
      if (node.tagName.toLowerCase() === 'li' && node.querySelector('p, ul, ol')) {
        continue;
      }
      var text = node.textContent.replace(/\s+/g, ' ').trim();
      if (!text) {
        continue;
      }
      if (node.tagName.toLowerCase() === 'h2' || node.tagName.toLowerCase() === 'h3') {
        parts.push('## ' + text);
      } else {
        parts.push(text);
      }
    }
    var joined = parts.join('\n');
    if (limit && joined.length > limit) {
      joined = joined.slice(0, limit) + '\n……';
    }
    return joined;
  }

  /* 离线降级摘要：从标题、首段与小节标题抽取要点 */
  function buildLocalSummary() {
    var root = getContentRoot();
    var bullets = [];
    bullets.push('本页标题：' + getPageTitle() + '。');

    var firstParagraph = null;
    var paragraphs = root.querySelectorAll('p');
    for (var i = 0; i < paragraphs.length; i++) {
      var p = paragraphs[i];
      if (p.closest('.page-tags, .ai-assistant-panel, nav, .admonition-title')) {
        continue;
      }
      var text = p.textContent.replace(/\s+/g, ' ').trim();
      if (text.length >= 12) {
        firstParagraph = text;
        break;
      }
    }
    if (firstParagraph) {
      bullets.push('内容概述：' + firstParagraph.slice(0, 90) + (firstParagraph.length > 90 ? '……' : ''));
    }

    var headings = root.querySelectorAll('h2, h3');
    var headingTexts = [];
    for (var j = 0; j < headings.length && headingTexts.length < 5; j++) {
      var clone = headings[j].cloneNode(true);
      Array.prototype.forEach.call(clone.querySelectorAll('.headerlink'), function (link) { link.remove(); });
      var heading = clone.textContent.replace(/\s+/g, ' ').trim();
      if (heading) {
        headingTexts.push(heading);
      }
    }
    if (headingTexts.length) {
      bullets.push('主要小节：' + headingTexts.join('；') + '。');
    }

    bullets.push('提示：当前为本地离线摘要，配置 AI 接口后可获得更完整的内容概括。');
    return bullets;
  }

  /* 渲染要点列表：AI 返回的 Markdown 列表或文字行转为 <ul><li>，全部使用 textContent 防注入 */
  function renderBullets(container, content) {
    var rawLines = Array.isArray(content)
      ? content.map(function (item) { return String(item); })
      : String(content || '').replace(/\r/g, '').split('\n');
    var lines = rawLines
      .map(function (line) {
        return line.replace(/^\s*(?:[-*•]|\d+[.、)])\s*/, '').replace(/\*\*/g, '').trim();
      })
      .filter(function (line) { return line.length > 0; });

    if (lines.length <= 1) {
      container.appendChild(el('p', { text: lines[0] || '暂无内容' }));
      return;
    }

    var ul = el('ul', { className: 'ai-bullets' });
    lines.forEach(function (line) {
      ul.appendChild(el('li', { text: line }));
    });
    container.appendChild(ul);
  }

  /* 调用兼容 OpenAI Chat Completions 的接口，带超时控制 */
  function requestAI(messages, settings) {
    return new Promise(function (resolve, reject) {
      if (!window.fetch || !window.AbortController) {
        reject(new Error('当前浏览器不支持流式请求接口'));
        return;
      }
      var controller = new AbortController();
      var timer = window.setTimeout(function () {
        controller.abort();
      }, TIMEOUT_MS);

      var headers = { 'Content-Type': 'application/json' };
      if (settings.apiKey) {
        headers.Authorization = 'Bearer ' + settings.apiKey;
      }

      window.fetch(settings.apiBase + '/chat/completions', {
        method: 'POST',
        headers: headers,
        body: JSON.stringify({
          model: settings.model,
          messages: messages,
          temperature: 0.3,
          stream: false
        }),
        signal: controller.signal
      }).then(function (response) {
        window.clearTimeout(timer);
        if (!response.ok) {
          throw new Error('服务返回 HTTP ' + response.status);
        }
        return response.json();
      }).then(function (data) {
        var content = data && data.choices && data.choices[0] &&
          data.choices[0].message && data.choices[0].message.content;
        if (!content) {
          throw new Error('AI 返回内容为空');
        }
        resolve(content);
      }).catch(function (err) {
        window.clearTimeout(timer);
        if (err && err.name === 'AbortError') {
          reject(new Error('AI 响应超过 ' + Math.round(TIMEOUT_MS / 1000) + ' 秒，已超时'));
        } else {
          reject(err instanceof Error ? err : new Error('网络请求失败'));
        }
      });
    });
  }

  /* ------------------------------ 面板构建 ------------------------------ */

  var panel, toggleBtn, summaryBox, answerBox, statusText, questionInput, askBtn, summaryBtn;
  var settingsForm, apiBaseInput, modelInput, apiKeyInput;

  function setStatus(text, isError) {
    statusText.textContent = text || '';
    statusText.className = 'ai-status' + (isError ? ' ai-status-error' : '');
  }

  function setBusy(busy) {
    summaryBtn.disabled = busy;
    askBtn.disabled = busy;
  }

  function generateSummary() {
    if (summaryBox.dataset.loading === '1') {
      return;
    }
    summaryBox.dataset.loading = '1';
    summaryBox.textContent = '';
    var settings = getSettings();

    if (!settings.ready) {
      renderBullets(summaryBox, buildLocalSummary());
      setStatus('尚未配置 AI 接口，已使用本地离线摘要。');
      summaryBox.dataset.loading = '0';
      return;
    }

    setBusy(true);
    setStatus('正在生成页面摘要…');
    summaryBox.appendChild(el('p', { className: 'ai-loading', text: '正在请求 AI 生成摘要…' }));

    var pageText = extractPageText(6000);
    var messages = [
      {
        role: 'system',
        content: '你是一名严谨的文档阅读助手。请用中文回答，输出 3 到 5 条要点，每条以“- ”开头，简洁准确，只依据提供的页面内容，不要编造。'
      },
      {
        role: 'user',
        content: '请为下面的页面生成摘要，分点列出核心内容：\n\n页面标题：' + getPageTitle() +
          '\n\n页面正文：\n' + pageText
      }
    ];

    requestAI(messages, settings).then(function (content) {
      summaryBox.textContent = '';
      renderBullets(summaryBox, content);
      setStatus('摘要由 AI 生成，仅供参考。');
    }).catch(function (err) {
      summaryBox.textContent = '';
      renderBullets(summaryBox, buildLocalSummary());
      setStatus('AI 服务暂不可用（' + err.message + '），已自动降级为本地摘要，不影响正常阅读。', true);
    }).finally(function () {
      summaryBox.dataset.loading = '0';
      setBusy(false);
    });
  }

  function askQuestion() {
    var question = (questionInput.value || '').trim();
    if (!question) {
      setStatus('请先输入要提问的内容。', true);
      return;
    }
    answerBox.textContent = '';
    var settings = getSettings();

    if (!settings.ready) {
      answerBox.appendChild(el('p', {
        className: 'ai-notice',
        text: 'AI 问答服务尚未配置。站点管理员可按 ai-proxy/README.md 部署代理并在 docs/js/ai-config.js 中填写地址，实现开箱即用；也可在上方“设置”中临时填写接口与密钥（仅保存在本地浏览器）。'
      }));
      setStatus('未配置 AI 接口，已降级为提示信息。');
      return;
    }

    setBusy(true);
    setStatus('AI 正在思考…');
    answerBox.appendChild(el('p', { className: 'ai-loading', text: '正在请求 AI 回答…' }));

    var pageText = extractPageText(6000);
    var messages = [
      {
        role: 'system',
        content: '你是一名严谨的文档阅读助手。请用中文回答，分点呈现，控制在 5 条以内，只依据提供的页面内容作答；若页面内容不足以回答，请明确说明。'
      },
      {
        role: 'user',
        content: '页面标题：' + getPageTitle() + '\n页面正文：\n' + pageText + '\n\n读者问题：' + question
      }
    ];

    requestAI(messages, settings).then(function (content) {
      answerBox.textContent = '';
      renderBullets(answerBox, content);
      setStatus('回答由 AI 生成，仅供参考。');
    }).catch(function (err) {
      answerBox.textContent = '';
      answerBox.appendChild(el('p', {
        className: 'ai-notice',
        text: 'AI 服务暂不可用（' + err.message + '），请稍后重试。你仍可正常阅读本页内容。'
      }));
      setStatus('问答请求失败，已降级为友好提示，不影响阅读。', true);
    }).finally(function () {
      setBusy(false);
    });
  }

  function openPanel() {
    panel.classList.add('open');
    panel.setAttribute('aria-hidden', 'false');
    toggleBtn.setAttribute('aria-expanded', 'true');
  }

  function closePanel() {
    panel.classList.remove('open');
    panel.setAttribute('aria-hidden', 'true');
    toggleBtn.setAttribute('aria-expanded', 'false');
  }

  function buildPanel() {
    summaryBox = el('div', { className: 'ai-result', id: 'ai-summary-result' });
    answerBox = el('div', { className: 'ai-result', id: 'ai-answer-result' });
    statusText = el('p', { className: 'ai-status', id: 'ai-status' });

    summaryBtn = el('button', { className: 'ai-btn ai-btn-primary', type: 'button', text: '生成页面摘要' });
    summaryBtn.addEventListener('click', generateSummary);

    questionInput = el('input', {
      className: 'ai-input',
      type: 'text',
      id: 'ai-question-input',
      placeholder: '基于本页内容提问，例如：本篇讲了什么？'
    });
    questionInput.addEventListener('keydown', function (event) {
      if (event.key === 'Enter') {
        event.preventDefault();
        askQuestion();
      }
    });
    askBtn = el('button', { className: 'ai-btn', type: 'button', text: '提问' });
    askBtn.addEventListener('click', askQuestion);

    /* 设置表单 */
    var stored = loadStoredSettings();
    apiBaseInput = el('input', {
      className: 'ai-input', type: 'text', id: 'ai-api-base',
      placeholder: '接口地址，如 https://xxx.workers.dev 或 https://api.openai.com/v1', value: stored.apiBase || config.apiBase || ''
    });
    modelInput = el('input', {
      className: 'ai-input', type: 'text', id: 'ai-model',
      placeholder: '模型名，如 deepseek-chat', value: stored.model || config.model || ''
    });
    apiKeyInput = el('input', {
      className: 'ai-input', type: 'password', id: 'ai-api-key',
      placeholder: 'API Key（仅保存在本地浏览器）', value: stored.apiKey || ''
    });
    var saveBtn = el('button', { className: 'ai-btn ai-btn-small', type: 'button', text: '保存设置' });
    saveBtn.addEventListener('click', function () {
      saveStoredSettings({
        apiBase: apiBaseInput.value.trim(),
        model: modelInput.value.trim(),
        apiKey: apiKeyInput.value.trim()
      });
      setStatus(getSettings().ready ? 'AI 接口设置已保存在本地浏览器。' : '设置已保存，但接口地址或模型尚未填写完整。');
    });
    var clearBtn = el('button', { className: 'ai-btn ai-btn-small', type: 'button', text: '清除本地配置' });
    clearBtn.addEventListener('click', function () {
      try { window.localStorage.removeItem(STORAGE_KEY); } catch (err) { /* ignore */ }
      apiBaseInput.value = config.apiBase || '';
      modelInput.value = config.model || '';
      apiKeyInput.value = '';
      setStatus('已清除本地保存的 AI 接口配置。');
    });
    settingsForm = el('details', { className: 'ai-settings' }, [
      el('summary', { text: '设置（接口 / 模型 / API Key）' }),
      el('label', { className: 'ai-label', text: '接口地址（兼容 OpenAI Chat Completions）' }),
      apiBaseInput,
      el('label', { className: 'ai-label', text: '模型名称' }),
      modelInput,
      el('label', { className: 'ai-label', text: 'API Key' }),
      apiKeyInput,
      el('div', { className: 'ai-settings-actions' }, [saveBtn, clearBtn]),
      el('p', {
        className: 'ai-settings-note',
        text: '若站点已在 docs/js/ai-config.js 配置代理地址，则无需填写 API Key；此处填写的配置仅覆盖当前浏览器，密钥只保存在本地（localStorage），不会写入仓库或站点文件。'
      })
    ]);

    var header = el('div', { className: 'ai-header' }, [
      el('strong', { text: 'AI 阅读助手' }),
      (function () {
        var close = el('button', { className: 'ai-close', type: 'button', text: '×', ariaLabel: '关闭 AI 阅读助手' });
        close.addEventListener('click', closePanel);
        return close;
      })()
    ]);

    var body = el('div', { className: 'ai-body' }, [
      el('p', { className: 'ai-disclaimer', text: 'AI 生成内容仅供参考，请以页面原文为准。' }),
      el('div', { className: 'ai-actions' }, [summaryBtn]),
      el('div', { className: 'ai-label', text: '页面摘要' }),
      summaryBox,
      el('div', { className: 'ai-label', text: '站内问答' }),
      el('div', { className: 'ai-qa-row' }, [questionInput, askBtn]),
      answerBox,
      statusText,
      settingsForm
    ]);

    panel = el('aside', {
      className: 'ai-assistant-panel',
      id: 'ai-assistant-panel',
      'aria-hidden': 'true',
      'aria-label': 'AI 阅读助手'
    }, [header, body]);

    toggleBtn = el('button', {
      className: 'ai-assistant-toggle',
      id: 'ai-assistant-toggle',
      type: 'button',
      text: 'AI 阅读助手',
      'aria-expanded': 'false'
    });
    toggleBtn.addEventListener('click', function () {
      if (panel.classList.contains('open')) {
        closePanel();
      } else {
        openPanel();
      }
    });

    document.body.appendChild(toggleBtn);
    document.body.appendChild(panel);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', buildPanel);
  } else {
    buildPanel();
  }
})();