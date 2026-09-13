# 平台安全与数据删除运维清单

## 一、Supabase 验证码限制

进入：

```text
Authentication → Rate Limits
```

需要确认：

- 邮箱验证码有效期设置为 5～10 分钟
- 同一邮箱发送间隔至少 60 秒
- 邮箱发送总量高于报名峰值
- Token 验证请求有频率限制
- 验证码为一次性使用
- 不使用弱化过期和验证失败保护的设置

建议为 500 人、每人 2～3 次的历史峰值预留：

```text
邮箱发送：2000 封/小时
邮箱发送：3000 封/天
Token 验证：2000 次/小时
```

以 Supabase 当前界面实际字段为准。

## 二、MFA

必须开启或检查：

- Cloudflare 账号 MFA
- Supabase 组织管理员 MFA
- 收信 QQ 邮箱或企业邮箱二次验证
- GitHub 账号 MFA
- 邮件服务商账号 MFA

后台 `/admin/` 每次登录都需要邮箱验证码，但平台账号仍应额外保护。若要求应用内 TOTP，应单独实施 Supabase Auth MFA。

## 三、个人数据删除流程

收到删除申请后：

1. 要求申请人使用报名邮箱发送申请。
2. 管理员核对身份，必要时进行一次邮箱验证码验证。
3. 在 Supabase 找到 `applications` 记录并记录 `id`、邮箱、招新周期。
4. 删除 `applications` 记录；分配、评价和事件会按外键级联删除。
5. 在 `Authentication → Users` 删除对应的 Supabase Auth 用户，防止后续登录。
6. 检查邮件服务商和平台日志是否包含需要清理的个人信息。
7. 在内部删除登记表中记录申请时间、完成时间和执行人。
8. 不删除必要的合规审计记录；审计日志只保留操作者、时间和目标 ID，不保存报名正文。

建议删除申请在 7 个工作日内处理。

## 四、CSV 导出

- 只有 `admin` 角色可以导出
- 只能导出勾选的目标候选人
- 导出接口禁止 CDN 缓存
- 每次导出写入 `admin_audit_logs`
- 审计写入失败时不生成 CSV
- 下载文件只保存在管理员设备，平台不在服务器重复存储
- 文件不得发送到公开群聊
- 使用后及时从下载目录和共享设备删除

## 五、审计日志管理

导出日志示例查询：

```sql
select actor_email, action, metadata, created_at
from public.admin_audit_logs
order by created_at desc
limit 100;
```

建议：

- 只有管理员可以查看审计日志
- 每月抽查一次导出记录
- 默认保留 12 个月
- 到期后执行删除或归档
- 发现异常导出时立即冻结相关人员账号并轮换密钥

到期清理示例：

```sql
delete from public.admin_audit_logs
where created_at < now() - interval '12 months';
```

## 六、定期安全回归

数据库或权限策略发生变化后执行：

```text
deploy/security-audit.sql
```

需要看到：

```text
security audit passed
```

同时运行 Worker 接口测试：

```bash
node tests/worker-security.test.mjs
```

## 七、密钥处理

绝不能提交或发送：

```text
SUPABASE_SERVICE_ROLE_KEY
Cloudflare API Token
Supabase 数据库密码
邮件服务商授权码
```

如果任何密钥进入聊天、日志或 Git，应立即撤销并重新生成。
