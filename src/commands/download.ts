import { Command } from 'commander';
import chalk from 'chalk';
import { downloadVideo } from '../services/download.js';
import { downloadCommunityVideo } from '../services/community.js';

export function registerDownloadCommand(program: Command): void {
  program
    .command('download <course_id> [lesson_id]')
    .description('下载视频课时（支持单条或 --all / --range 批量下载）')
    .option('-q, --quality <level>', '指定清晰度或格式 (如 720p, 1080p, mp3)')
    .option('--audio-only', '仅下载音频 (mp3)')
    .option('-o, --output <dir>', '指定输出目录（默认 ~/xiaoetong_download/<课程名>）')
    .option('-c, --community <community_id>', '圈子 ID（下载鹅圈子内课程时指定）')
    .option('--all', '批量下载整门课程所有可下载视频')
    .option('--range <spec>', '按序号范围批量下载 (如 1-5,7,10-11)')
    .option('--prefix-index', '文件名前添加序号前缀 (如 01-标题.mp4)')
    .option('--subfolder', '每个课时独立建子文件夹 (如 01 标题/)')
    .option('--force', '覆盖已存在的文件')
    .option('--json', '输出 JSON 格式')
    .action(async (
      courseId: string,
      lessonId: string | undefined,
      opts: {
        quality?: string;
        audioOnly?: boolean;
        output?: string;
        community?: string;
        all?: boolean;
        range?: string;
        prefixIndex?: boolean;
        subfolder?: boolean;
        force?: boolean;
        json?: boolean;
      },
    ) => {
      try {
        const dlOpts = {
          quality: opts.quality,
          audioOnly: opts.audioOnly,
          outputDir: opts.output,
          all: opts.all,
          range: opts.range,
          prefixIndex: opts.prefixIndex,
          subfolder: opts.subfolder,
          force: opts.force,
          json: opts.json,
        };
        if (opts.community) {
          await downloadCommunityVideo(opts.community, courseId, lessonId, dlOpts);
          return;
        }
        await downloadVideo(courseId, lessonId, dlOpts);
      } catch (err) {
        if (opts.json) {
          console.log(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
        } else {
          console.error(chalk.red(`错误: ${err instanceof Error ? err.message : err}`));
        }
        process.exit(1);
      }
    });
}
