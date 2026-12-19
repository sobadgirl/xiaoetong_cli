import { Command } from 'commander';
import chalk from 'chalk';
import { listCourses, showCourseTree } from '../services/course.js';
import { showCommunityCourses } from '../services/community.js';

export function registerCourseCommand(program: Command): void {
  program
    .command('courses')
    .description('获取已购买的课程列表')
    .option('-p, --page <number>', '页码', '1')
    .option('--all', '自动翻页获取全部已购课程')
    .option('--json', '输出 JSON 格式')
    .action(async (options: { page?: string; all?: boolean; json?: boolean }) => {
      try {
        await listCourses({
          page: Number(options.page ?? 1),
          all: options.all,
          json: options.json,
        });
      } catch (err) {
        if (options.json) {
          console.log(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
        } else {
          console.error(chalk.red(`错误: ${err instanceof Error ? err.message : err}`));
        }
        process.exit(1);
      }
    });

  program
    .command('course <resource_id>')
    .description('获取课程目录树（传入 c_ 圈子 ID 时自动展开圈内课程列表）')
    .option('--json', '输出 JSON 格式')
    .action(async (resourceId: string, options: { json?: boolean }) => {
      try {
        if (resourceId.startsWith('c_')) {
          await showCommunityCourses(resourceId, { json: options.json });
          return;
        }
        await showCourseTree(resourceId, { json: options.json });
      } catch (err) {
        if (options.json) {
          console.log(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
        } else {
          console.error(chalk.red(`错误: ${err instanceof Error ? err.message : err}`));
        }
        process.exit(1);
      }
    });
}
