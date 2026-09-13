# 上线与报名数据处理指南

本项目使用 **Cloudflare Pages + Supabase**。Cloudflare 负责发布网站，Supabase 负责保存报名信息，`functions/api/submit.js` 负责服务端校验和写入数据库。

这套方案适合本次招新使用约两个月，也适合下一届再次启用。每一届用不同的 `cycle` 标识，不需要重新建表。

## 一、确认 Supabase 数据库

你已经执行过一次 `deploy/supabase.sql`，出现下面提示是正确的：

```text
Success. No rows returned
```

因为创建表、索引和权限不会返回数据行。

如果 `applications` 表已经创建过，还需要在 Supabase SQL Editor 中执行一次：

```text
deploy/migrate-2026-09-10.sql
deploy/admin.sql
```

这个迁移会把 ID 从可能因失败提交跳号的 `bigint identity` 改为 UUID，并同步新的机械、硬件、电控、视觉、宣传分组。
`deploy/admin.sql` 会创建自建 `/admin` 后台需要的角色、面试分配、评价和审计表。

### 1. 确认报名表存在

在 Supabase 左侧打开：

```text
Table Editor → public → applications
```

`applications` 表中应该包含这些字段：

```text
id
cycle
name
phone
email
grade
track
second_track
accept_adjustment
hours
status
message
source
ip
user_agent
created_at
```

如果看不到，刷新浏览器，然后确认左侧 Schema 选择的是 `public`。

也可以在 `SQL Editor` 中执行下面的查询确认字段：

```sql
select column_name, data_type
from information_schema.columns
where table_schema = 'public'
  and table_name = 'applications'
order by ordinal_position;
```

这次应该会返回 18 行数据。

### 2. 确认数据库约束

可以在 SQL Editor 中确认唯一约束：

```sql
select conname, pg_get_constraintdef(oid)
from pg_constraint
where conrelid = 'public.applications'::regclass
order by conname;
```

应当能看到：

```text
applications_cycle_phone_unique
applications_cycle_email_unique
```

这两个约束分别阻止同一届招新出现重复手机号和重复邮箱。

### 3. 获取 Supabase 参数

在 Supabase 左侧进入：

```text
Project Settings → API
```

找到并复制：

```text
Project URL
anon public key
service_role key
```

新版控制台可能将它显示为：

```text
Publishable key
Secret key
```

`anon public key` 可以使用新版 Publishable key；`service_role` 可以使用新版 Secret key。

**安全要求：`service_role` 只能放进 Cloudflare 环境变量，绝对不要写入网页代码、GitHub、聊天记录或发给面试官。**后台的所有数据库请求都由 Cloudflare Worker 在服务端完成，浏览器不会接触这个密钥。建议把 Supabase 控制台的 `service_role` 单独保存为密码。

后面在 Cloudflare 中填写时，环境变量名称统一使用：

```text
SUPABASE_URL
SUPABASE_ANON_KEY
SUPABASE_SERVICE_ROLE_KEY
```

### 4. 初始化后台工作人员

在 Supabase SQL Editor 中执行：

```text
deploy/admin.sql
```

然后把下面这段 SQL 里的邮箱和名字改成你自己的，再执行一次：

```sql
insert into public.staff_profiles (email, display_name, role)
values ('you@example.com', '你的名字', 'admin')
on conflict (email) do update
set display_name = excluded.display_name,
    role = 'admin',
    active = true;
```

这个邮箱就是第一个后台管理员。保存后，再执行一次：

```sql
select email, display_name, role, active
from public.staff_profiles;
```

应该能看到刚才添加的管理员。之后其他管理员和面试官可以直接在 `/admin` 的“工作人员”页面添加。

## 二、修改网站接口配置

打开：

```text
/home/xch/桌面/lab-recruitment-site/app.js
```

找到文件最上面的：

```js
formEndpoint: "",
```

改成：

```js
formEndpoint: "/api/submit",
```

保存文件。

现在的报名流程是：

```text
网站表单
→ /api/submit
→ functions/api/submit.js
→ 服务端校验
→ Supabase applications 表
```

## 三、配置邮箱验证码和人机验证

报名邮箱验证码使用 Supabase Auth。进入 Supabase Dashboard：

```text
Authentication
→ Email Templates
→ Magic Link
```

模板中必须包含六位验证码变量：

```html
<h2>大学生创新创业中心报名验证码</h2>
<p>你的验证码是：{{ .Token }}</p>
<p>验证码用于本次报名，请勿转发给他人。</p>
```

默认 Supabase 邮件服务限制较多，只适合测试。正式招新建议在：

```text
Authentication → SMTP Settings
```

配置腾讯云邮件推送、阿里云邮件推送、Resend 或 SendGrid。

然后添加以下 Cloudflare Worker 运行时变量：

