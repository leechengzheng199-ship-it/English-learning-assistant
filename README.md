# english-web-workbuddy

英语学习 Web 产品：注册登录、本地词库、学习会话、仪表盘，并通过内部令牌调用 `agent-service-workbuddy`。

## 职责边界

本项目负责：

- 页面、注册登录、Cookie 会话
- tenant / application / user 隔离
- 本地 JSON 业务数据与产品词库
- 出题与服务端判分
- 调用 Agent Service 的内部客户端

本项目不负责：

- Agent Runner / Skill runtime
- ima Provider / 模型调用
- 艾宾浩斯算法实现（只调用 Skill）

相邻服务：`agent-service-workbuddy`（默认 `127.0.0.1:3200`）。

## 启动顺序

1. 先启动 agent-service-workbuddy（3200）——错词 / 进度 / 练习 / 学习教练依赖它
2. 再启动本项目（3100）
3. （可选）前端开发：`npm run dev:frontend` → http://localhost:5173

```powershell
# 终端 1：Agent
cd D:\personProject\agent-service-workbuddy
npm run dev

# 终端 2：Web API
cd D:\personProject\english-web-workbuddy
npm run dev

# 终端 3：前端热更新（可选）
npm run dev:frontend
```

若 Agent 暂时未启动，本服务会对艾宾浩斯复习 Skill 自动走**本地降级**（错词 / 进度 / 练习仍可用）；学习教练会返回本地预览回复。启动 Agent 后即可恢复完整能力。

访问：http://127.0.0.1:3100 或前端 http://localhost:5173

## 安全

- 浏览器只能访问本服务 `/api/*`，不能持有内部令牌或 ima/模型密钥
- `.env` 与 `data/local-db.json` 不进版本库
- 第一版本地 JSON 不支持多进程并发写

## Agent 对话

第一版学习教练对话可主要保存在浏览器内存；服务端可持久化 conversations/messages，以实际实现为准。
