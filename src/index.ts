import { Command } from 'commander';
import { registerLoginCommand } from './commands/login.js';
import { registerCourseCommand } from './commands/course.js';
import { registerDownloadCommand } from './commands/download.js';
import { registerSttCommand } from './commands/stt.js';
import { registerCommunityCommand } from './commands/community.js';

const program = new Command();

program
  .name('xe')
  .description('小鹅通学习平台 CLI 工具（支持课程、直播回放与鹅圈子）')
  .version('0.2.0');

registerLoginCommand(program);
registerCourseCommand(program);
registerDownloadCommand(program);
registerCommunityCommand(program);
registerSttCommand(program);

program.parse();