```text
EMAIL_OTP_ENABLED=true
TURNSTILE_SITE_KEY=你的 Turnstile Site Key
TURNSTILE_SECRET_KEY=你的 Turnstile Secret Key
```

开启后的流程：

```text
填写邮箱
→ 完成 Turnstile 人机验证
→ 获取邮箱验证码
→ 输入 6 位验证码
→ 验证邮箱
→ 提交报名
```

Worker 会向 Supabase Auth 再次验证临时令牌，并确保已验证邮箱与报名邮箱完全一致。

## 四、把代码上传到 GitHub

### 方法一：使用 Git 命令

打开终端，执行：

```bash
cd /home/xch/桌面/lab-recruitment-site
git init
git add .
git commit -m "lab recruitment site"
git branch -M main
```

然后在 GitHub 新建一个空仓库，不要勾选自动创建 README。

GitHub 会给你一个仓库地址，例如：

```text
https://github.com/你的用户名/lab-recruitment.git
```

继续执行：

```bash
git remote add origin https://github.com/你的用户名/lab-recruitment.git
git push -u origin main
```

如果提示没有 Git 账号权限，按提示使用 GitHub 网页登录或配置访问令牌。

### 方法二：网页上传

1. 在 GitHub 新建空仓库。
2. 点击 `Add file` → `Upload files`。
3. 打开 `/home/xch/桌面/lab-recruitment-site`。
4. 上传文件夹里面的内容，不要把外层 `lab-recruitment-site` 文件夹再套一层。
5. 确认仓库根目录能直接看到：
   - `index.html`
   - `styles.css`
   - `app.js`
   - `functions` 文件夹
   - `deploy` 文件夹

`functions/api/submit.js` 必须在仓库根目录的 `functions` 文件夹中，否则 Cloudflare 无法识别 `/api/submit`。

## 五、使用 Cloudflare Pages 发布

1. 访问 `https://dash.cloudflare.com/`。
2. 登录或注册账户。
3. 打开 `Workers & Pages`。
4. 点击 `Create application`。
5. 选择 `Pages`。
6. 选择 `Connect to Git`。
7. 授权 Cloudflare 访问 GitHub。
8. 选择刚才创建的仓库。
9. 构建设置填写：

```text
Project name: lab-recruitment
Production branch: zhaoxin
Framework preset: None
Build command: exit 0
Build output directory: .
```

10. 点击 `Save and Deploy`。

部署完成后会得到类似下面的网址：

```text
https://lab-recruitment.pages.dev
```

不需要立刻购买域名，这两个月直接使用 `pages.dev` 地址即可。

## 六、配置 Cloudflare 环境变量

部署完成后进入 Cloudflare Pages 项目：

```text
Settings → Variables and Secrets
```

添加以下生产环境变量：

```text
SUPABASE_URL=https://你的项目.supabase.co
SUPABASE_ANON_KEY=你的 anon public key 或 Publishable key
SUPABASE_SERVICE_ROLE_KEY=你的 service_role key 或 Secret key
RECRUITMENT_CYCLE=test-2026
```

第一次部署先用 `test-2026` 测试，不要直接写正式周期。

`SUPABASE_SERVICE_ROLE_KEY` 必须添加为 Cloudflare 的加密 Secret，不能写成普通变量供浏览器读取。

添加完成后，进入：

```text
Deployments → 最新部署 → Retry deployment
```

或修改一次代码重新部署，使环境变量生效。

## 七、测试报名流程

打开 Cloudflare 给你的 `pages.dev` 地址，依次测试下面的情况。

### 1. 正常提交

使用测试信息：

```text
姓名：测试同学
手机号：13800138000
邮箱：test@example.com
年级：大一
方向：电控组
每天时间：6-10 小时
```

点击提交后，应看到：

```text
报名申请已提交
```

打开 Supabase：

```text
Table Editor → applications
```

筛选：

```text
cycle = test-2026
```

应该能看到刚才的测试记录。

### 2. 测试重复报名

用相同的手机号，换一个邮箱再次提交：

```text
手机号：13800138000
邮箱：another@example.com
```

网站应该提示：

```text
请勿重复报名
```

再用不同手机号、相同邮箱测试一次，也应被拒绝。

### 3. 测试错误手机号

提交下面这些号码，应被前端或服务端拒绝：

```text
12800138000
1380013800
138001380000
```

合法示例只有：

```text
13800138000
19912345678
```

### 4. 测试错误邮箱

下面这些邮箱应被拒绝：

```text
bad@
bad.com
student@example
```

合法示例：

```text
student@example.com
student+lab@example.edu.cn
```

### 5. 删除测试数据

确认流程正常后，在 SQL Editor 执行：

```sql
delete from public.applications
where cycle = 'test-2026';
```

