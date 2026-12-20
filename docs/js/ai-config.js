/* AI 阅读助手站点配置（个人实践新增：AI 阅读助手模块）
 * 本文件随站点公开提交，禁止写入任何 API 密钥。
 *
 * 开箱即用配置（推荐）：
 *   按项目 ai-proxy/README.md 部署 Cloudflare Worker 代理后，把下面 apiBase 填为
 *   Worker 地址（例如 https://mkdocs-ai-proxy.<你的子域>.workers.dev，末尾不要带 /chat/completions）。
 *   密钥保存在 Worker 服务端环境变量中，读者打开页面即可直接使用摘要与问答。
 *
 * 临时使用：
 *   保持 apiBase 为空时，可在页面右侧面板“设置”中临时填写兼容 OpenAI 的接口地址、模型与
 *   API Key，密钥仅保存在当前浏览器 localStorage。
 */
window.MKDOCS_AI_CONFIG = {
  enabled: true,          // 是否展示 AI 阅读助手入口
  apiBase: 'https://oyr-mkdocs-ai.netlify.app', // Netlify Function 代理（国内网络可直连；内部已配置 Cloudflare Worker 兜底/DeepSeek）
  model: 'deepseek-chat', // DeepSeek 对话模型
  timeoutMs: 30000        // 单次请求超时时间（毫秒），真实大模型响应可能超过 5 秒
};