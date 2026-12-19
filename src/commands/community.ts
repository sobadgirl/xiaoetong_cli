import { Command } from 'commander';
import {
  downloadCommunityFeedFiles,
  downloadCommunityVideo,
  listCommunities,
  showCommunityCourseTree,
  showCommunityCourses,
  showCommunityFeedDetail,
  showCommunityFeeds,
  showCommunityInfo,
  showCommunityNavs,
  showCommunityNotices,
  showCommunityUserFeeds,
} from '../services/community.js';

export function registerCommunityCommand(program: Command): void {
  const community = program
    .command('community')
    .alias('qz')
    .description('鹅圈子：查看圈子信息、课程、动态、评论、附件并下载视频');

  community
    .command('list')
    .description('列出已加入的圈子')
    .option('--json', '输出 JSON 格式')
    .action(async (opts: { json?: boolean }) => {
      await listCommunities({ json: opts.json });
    });

  community
    .command('info <community_id>')
    .description('查看圈子详情（成员数、动态数、导航、分组、课程数等）')
    .option('--json', '输出 JSON 格式')
    .action(async (communityId: string, opts: { json?: boolean }) => {
      await showCommunityInfo(communityId, { json: opts.json });
    });

  community
    .command('nav <community_id>')
    .description('查看圈子导航栏目及 navigation_id')
    .option('--json', '输出 JSON 格式')
    .action(async (communityId: string, opts: { json?: boolean }) => {
      await showCommunityNavs(communityId, { json: opts.json });
    });

  community
    .command('notices <community_id>')
    .description('查看圈子置顶/公告动态')
    .option('--json', '输出 JSON 格式')
    .action(async (communityId: string, opts: { json?: boolean }) => {
      await showCommunityNotices(communityId, { json: opts.json });
    });

  community
    .command('courses <community_id>')
    .description('列出圈子中的所有课程')
    .option('--json', '输出 JSON 格式')
    .action(async (communityId: string, opts: { json?: boolean }) => {
      await showCommunityCourses(communityId, { json: opts.json });
    });

  community
    .command('course <community_id> <course_id>')
    .description('查看圈子内某门课程的完整目录树')
    .option('--json', '输出 JSON 格式')
    .action(async (communityId: string, courseId: string, opts: { json?: boolean }) => {
      await showCommunityCourseTree(communityId, courseId, { json: opts.json });
    });

  community
    .command('feeds <community_id>')
    .description('获取圈子动态/帖子列表（支持 cursor 自动翻页）')
    .option('--nav <nav_id>', '按导航栏目筛选 (navigation_id)')
    .option('--order <field>', '排序字段 (created_at / updated_at)', 'created_at')
    .option('--page-size <n>', '每页拉取条数', '20')
    .option('--limit <n>', '最多返回条数')
    .option('--all', '拉取全部动态')
    .option('--include-exercise', '包含打卡/作业类动态')
    .option('--json', '输出 JSON 格式')
    .action(async (communityId: string, opts: {
      nav?: string;
      order?: string;
      pageSize?: string;
      limit?: string;
      all?: boolean;
      includeExercise?: boolean;
      json?: boolean;
    }) => {
      await showCommunityFeeds(communityId, {
        nav: opts.nav,
        order: opts.order,
        pageSize: opts.pageSize ? Number(opts.pageSize) : 20,
        limit: opts.limit ? Number(opts.limit) : undefined,
        all: opts.all,
        includeExercise: opts.includeExercise,
        json: opts.json,
      });
    });

  community
    .command('feed <community_id> <feeds_id>')
    .description('查看某条动态详情、附件与评论回复')
    .option('--comments-page <n>', '评论页码', '1')
    .option('--comments-size <n>', '每页评论数', '20')
    .option('--json', '输出 JSON 格式')
    .action(async (communityId: string, feedsId: string, opts: {
      commentsPage?: string;
      commentsSize?: string;
      json?: boolean;
    }) => {
      await showCommunityFeedDetail(communityId, feedsId, {
        commentsPage: Number(opts.commentsPage ?? 1),
        commentsSize: Number(opts.commentsSize ?? 20),
        json: opts.json,
      });
    });

  community
    .command('user-feeds <community_id> <user_id>')
    .description('查看指定成员在圈子内的动态')
    .option('-p, --page <n>', '页码', '1')
    .option('--page-size <n>', '每页条数', '20')
    .option('--json', '输出 JSON 格式')
    .action(async (communityId: string, userId: string, opts: {
      page?: string;
      pageSize?: string;
      json?: boolean;
    }) => {
      await showCommunityUserFeeds(communityId, userId, {
        page: Number(opts.page ?? 1),
        pageSize: Number(opts.pageSize ?? 20),
        json: opts.json,
      });
    });

  community
    .command('download-file <community_id> <feeds_id>')
    .description('下载圈子动态中的附件文件')
    .option('-o, --output <dir>', '指定输出目录')
    .option('--json', '输出 JSON 格式')
    .action(async (communityId: string, feedsId: string, opts: {
      output?: string;
      json?: boolean;
    }) => {
      await downloadCommunityFeedFiles(communityId, feedsId, {
        outputDir: opts.output,
        json: opts.json,
      });
    });

  community
    .command('download <community_id> <course_id> [lesson_id]')
    .description('下载圈子课程视频（支持单条或 --all / --range 批量下载）')
    .option('-q, --quality <level>', '指定清晰度或格式 (如 720p, 1080p, mp3)')
    .option('--audio-only', '仅下载音频 (mp3)')
    .option('-o, --output <dir>', '指定输出目录（默认 ~/xiaoetong_download/<课程名>）')
    .option('--all', '批量下载整门课程所有可下载视频')
    .option('--range <spec>', '按序号范围批量下载 (如 1-5,7,10-11)')
    .option('--prefix-index', '文件名前添加序号前缀 (如 01-标题.mp4)')
    .option('--subfolder', '每个课时独立建子文件夹 (如 01 标题/)')
    .option('--force', '覆盖已存在的文件')
    .option('--json', '输出 JSON 格式')
    .action(async (
      communityId: string,
      courseId: string,
      lessonId: string | undefined,
      opts: {
        quality?: string;
        audioOnly?: boolean;
        output?: string;
        all?: boolean;
        range?: string;
        prefixIndex?: boolean;
        subfolder?: boolean;
        force?: boolean;
        json?: boolean;
      },
    ) => {
      await downloadCommunityVideo(communityId, courseId, lessonId, {
        quality: opts.quality,
        audioOnly: opts.audioOnly,
        outputDir: opts.output,
        all: opts.all,
        range: opts.range,
        prefixIndex: opts.prefixIndex,
        subfolder: opts.subfolder,
        force: opts.force,
        json: opts.json,
      });
    });
}