然后把 Cloudflare 环境变量改成正式周期：

```text
RECRUITMENT_CYCLE=2026-autumn
```

再次重新部署。之后提交的数据都会带上 `2026-autumn`。

## 八、使用自建管理后台

部署完成后打开：

```text
https://你的域名/admin/
```

管理员和面试官都使用已经添加到 `staff_profiles` 的邮箱接收验证码，不需要密码，也不需要访问 Supabase Table Editor。

### 管理员可以做什么

- 按姓名、邮箱、手机号、方向和状态筛选候选人
- 查看完整报名信息和报名陈述
- 给一个候选人分配一名或多名面试官
- 修改最终状态：`已提交`、`审核中`、`进入沟通`、`已通过`、`候补`、`未通过`
- 查看所有面试评分和评语
- 添加、停用其他管理员或面试官
- 勾选候选人后，仅导出所选人员在当前招新周期的 CSV

### 全职面试官可以做什么

- 查看全部候选人的报名档案
- 不需要管理员预先分配，即可对任意候选人提交评价
- 手机号和邮箱自动脱敏
- 不能修改最终报名状态，也不能管理工作人员

### 普通面试官可以做什么

- 只看到分配给自己的候选人
- 手机号和邮箱自动脱敏
- 对技术基础、项目经历、解决问题、沟通表达、积极性、综合评价进行 1–5 分评分
- 填写推荐结论和面试评语
- 先保存草稿，确认后正式提交；正式提交后不能自行修改

面试官只提交评价，不直接修改最终报名状态。最终状态由管理员决定，所有状态变化和分配变化都会写入 `application_events`，方便后续追查。

多名全职面试官或普通面试官可以分别评价同一名候选人，每人的评价单独保存在 `interview_reviews` 中，不会互相覆盖。同一名面试官对同一名候选人只保留一份自己的评价。

### 修改最终状态

登录 `/admin`，打开候选人详情，在“最终报名状态”中选择状态并填写可选备注，然后点击“更新状态”。报名者重新验证邮箱后，网站表单中会显示更新后的状态。

### 添加面试官

管理员进入 `/admin` 的“工作人员”页面，填写对方邮箱、显示名称和角色：

普通面试官：

```text
邮箱：interviewer@example.com
角色：面试官
```

全职面试官：

```text
邮箱：full-interviewer@example.com
角色：全职面试官
```

保存后通知对方打开 `/admin`，用同一个邮箱获取验证码即可登录。工作人员第一次登录时，系统会在 Supabase Auth 中自动创建对应账号。

普通面试官只能看到管理员分配给自己的候选人；全职面试官无需分配即可查看并评价全部候选人。

### 直接从 Supabase 查看与恢复

日常审核不再需要打开 Supabase。出现故障或需要核对原始数据时，仍可在：

```text
Table Editor → applications
```

筛选 `cycle = 2026-autumn`。后台相关表包括：

```text
staff_profiles
interview_assignments
interview_reviews
application_events
```

不要直接公开报名表，也不要把 Supabase Dashboard 账号、`service_role` 或 Secret key 发给面试官。面试官只能使用 `/admin`。

## 九、隐私与数据安全

报名页已加入跨境数据处理提示，并强制用户阅读和同意：

```text
privacy.html
```

系统将隐私处理同意和跨境数据传输同意拆为两个独立选项，并分别记录：

```text
privacy_consent_version
privacy_consent_at
cross_border_consent_version
cross_border_consent_at
```

管理员可以在候选人详情中看到用户同意声明的版本和授权时间。未同意声明的请求会被 Worker 拒绝。

本网站涉及境外云服务、邮件服务和跨境数据传输。正式的隐私声明已经放在 `privacy.html`，上线前应由中心负责人根据学校政策和实际服务商再次审核，但不要删除必要的跨境处理提示和两次独立同意步骤。

配套文档：

```text
docs/PIA.md
docs/SECURITY-RUNBOOK.md
```

### 安全审计与权限测试

数据库级 RLS 和越权测试脚本位于：

```text
deploy/security-audit.sql
```

脚本会检查：

- 所有业务表是否开启 RLS
- `anon` 是否能够读取敏感表
- 普通 `authenticated` 用户是否能够读取工作人员、分配和评价表
- 普通用户是否能够修改报名状态
- 用户是否只能读取自己的报名记录
- 用户是否不能修改他人的报名记录

脚本在事务中运行并自动回滚，不会保留测试数据。成功时应返回：

```text
security audit passed
```

Cloudflare 后台接口另有模拟多身份权限测试，已验证匿名用户、管理员、普通面试官和全职面试官的数据边界。运行：

```bash
node tests/worker-security.test.mjs
```

成功输出：

```text
worker security regression tests passed
```

### 邮件验证码限流

