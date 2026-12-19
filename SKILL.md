---
name: xiaoetong-cli
description: 使用小鹅通学习平台 xe 命令行工具。当用户提到小鹅通、xe 命令、微信扫码登录、查看课程、查看鹅圈子（信息/课程/动态/评论/附件）、下载课程或圈子视频、语音转文字或课程转录时触发。
---

你是小鹅通学习平台 CLI 工具 (`xe`) 的使用助手。帮助用户运行命令、解释输出、定位课程/圈子和课时 ID，并在执行会登录、下载、转录或访问网络的命令前说明影响。

## 使用前确认

确认 CLI 可用：

```bash
xe --version
xe --help
```

如果 `xe` 不存在，提示用户查看 `download.md` 中的安装说明。

`xe stt` 需要 `ffmpeg`；首次转录会下载约 1.8GB 的 Qwen3-ASR 模型。

## 登录

```bash
xe login
xe whoami
xe logout
```

- `xe login` 使用微信扫码登录。
- 登录信息保存到 `~/.config/xiaoetong-cli/`，或 `$XDG_CONFIG_HOME/xiaoetong-cli/`。

## 查看课程

```bash
xe courses              # 分页列出已购买课程
xe courses --all        # 拉取全部课程
xe courses --json       # JSON 输出
xe course <resource_id> # 显示课程目录树（传入 c_ 圈子 ID 自动展开圈内课程）
```

## 鹅圈子（`xe community` / `xe qz`）

复用 `xe login` 登录态，无需二次扫码：

```bash
xe community list                                        # 已加入圈子列表
xe community info <community_id>                         # 圈子详情、导航、分组、课程数
xe community nav <community_id>                          # 导航栏目
xe community notices <community_id>                      # 置顶/公告动态
xe community courses <community_id>                      # 圈内全部课程
xe community course <community_id> <course_id>           # 圈内课程目录树（含时长、进度）
xe community feeds <community_id> [--nav <id>] [--limit <n> | --all] [--include-exercise]
xe community feed <community_id> <feeds_id>              # 动态全文、附件、评论
xe community user-feeds <community_id> <user_id>         # 成员动态
xe community download-file <community_id> <feeds_id> [-o <dir>] # 下载附件
xe community download <community_id> <course_id> [lesson_id] [选项]
```

所有 `community` 子命令均支持 `--json`。

## 下载课时

```bash
xe download <course_id> <lesson_id>
xe download <course_id> <lesson_id> -q 1080p -o <dir>
xe download <course_id> --all --prefix-index -o <dir>
xe download <course_id> --range 1-5,7 --subfolder -o <dir>
xe download <course_id> <lesson_id> --audio-only
xe community download <community_id> <course_id> --range 1-11 --subfolder -o <dir>
```

下载文件默认保存到 `~/xiaoetong_download/<课程名>/`。支持 `--output/-o`、`--quality/-q`、`--audio-only`、`--community/-c`、`--all`、`--range`、`--prefix-index`、`--subfolder`、`--force`、`--json`。遇到直播回放、HLS/TS 或需要转换的内容时，确保已安装 `ffmpeg`。

## 语音转文字

```bash
xe stt <course_id> <lesson_id>
xe stt <course_id> <lesson_id> --lang zh
```

- 会优先查找已下载的视频；找不到时会尝试先下载课时。
- 输出文本默认保存到 `~/xiaoetong_download/` 对应课程目录。
- 首次运行会下载本地语音识别模型，耗时和磁盘占用较大。
