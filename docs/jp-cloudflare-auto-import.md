# 自动导入日本优选节点

MiSub 可通过 GitHub Actions 每天北京时间 16:17 读取 [hc990275/yx 的 CF 优选结果](https://github.com/hc990275/yx/blob/main/CF%E4%BC%98%E9%80%89%E7%BB%93%E6%9E%9C.md)，并直接调用 MiSub External Management API 导入日本节点。源仓库最近的结果更新记录显示每天北京时间 07:01 和 13:01 各更新一次；工作流在 16:17 检查当天报告，并要求报告生成至少一小时后才继续。

工作流读取 JP 表格的平均速度，按从高到低检查节点。它会扫描 MiSub 全部手动节点，以 IP 和端口判断重复项；遇到重复就继续检查下一名，最多新增 3 个。编号从现有节点名称或链接备注里最大的 `JP-数字` 继续，例如已有 `JP-103` 时，下一个新增节点命名为 `JP-104`。节点组设为 `JP`。

## 一次性配置

### 1. 启用 MiSub API

在 MiSub 管理面板的 **系统设置 → External Management API** 中启用 API，并创建一个 Bearer Token。API 基础地址需包含 `/api/ext/v1`，例如 `https://misub.example.com/api/ext/v1`。

### 2. 添加 GitHub Actions Secrets

在 fork 仓库打开 **Settings → Secrets and variables → Actions → New repository secret**，添加：

| Secret 名称 | 值 |
| --- | --- |
| `MISUB_BASE_URL` | MiSub API 基础地址，包含 `/api/ext/v1` |
| `MISUB_API_TOKEN` | MiSub 中创建的 Bearer Token |
| `VLESS_TEMPLATE` | 你提供的完整 VLESS 节点链接，保留原 IP、端口和 `#JP-103` 即可；工作流会替换目标 IP、端口和编号 |
| `MISUB_PROFILE_ID`（可选） | 要自动加入的订阅组 ID；留空则只创建到手动节点列表 |

VLESS 链接含有 UUID 等认证信息，必须只保存在 GitHub Secret `VLESS_TEMPLATE`，不要写入仓库文件或公开日志。

若需要自动进入订阅输出，可先在 MiSub External Management API 中查看 profile 列表并复制目标 profile 的 `id`，再设置 `MISUB_PROFILE_ID`。工作流会把自动导入的节点追加到该 profile；不设置时，节点仍会出现在 MiSub 手动节点管理列表中。

## 验证与手动运行

在 fork 仓库的 **Actions → Import Japan Cloudflare nodes → Run workflow** 可以手动触发。日志摘要会列出新增节点名称、IP、端口和平均速度，不会输出完整 VLESS 链接或 Token。报告不是上海时间当天生成、或生成不足一小时，工作流会跳过本次导入。