进入 Supabase：

```text
Authentication → Rate Limits
```

确认以下限制：

- 邮箱验证码有效期设为 5～10 分钟
- 同一邮箱发送频率至少间隔 60 秒
- 邮件发送总数按报名峰值设置
- Token 验证失败次数受 Supabase Auth 限制
- 不要关闭邮箱 OTP 的过期保护

### MFA

`/admin/` 后台采用邮箱一次性验证码登录，不需要密码；每次登录都需要重新获取验证码。这属于“持有邮箱账号”的验证因素。

生产环境仍建议开启：

- Cloudflare 管理员账号 MFA
- Supabase 组织管理员账号 MFA
- 用于收信的 QQ 邮箱或企业邮箱二次验证
- 平台级恢复码和登录提醒

如果学校要求应用内 TOTP，可再为管理员增加独立的 TOTP 二次验证。

### CSV 导出审计

只有管理员角色可以导出。每次导出会写入：

```text
admin_audit_logs
```

记录导出人、招新周期、目标候选人 ID 和导出时间。审计写入失败时不会返回 CSV 文件。

### 敏感信息处理

报名陈述会在前端和后端检查明显敏感信息，发现身份证号、银行卡号、医疗记录等会拒绝提交。不要将志愿者或工作人员需要的信息放入自由文本。

报名表不再保存原始 IP 和浏览器标识。迁移脚本会清除历史报名数据中的这些字段，但 Cloudflare 和 Supabase 仍可能在短期安全日志中处理访问信息。

## 十、本次招新时间

网站当前报名时间已经设置为：

```text
2026 年 9 月 11 日至 2026 年 10 月 1 日
```

正式上线前请确认页面中的顶部公告、报名卡和流程时间均为正确版本。

## 十一、两个月后再次启用

不要删除 Cloudflare Pages 和 Supabase 项目。

下一届只需要：

1. 将 `RECRUITMENT_CYCLE` 改成新的标识，例如：

```text
RECRUITMENT_CYCLE=2027-autumn
```

2. 修改网站中的报名时间。
3. 修改 `app.js` 里的 `applicationPeriodText` 和 `deadlineText`。
4. 重新部署 Cloudflare Pages。
5. 继续使用同一张 `applications` 表。

同一手机号可以在不同 `cycle` 中再次报名，不会和旧一届冲突。

如果 Supabase 免费项目因长期无访问被暂停，可以在 Supabase 控制台手动恢复，历史数据通常会保留。

## 十二、常见问题

### 页面提示 404

检查仓库根目录是否存在：

```text
functions/api/submit.js
```

同时确认 `app.js` 中配置的是：

```js
formEndpoint: "/api/submit",
```

### 页面提示 500 或 server_not_configured

通常是 Cloudflare 环境变量没有配置，或者添加变量后还没有重新部署。

检查：

```text
SUPABASE_URL
SUPABASE_ANON_KEY
SUPABASE_SERVICE_ROLE_KEY
RECRUITMENT_CYCLE
```

其中 `SUPABASE_SERVICE_ROLE_KEY` 只影响 `/admin` 后台，不会影响报名提交。

### 后台提示数据库暂时不可用

确认已经执行 `deploy/admin.sql`，并且 Cloudflare 中配置了正确的 `SUPABASE_SERVICE_ROLE_KEY`。修改 Secret 后需要重新部署。

### 后台发送验证码后收不到邮件

后台登录复用 Supabase Auth 邮件服务。先确认报名验证码能正常收到，再检查该邮箱是否已经添加到 `/admin` 的工作人员名单。系统不会提示邮箱是否存在，以避免泄露工作人员名单。

### 页面提示数据库权限错误

重新执行 `deploy/supabase.sql` 最后一部分的 RLS 和 `grant insert` 语句。

### 提示提交失败

先在 Supabase 的 `Logs` 中查看错误，再检查 Cloudflare Pages 最新部署的 Functions 日志。常见原因是 Supabase URL 写错、anon key 复制不完整，或者数据库表没有创建成功。

### 国内访问不稳定

`pages.dev` 在不同运营商和地区下表现可能不同。上线前请让使用校园网、移动数据和其他运营商的同学分别测试。如果主要用户访问不稳定，可以把静态网站迁移到腾讯云 CloudBase 等国内平台，数据仍可继续使用 Supabase。

## 十三、关于 IP

`functions/api/submit.js` 会记录 Cloudflare 提供的访问 IP，但不要用 IP 防止重复报名。校园网、宿舍网和运营商网络都可能有很多学生共享同一个出口 IP，按 IP 拦截会误伤正常报名者。

防重复应该使用：

```text
同一 cycle + 相同手机号
同一 cycle + 相同邮箱
```

IP 只适合用于异常排查和安全审计。
