# 大学生创新创业中心招新培训网站

零依赖、响应式的单页网站，适合作为大学生创新创业中心招新、训练营介绍和线上报名入口。主要面向 RoboMaster 机甲大师赛及其他科技赛事。

## 已包含

- 招新首页与数据概览
- 机械、硬件、电控、视觉 4 个技术组，以及 1 个非技术性质的宣传组
- 五步招新流程
- 五个组别各八周的培训计划
- 浏览器本地学习进度记录
- 常见问题折叠面板
- 带手机号、邮箱、重复报名校验的报名表
- 隐私政策、跨境数据传输提示和用户同意记录
- RLS/越权安全审计脚本与 CSV 导出审计
- Supabase 邮箱验证码与 Cloudflare Turnstile 人机验证
- 自建 `/admin` 审核后台，支持面试分配、评分、状态管理和 CSV 导出
- 桌面端与移动端自适应布局

## 本地预览

直接双击 `index.html` 即可。也可以在当前目录启动一个静态服务器：

```bash
python3 -m http.server 8000
```

然后访问 `http://localhost:8000`。

## 上线前修改

主要内容、报名日期和联系方式集中在 `app.js` 顶部的 `siteConfig`：

```js
const siteConfig = {
  labName: "大学生创新创业中心",
  season: "2026 招新季",
  applicationPeriodText: "2026 年 9 月 11 日—10 月 1 日",
  deadlineText: "2026 年 10 月 1 日 24:00",
  email: "recruit@example.com",
  groupUrl: "",
  groupText: "点击加入咨询群",
  location: "以群内通知为准",
  recruitmentCycle: "2026-autumn",
  formEndpoint: "",
};
```

建议修改：

1. 将 `labName`、`email`、`groupUrl` 和 `location` 替换为真实信息。
2. 在 `index.html` 中检查招新流程日期，按实际情况调整。
3. 将 `formEndpoint` 配置为接收 `POST application/json` 的接口地址。
4. 如果使用问卷星、飞书表单等外部表单，可将报名按钮直接链接到外部表单，或由中转接口接收本站提交。

未配置 `formEndpoint` 时，表单处于演示模式，报名信息只会保存在当前浏览器的 `localStorage`，不会发送给任何人。正式上线前必须配置真实提交接口。

完整的 Cloudflare Pages + Supabase 发布、导出和防重复方案见 `DEPLOYMENT.md`。仓库已提供：

- `functions/api/submit.js`：服务端格式校验和 Supabase 写入
- `functions/api/admin.js`：管理后台登录校验、权限控制和数据接口
- `admin/`：管理员与面试官使用的审核页面
- `deploy/supabase.sql`：报名表和后台表的完整初始化 SQL
- `deploy/admin.sql`：已有项目增加自建后台时执行的迁移

## 管理后台

部署后访问 `/admin/`。管理员可以筛选报名、勾选候选人导出 CSV、分配面试官、查看评分并修改最终状态；普通面试官只能看到分配给自己的候选人，全职面试官可以查看全部候选人并提交独立评价，联系方式默认脱敏。

后台需要额外配置 Cloudflare Secret：

```text
SUPABASE_SERVICE_ROLE_KEY=你的 Supabase service_role / Secret key
```

该密钥只能在 Cloudflare Worker 服务端使用，绝不能写入前端代码或提交到仓库。首次使用、添加管理员和部署步骤见 `DEPLOYMENT.md`。

## 安全回归测试

运行：

```bash
node tests/worker-security.test.mjs
```

成功输出：

```text
worker security regression tests passed
```

## 文件说明

- `index.html`：页面结构和中文内容
- `privacy.html`：隐私政策与跨境数据传输声明
- `styles.css`：视觉样式与响应式布局
- `app.js`：内容配置、培训数据、进度记录、表单与交互
- `DEPLOYMENT.md`：上线、报名数据导出和下一届复用说明
- `functions/api/submit.js`：Cloudflare Pages 报名提交接口
- `functions/api/admin.js`：管理后台 API
- `admin/index.html`、`admin/admin.js`、`admin/admin.css`：审核后台页面
- `deploy/supabase.sql`：Supabase 数据库结构和权限
- `deploy/admin.sql`：后台角色、面试分配、评价与审计表
- `deploy/security-audit.sql`：RLS 和越权风险审计脚本
- `tests/worker-security.test.mjs`：Worker 身份越权和导出审计回归测试
- `docs/PIA.md`：个人信息保护影响评估草案
- `docs/SECURITY-RUNBOOK.md`：验证码、MFA、删除、CSV 和审计日志运维清单
