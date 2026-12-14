# 上传到 GitHub

本仓库由 git 管理；把整套 harness 推送上去即可在 GitHub 浏览、备份和同步。下面说明准备条件与两种常用方式。

## 1. 需要准备的信息

| 需要提供 | 说明 |
|---|---|
| GitHub 仓库地址 | 建议先在 GitHub 新建一个**空仓库**（不要勾选 README/.gitignore/License），把 HTTPS 或 SSH 地址发我，例如 `git@github.com:<用户名>/studio-harness.git` |
| 仓库可见性 | Public 或 Private（私有仓库同样可以推送） |
| 认证方式 | 三选一：① 把本机 SSH 公钥加入你的 GitHub 账号；② 提供该仓库的 fine-grained PAT（细粒度令牌，仅开 Contents 读写）；③ 由你在本机终端执行推送命令 |
| 提交身份 | 本机 Git 已配置为 `guoshengqiu <guoshengqiu@tencent.com>`，如需修改请说明 |

## 2. 安全要求

- **不要**把令牌写进仓库、README、issue 或提交历史；也不要粘贴到会被保存的公开位置。
- 优先使用 SSH 或本机凭据；若使用 HTTPS 令牌，只授权目标仓库的 `Contents: Read and write`，用完可撤销。
- 上传前可用 `git status` 确认没有把 `node_modules`、临时文件、密钥等提交进去（已有 `.gitignore`）。

## 3. 方式 A：SSH（推荐）

1. 在本机读取公钥并添加到 GitHub → Settings → SSH and GPG keys：

```bash
cat ~/.ssh/id_ed25519.pub
```

2. 在本仓库根目录添加远程地址并推送：

```bash
git remote add origin git@github.com:<用户名>/studio-harness.git   # 已存在则用 git remote set-url
git branch -M main
git push -u origin main
```

3. 此后每次迭代：`git add -A && git commit -m "…" && git push`。

## 4. 方式 B：HTTPS + fine-grained PAT

1. GitHub → Settings → Developer settings → Personal access tokens → Fine-grained tokens：只授权目标仓库，权限至少 `Contents: Read and write`。
2. 推送时把令牌作为密码输入，或使用 `git credential` 保存；建议令牌存入系统钥匙串/临时环境变量，不要写进命令历史或仓库文件。
3. 推送：

```bash
git remote add origin https://github.com/<用户名>/studio-harness.git
git branch -M main
git push -u origin main
```

## 5. 方式 C：你自行推送

如果不想提供任何凭据，可以让 AI 先把仓库准备好（已有初始提交），你只需在自己的终端执行上面第 3 步或第 4 步的 `git remote add` + `git push`。

## 6. 已做的本地准备

- 仓库根目录已初始化 Git，分支为 `main`，并生成了初始提交（包含全部文件、`.gitkeep` 占位和 `.gitignore`）。
- 尚未配置远程仓库，也未推送；等待仓库地址与认证方式。
