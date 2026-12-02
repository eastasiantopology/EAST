# East Asian Seminar on Topology（EAST）网站维护说明

双击 `index.html` 可在本地预览。网站资料集中在 `seminar-data.js`，可在 GitHub 网页中直接编辑，提交后网站会自动更新。

## 发布到 GitHub Pages

1. 将本目录的内容上传到 GitHub 仓库的 `main` 分支，使 `index.html` 位于仓库根目录，并保留 `assets/` 等子目录的结构。
2. 进入仓库的 **Settings → Pages**，在 **Build and deployment** 下选择 **Deploy from a branch**，选 `main` 和 `/(root)`，点击 **Save**。
3. 等待部署完成，在 **Settings → Pages** 打开 **Visit site**，检查首页、Logo 和报告资料。随后提交到同一分支的更改会自动发布。[GitHub Pages 官方说明](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

## 新增或修改报告

- 在 `meetings` 中找到对应日期，在其 `talks` 中编辑报告人 `speaker`、个人主页 `homepage`、单位 `affiliation`、题目 `title` 和摘要 `abstract`。待确认的文字或链接保留 `''`，待补的论文保留 `[]`。
- 新增一期时，复制整个会议条目，将 `date` 改成 `YYYY-MM-DD` 格式并填写名称 `label`。可在 `host` 填写主持人英文姓名，在 `joinUrl` 粘贴入会链接。尚待确认的字段保留 `''`。
- 时间确定后，在 `time` 填写整期会议的时段，例如 `09:00–11:00`，在 `timeZone` 填写时区，例如 `China time (UTC+8)`。日期和各场报告时间均按这个时区填写。
- `talks` 中条目的顺序就是议程显示顺序。每场报告的 `startTime` 和 `endTime` 使用 24 小时制 `HH:MM`，例如 `09:00` 和 `09:45`。`durationMinutes` 为该场报告的计划分钟数，会议的 `breakMinutes` 为相邻报告之间休息和讨论的分钟数。钟点待定时仍可填写计划时长。首页展开的摘要和报告详情页共用同一个 `abstract`。
- 2026 年 12 月 11 日首场由 Jianfeng Lin 主持，Sungkyung Kang 已确认报告。具体时间、入会链接和另一位报告人待定，相应字段暂留空。首场的 `orderConfirmed: false` 表示发言顺序待定。确认后，将 `talks` 按实际顺序排列，再将 `orderConfirmed` 改为 `true` 或删除该字段。
- 每场新报告分配唯一的 `id`，例如 `2027-02-19-smith`。已发布的 `id` 请保留，这样读者收藏的报告链接在改期或补全姓名后仍然有效。
- 题目或摘要里有公式时，用 ``String.raw`…` `` 保留 LaTeX 反斜杠。行内公式用 `\(…\)`，独立公式用 `\[…\]`。摘要可分段，例如下方的写法。

```js
abstract: String.raw`Let \(K \subset S^3\) be a knot.

We study the homology of its complement
\[H_1(S^3 \setminus K;\mathbb{Z}).\]`,
```

## 添加论文、讲义和录像

- `papers` 是本场报告相关论文的列表。每篇填写英文 `title` 和 arXiv 摘要页 `url`，例如 `{ title: 'Paper title', url: 'https://arxiv.org/abs/YYMM.NNNNN' }`。请用真实标题和编号替换示例。多篇论文用逗号分隔。
- `slides` 可以填写公开链接，也可以把 PDF 放到仓库的 `slides/` 目录（首次使用时创建），填写相对路径，例如 `./slides/2026-12-11-kang.pdf`。
- 将频道主页填入顶层 `channels.youtube` 和 `channels.bilibili`。各场报告中的 `youtube` 和 `bilibili` 则填写该场录像的直接链接。

## 更换组织者与站名

在 `organizers` 中增删人员或修改资料。`name` 是英文全名，`familyName` 是用于排序的姓氏，`email` 是公开显示的联系邮箱。`affiliation` 和 `homepage` 分别填写单位和个人主页。页首简称为 `shortName`，全称为 `name`。首页的英文宗旨介绍来自 `description` 和 `mission` 两个字段。保存后刷新本地预览，确认姓名、链接及公式显示正确，再提交更改。

## 更新拟议的例会安排

`format.description` 存放例会频率、报告安排与邀请青年研究者的计划。`format.slots` 列出拟议的周五时段，每项中的 `speakerRegion` 表示报告人所在地区，`china` 和 `japanKorea` 分别填写中国、日本与韩国的当地时间。某一期选定时段后，在该期的 `time`、`timeZone` 以及各场报告的 `startTime`、`endTime` 中填写确切信息。
