/* AI 阅读助手站点配置（个人实践新增：AI 阅读助手模块）
 * 本文件随站点公开提交，禁止写入任何 API 密钥。
 * 使用方式：填入兼容 OpenAI Chat Completions 协议的接口地址与模型名，
 * API Key 由用户在页面右侧面板的“设置”中填写，仅保存在浏览器 localStorage。
 */
window.MKDOCS_AI_CONFIG = {
  enabled: true,       // 是否展示 AI 阅读助手入口
  apiBase: '',         // 例如：https://api.openai.com/v1 或自建代理地址
  model: '',           // 例如：gpt-4o-mini
  timeoutMs: 5000      // 单次请求超时时间（毫秒），超时后降级
};