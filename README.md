<!-- PROFILE:START -->

![GitHub 公开资料四格数据卡片](./assets/stats.svg)

<!-- PROFILE:END -->

<!-- CONTRIBUTIONS:START -->

![过去一年贡献蛇动画](./assets/snake.svg)

<!-- CONTRIBUTIONS:END -->

<!-- FEATURED:START -->

| 精选项目                                                                 | 简介                                                                                                                                                                                               | 语言       | Stars | Forks |
| ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- | ----: | ----: |
| [luskyle/pupu](https://github.com/luskyle/pupu)                           | 一款多平台内容发布浏览器扩展，一次编辑，轻松将内容同步发布到多个社交平台。                                                                                                                         | TypeScript |     0 |     1 |
| [luskyle/mmax-video-studio](https://github.com/luskyle/mmax-video-studio) | 调用本地 MiniMax H3 的 Electron 桌面工作台：用本地聊天助手把简短想法整理成提示词与分镜，再生成视频或图片，在二维可缩放画布中组织作品。提示词、参数和成片按工作区保存，生成结果不写入模型安装目录。 | JavaScript |     0 |     0 |
| [luskyle/minimax-deploy](https://github.com/luskyle/minimax-deploy)       | MiniMax H3 本地部署（CUDA-only）                                                                                                                                                                   | Python     |     0 |     0 |

<!-- FEATURED:END -->

## 🔨 最近维护

<!-- RECENT:START -->

- **[luskyle](https://github.com/luskyle/luskyle)** · 最近推送 2026-12-01
  暂未填写仓库简介。
- **[damn-clock-in](https://github.com/luskyle/damn-clock-in)** · 最近推送 2026-12-01
  暂未填写仓库简介。
- **[minimax-deploy](https://github.com/luskyle/minimax-deploy)** · 最近推送 2026-11-30
  MiniMax H3 本地部署（CUDA-only）

<!-- RECENT:END -->

## 📦 最新发布

<!-- RELEASES:START -->

- 2026-11-30 · **antelope** · [v1.5](https://github.com/luskyle/antelope/releases/tag/v1.5)
- 2026-11-21 · **mmax-video-studio** · [v1.0.1](https://github.com/luskyle/mmax-video-studio/releases/tag/v1.0.1)
- 2026-11-21 · **mmax-video-studio** · [v1.0.0](https://github.com/luskyle/mmax-video-studio/releases/tag/v1.0.0)
- 2026-11-18 · **sing-japanese** · [v0.4.0](https://github.com/luskyle/sing-japanese/releases/tag/v0.4.0)
- 2026-11-17 · **sing-japanese** · [v0.3.1](https://github.com/luskyle/sing-japanese/releases/tag/v0.3.1)

<!-- RELEASES:END -->

<!-- COMMITS:START -->

![周 T 图](./assets/commits.svg)

![周 Q 图](./assets/ratios.svg)

![近两周日 Q 图](./assets/daily-ratios.svg)

<!-- COMMITS:END -->

### T、Q 的定义与计算

- **T**：GitHub 贡献图中的每周默认分支提交次数，另补充贡献列表未返回的、Token 可访问的私有仓库默认分支作者提交；补充部分按 UTC 提交时间计数。按周日开始的周汇总。
- **Q**：贡献列表返回的公开仓库及 Token 可访问的私有仓库当前默认分支中，作者提交的新增量与删除量的对数差。按提交时间（UTC）分别汇总每周或每天的改动；日图显示贡献日历末日及之前共 14 天（不足时显示可用日期），Q 不乘以 T。

**隐私提示：** 若读取到私有项目数据，图表及数据点提示会公开包含这些数据的日期、提交次数和改动量汇总，不显示仓库名称、文件路径、提交哈希或代码。私有数据需要配置有权限的 `CONTRIBUTIONS_TOKEN`；只有令牌可访问、API 返回的仓库会纳入统计，不能保证覆盖全部私有项目。

设 `C1`、`C2` 分别为新增、删除文件数，`Size1`、`Size2` 分别为对应文件的平均大小（字节）。当文件数为零时，对应总大小按零计。则 `A1 = C1 × Size1` 为新增文件总字节数，`B1 = C2 × Size2` 为删除文件总字节数；`A2`、`B2` 分别为新增、删除行数。

Q1 使用 `A1`、`B1`，Q2 使用 `A2`、`B2`。对每组新增量 `A` 和删除量 `B`，以 10 为底计算：

- `A > 0` 且 `B > 0`：`Q = log10(A) - log10(B)`。
- 仅 `A = 0`：`Q = -log10(B)`；仅 `B = 0`：`Q = log10(A)`。
- `A = 0` 且 `B = 0`：`Q = 0`。

Q 图纵轴线性显示 Q 原值，正负表示增删对数差的方向；Q 为 0 不一定表示没有改动（例如两侧相等，或仅新增、删除 1 个单位）。Q1 仅统计新增、删除文件的字节数，不计已有文件的修改和普通重命名；Q2 统计提交中的新增、删除行数。Git LFS 文件按指针大小计算。

T 和 Q 的统计范围、日期口径可能不同；提交次数、行数及对数差均不等同于工作量或质量。

## 🚀 热门原创仓库

<!-- REPOSITORIES:START -->

| 仓库                                                             | 简介                                                                                                                                                                                                | 语言       | Stars |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- | ----: |
| [Solutions](https://github.com/luskyle/Solutions)                 | 面向工控 / 上位机桌面软件开发的专题集与素材库（2017 年起积累）。                                                                                                                                    | JavaScript |    13 |
| [kicad-mcp](https://github.com/luskyle/kicad-mcp)                 | 这是一个带 kicad-mcp 的 KiCad 源码仓库：在标准 KiCad 之上，增加了 MCP（Model Context Protocol）能力 —— 让 AI 助手通过自然语言直接控制 KiCad 绘制/检查/仿真原理图与 PCB，实现"你说电路，AI 画图"。 | C++        |     2 |
| [sing-japanese](https://github.com/luskyle/sing-japanese)         | 轻量离线日语桌面工具：一屏学习假名，为歌词和日语文本添加假名、罗马音，并导出排版一致的 DOCX / A4 PDF。                                                                                              | C++        |     0 |
| [mmax-video-studio](https://github.com/luskyle/mmax-video-studio) | 调用本地 MiniMax H3 的 Electron 桌面工作台：用本地聊天助手把简短想法整理成提示词与分镜，再生成视频或图片，在二维可缩放画布中组织作品。提示词、参数和成片按工作区保存，生成结果不写入模型安装目录。  | JavaScript |     0 |
| [minimax-deploy](https://github.com/luskyle/minimax-deploy)       | MiniMax H3 本地部署（CUDA-only）                                                                                                                                                                    | Python     |     0 |
| [DAO](https://github.com/luskyle/DAO)                             | 天道常在                                                                                                                                                                                            | CSS        |     0 |

<!-- REPOSITORIES:END -->

## 📬 联系我

<!-- CONTACT:START -->

[GitHub · luskyle](https://github.com/luskyle) · [公开邮箱](mailto:844804539%40qq.com)

<!-- CONTACT:END -->

<!-- DOCUMENT_UPDATED:START -->

文档更新时间：2026-12-02（UTC）

<!-- DOCUMENT_UPDATED:END -->
