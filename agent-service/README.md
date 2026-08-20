# agent-service-workbuddy

通用 Agent 运行服务：加载 Agent / Skill，通过 ima 检索知识，并调用 OpenAI Chat Completions 兼容大模型。

## 职责边界

本服务负责：

- Agent 定义与注册
- Skill 包加载与确定性 Skill 执行
- ima OpenAPI 知识检索
- OpenAI 兼容模型调用
- 内部 `/v1/runs` API（需内部令牌）

本服务不负责：

- 页面、注册登录、Cookie
- 用户 / 租户 / 应用数据
- 学习记录持久化、产品词库、出题判分

产品层请使用相邻项目 `english-web-workbuddy`（默认 `127.0.0.1:3100`）。

## 启动

```powershell
cd D:\personProject\agent-service-workbuddy
# 从 .env.example 复制为本机 .env，自行填写密钥（不要提交 .env）
Copy-Item .env.example .env
npm start
```

默认只监听 `127.0.0.1:3200`。

健康检查：`http://127.0.0.1:3200/health`

## 安全

- 真实密钥只写在本机 `.env`，不进源码、README、测试或日志
- 浏览器不得直接访问本服务或持有内部令牌 / ima / 模型密钥
- 知识检索只使用 ima，不提供本地知识 Provider

## 开发说明

第一版使用 Node.js 内置 `http`，无 Express / dotenv / OpenAI SDK 等第三方运行时依赖。
