# xiaoetong-cli

小鹅通学习平台命令行工具，支持课程浏览、**鹅圈子（圈子信息/课程/动态/评论/附件）**、视频/直播回放/纯音频下载（HLS 并发分片重试、批量下载、`-o` 输出目录、`--json` 输出）及语音转录等功能。

## 安装与准备

安装 Codex skill、检查运行环境、安装 CLI 和首次使用准备，请查看 [download.md](./download.md)。

## 使用

### 登录

```bash
xe login       # 微信扫码登录
xe whoami      # 查看当前登录状态
xe logout      # 退出登录
```

### 课程

```bash
xe courses                     # 列出已购买课程
xe courses -p 2                # 指定页码
xe courses --all               # 自动翻页拉取全部课程
xe courses --json              # JSON 输出（适合脚本 / Agent）
xe course <resource_id>        # 查看课程目录树（传入 c_ 圈子 ID 时自动展开圈内课程）
xe course <resource_id> --json # JSON 输出
```

### 鹅圈子（`xe community` / 别名 `xe qz`）

复用 `xe login` 的登录态（通过 `get_new_gateway` 自动换取圈子 H5 会话，无需二次扫码）。

```bash
xe community list                                   # 列出已加入的圈子
xe community info <community_id>                    # 查看圈子详情、圈主、导航、分组、课程数
xe community nav <community_id>                     # 查看导航栏目与 navigation_id
xe community notices <community_id>                 # 查看置顶/公告动态
xe community courses <community_id>                 # 列出圈子内全部课程
xe community course <community_id> <course_id>      # 查看圈内某门课程目录树（含时长、进度）
xe community feeds <community_id> [--nav <id>] [--limit 50 | --all] [--include-exercise]
xe community feed <community_id> <feeds_id>         # 查看动态全文、附件与评论回复
xe community user-feeds <community_id> <user_id>    # 查看指定成员动态
xe community download-file <community_id> <feeds_id> [-o <dir>]  # 下载动态附件
xe community download <community_id> <course_id> [lesson_id] [选项] # 下载圈内视频（单条/批量）
```

所有 `community` 子命令均支持 `--json` 输出。

### 下载

```bash
# 普通课程单条 / 批量下载
xe download <course_id> <lesson_id>
xe download <course_id> <lesson_id> -q 1080p -o ~/Downloads
xe download <course_id> --all --prefix-index -o <dir>
xe download <course_id> --range 1-5,7 --subfolder -o <dir>

# 仅下载音频（DRM 视频支持 mp3 直下）
xe download <course_id> <lesson_id> --audio-only

# 鹅圈子课程下载（两种写法等价）
xe community download <community_id> <course_id> --range 1-11 --subfolder -o <dir>
xe download -c <community_id> <course_id> --range 1-11 --subfolder -o <dir>
```

常用参数：
- `-q, --quality <level>`：指定清晰度或格式（如 `1080p`、`720p`、`mp3`）
- `--audio-only`：仅下载音频（`mp3`）
- `-o, --output <dir>`：指定输出目录（默认 `~/xiaoetong_download/<课程名>`）
- `-c, --community <community_id>`：下载鹅圈子内课程时指定圈子 ID
- `--all`：批量下载整门课程全部视频/直播回放
- `--range <spec>`：按序号范围下载（如 `1-5,7,10-11`）
- `--prefix-index`：文件名前加序号（如 `01-标题.mp4`）
- `--subfolder`：每个课时建独立子文件夹（如 `01 标题/`）
- `--force`：覆盖已存在文件
- `--json`：输出 JSON 结果

### 语音转文字

```bash
xe stt <course_id> <lesson_id>       # 转录课时音频
xe stt <course_id> <lesson_id> --lang zh  # 指定语言
```

使用 sherpa-onnx + Qwen3-ASR-0.6B 进行本地语音识别，无需联网。

## 开发

```bash
npm run dev       # 开发模式运行
npm run build     # 构建到 dist/
npm run lint      # 代码检查
npm run lint:fix  # 自动修复
```

## 技术栈

- TypeScript + ES Modules
- [Commander](https://github.com/tj/commander.js) — CLI 框架
- [Axios](https://github.com/axios/axios) — HTTP 请求
- [Chalk](https://github.com/chalk/chalk) + [Ora](https://github.com/sindresorhus/ora) — 终端输出
- [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) — 本地语音识别

## License

MIT
