import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import chalk from 'chalk';
import ora from 'ora';
import {
  getCommunityClocks,
  getCommunityCourseCatalog,
  getCommunityCourses,
  getCommunityFeedDetail,
  getCommunityFeeds,
  getCommunityGroups,
  getCommunityInfo,
  getCommunityNavigations,
  getCommunityNotices,
  getCommunityOwner,
  getCommunitySubCourses,
  getCommunityTags,
  getCommunityUserFeeds,
  type CommunityAuthHeaders,
  type CommunityCourseItem,
  type CommunityFeedFile,
  type CommunityFeedItem,
} from '../api/community.js';
import type { CatalogItem } from '../api/course.js';
import { getToken } from '../config/store.js';
import { formatDuration, resolveOutputDir, sanitizeFileName } from '../utils/path.js';
import {
  flattenLessons,
  getAllAttendCourses,
  getH5AuthContext,
  getResourceTypeName,
  renderTree,
  type CourseTreeNode,
  type H5AuthContext,
} from './course.js';
import {
  downloadAttachment,
  downloadBatchWithContext,
  downloadWithContext,
  type DownloadContext,
  type DownloadOptions,
} from './download.js';

interface CommunitySession {
  h5: H5AuthContext;
  auth: CommunityAuthHeaders;
}

async function getCommunitySession(communityId: string): Promise<CommunitySession> {
  const h5 = await getH5AuthContext(communityId);
  return {
    h5,
    auth: {
      appId: h5.course.app_id,
      koToken: h5.koToken,
      cookies: h5.cookies,
    },
  };
}

function handleError(err: unknown, json?: boolean): never {
  const msg = err instanceof Error ? err.message : String(err);
  if (json) {
    console.log(JSON.stringify({ error: msg }));
  } else {
    console.error(chalk.red(`错误: ${msg}`));
  }
  process.exit(1);
}

// ── List Communities ────────────────────────────────────────────────

export async function listCommunities(options: { json?: boolean } = {}): Promise<void> {
  const token = getToken();
  if (!token) {
    handleError('未登录。运行 "xe login" 登录。', options.json);
  }

  const spinner = options.json ? null : ora('正在获取圈子列表...').start();

  try {
    const all = await getAllAttendCourses(token);
    const communities = all.filter(
      (item) => item.resource_type === 7 || item.resource_id.startsWith('c_'),
    );

    if (options.json) {
      console.log(JSON.stringify({
        total: communities.length,
        list: communities.map((c) => ({
          community_id: c.resource_id,
          app_id: c.app_id,
          title: c.title || '无标题',
          shop_name: c.shop_name ?? '',
          progress: c.progress ?? 0,
        })),
      }, null, 2));
      return;
    }

    if (communities.length === 0) {
      spinner?.info('暂无已加入的圈子。');
      return;
    }

    spinner?.succeed(chalk.green(`已获取 ${communities.length} 个圈子`));
    for (let i = 0; i < communities.length; i++) {
      const c = communities[i];
      console.log(`${chalk.gray(`${i + 1}.`)} ${chalk.white(c.title)} ${chalk.cyan('[圈子]')}`);
      console.log(`   ${chalk.gray(c.resource_id)}  ${chalk.gray(`app_id=${c.app_id}`)}`);
    }
  } catch (err) {
    spinner?.fail(chalk.red('获取圈子列表失败'));
    handleError(err, options.json);
  }
}

// ── Community Info ──────────────────────────────────────────────────

export async function showCommunityInfo(
  communityId: string,
  options: { json?: boolean } = {},
): Promise<void> {
  const spinner = options.json ? null : ora('正在获取圈子信息...').start();

  try {
    const { h5, auth } = await getCommunitySession(communityId);
    const [infoRes, ownerRes, navRes, tagsRes, groupsRes, clocksRes, coursesRes] =
      await Promise.all([
        getCommunityInfo(h5.h5Client, auth, communityId),
        getCommunityOwner(h5.h5Client, auth, communityId).catch(() => null),
        getCommunityNavigations(h5.h5Client, auth, communityId).catch(() => null),
        getCommunityTags(h5.h5Client, auth, communityId).catch(() => null),
        getCommunityGroups(h5.h5Client, auth, communityId).catch(() => null),
        getCommunityClocks(h5.h5Client, auth, communityId).catch(() => null),
        getCommunityCourses(h5.h5Client, auth, communityId, { page: 1, pageSize: 50 }).catch(() => null),
      ]);

    const community = infoRes.data?.community;
    const owner = ownerRes?.data?.owner || infoRes.data?.owner || null;
    const navs = navRes?.data || [];
    const tags = tagsRes?.data || {};
    const groups = groupsRes?.data?.group_list || [];
    const clocks = clocksRes?.data || [];
    const courses = coursesRes?.data?.list || [];

    if (options.json) {
      console.log(JSON.stringify({
        community_id: communityId,
        app_id: auth.appId,
        title: community?.title || h5.course.title,
        describe: community?.describe || '',
        user_count: community?.user_count ?? null,
        feeds_count: community?.feeds_count ?? null,
        created_at: community?.created_at ?? null,
        owner: owner ? { user_id: owner.user_id, nick_name: owner.nick_name } : null,
        navigations: navs,
        tags,
        groups,
        clocks,
        courses_count: courses.length,
      }, null, 2));
      return;
    }

    spinner?.succeed(chalk.green(`圈子「${community?.title || h5.course.title}」信息获取成功`));
    console.log(chalk.bold.white(community?.title || h5.course.title) + chalk.cyan(' [圈子]'));
    console.log(chalk.gray(`  圈子 ID : ${communityId}`));
    console.log(chalk.gray(`  店铺 ID : ${auth.appId}`));
    if (owner?.nick_name) console.log(chalk.gray(`  圈主    : ${owner.nick_name}`));
    if (community?.user_count !== undefined) {
      console.log(chalk.gray(`  成员数  : ${community.user_count}  |  动态数: ${community.feeds_count ?? '-'}  |  课程数: ${courses.length}`));
    }
    if (community?.describe) {
      console.log(chalk.gray(`  简介    : ${community.describe}`));
    }
    if (navs.length > 0) {
      console.log();
      console.log(chalk.bold('导航栏目:'));
      for (const n of navs) {
        console.log(`  - ${n.navigation_name} ${chalk.gray(`(${n.navigation_id})`)}`);
      }
    }
    if (groups.length > 0) {
      console.log();
      console.log(chalk.bold(`分组 (${groups.length}): `) + chalk.gray(groups.map((g) => g.group_name).join(', ')));
    }
    if (clocks.length > 0) {
      console.log(chalk.bold(`打卡入口: ${clocks.length}`));
    }
  } catch (err) {
    spinner?.fail(chalk.red('获取圈子信息失败'));
    handleError(err, options.json);
  }
}

// ── Navigations ─────────────────────────────────────────────────────

export async function showCommunityNavs(
  communityId: string,
  options: { json?: boolean } = {},
): Promise<void> {
  const spinner = options.json ? null : ora('正在获取圈子导航...').start();
  try {
    const { h5, auth } = await getCommunitySession(communityId);
    const res = await getCommunityNavigations(h5.h5Client, auth, communityId);
    if (res.code !== 0) {
      throw new Error(`获取导航失败: ${res.msg}`);
    }
    const navs = res.data || [];
    if (options.json) {
      console.log(JSON.stringify({ community_id: communityId, total: navs.length, list: navs }, null, 2));
      return;
    }
    spinner?.succeed(chalk.green(`共 ${navs.length} 个导航栏目`));
    for (let i = 0; i < navs.length; i++) {
      const n = navs[i];
      console.log(`${chalk.gray(`${i + 1}.`)} ${n.navigation_name}  ${chalk.gray(n.navigation_id)}`);
    }
  } catch (err) {
    spinner?.fail(chalk.red('获取导航失败'));
    handleError(err, options.json);
  }
}

// ── Community Courses & Catalog Tree ────────────────────────────────

async function fetchAllCommunityCourses(
  h5: H5AuthContext,
  auth: CommunityAuthHeaders,
  communityId: string,
): Promise<CommunityCourseItem[]> {
  const all: CommunityCourseItem[] = [];
  let page = 1;
  const pageSize = 50;
  while (true) {
    const res = await getCommunityCourses(h5.h5Client, auth, communityId, { page, pageSize });
    if (res.code !== 0) {
      throw new Error(`获取圈子课程列表失败: ${res.msg || `code=${res.code}`}`);
    }
    const list = res.data?.list || [];
    all.push(...list);
    if (list.length < pageSize || (res.data?.total !== undefined && all.length >= res.data.total)) {
      break;
    }
    page++;
  }
  return all;
}

export async function showCommunityCourses(
  communityId: string,
  options: { json?: boolean } = {},
): Promise<void> {
  const spinner = options.json ? null : ora('正在获取圈子课程列表...').start();
  try {
    const { h5, auth } = await getCommunitySession(communityId);
    const list = await fetchAllCommunityCourses(h5, auth, communityId);

    if (options.json) {
      console.log(JSON.stringify({
        community_id: communityId,
        community_title: h5.course.title,
        app_id: auth.appId,
        total: list.length,
        list: list.map((c) => ({
          course_id: c.course_id,
          title: c.title,
          task_num: c.task_num ?? 0,
          learning_progress: c.learning_progress ?? 0,
          desc: c.desc ?? '',
          last_learning_course_id: c.last_learning_course_id ?? '',
          last_learning_course_title: c.last_learning_course_title ?? '',
        })),
      }, null, 2));
      return;
    }

    if (list.length === 0) {
      spinner?.info('该圈子暂无课程。');
      return;
    }

    spinner?.succeed(chalk.green(`「${h5.course.title}」共 ${list.length} 门课程`));
    console.log(chalk.bold.white(h5.course.title) + chalk.cyan(' [圈子]'));
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      const idx = chalk.gray(`${String(i + 1).padStart(2, ' ')}.`);
      const tasks = c.task_num !== undefined ? chalk.gray(` (${c.task_num}任务)`) : '';
      const progress = (c.learning_progress ?? 0) > 0
        ? chalk.yellow(` ${c.learning_progress}%`)
        : '';
      console.log(`${idx} ${chalk.white(c.title)}${tasks}${progress}`);
      console.log(`    ${chalk.gray(c.course_id)}`);
    }
  } catch (err) {
    spinner?.fail(chalk.red('获取圈子课程列表失败'));
    handleError(err, options.json);
  }
}

async function buildCommunityCourseTree(
  h5: H5AuthContext,
  auth: CommunityAuthHeaders,
  communityId: string,
  courseId: string,
  pId: string | number,
  subCourseId = '',
): Promise<CourseTreeNode[]> {
  const pageSize = 50;
  let page = 1;
  const allItems: CatalogItem[] = [];

  while (true) {
    const res = await getCommunityCourseCatalog(h5.h5Client, auth, {
      communityId,
      courseId,
      pId,
      page,
      pageSize,
      subCourseId,
    });
    if (res.code !== 0) {
      throw new Error(`获取圈子课程目录失败: ${res.msg}`);
    }
    const list = res.data?.list || [];
    allItems.push(...list);
    if (list.length === 0 || list.length < pageSize) break;
    page++;
  }

  const nodes: CourseTreeNode[] = [];
  for (const item of allItems) {
    const node: CourseTreeNode = {
      id: item.chapter_id,
      resourceId: item.resource_id,
      title: (item.resource_title || (item.chapter_title as string) || '').trim(),
      type: item.chapter_type === 1 ? 'chapter' : 'lesson',
      resourceType: item.resource_type,
      progress: item.learn_progress ?? 0,
      sectionNum: item.section_num,
      duration: typeof item.video_length === 'number' ? item.video_length : undefined,
      children: [],
    };
    if (item.chapter_type === 1) {
      node.children = await buildCommunityCourseTree(
        h5,
        auth,
        communityId,
        courseId,
        item.chapter_id,
        subCourseId,
      );
    }
    nodes.push(node);
  }
  return nodes;
}

async function loadCommunityCourseFullTree(
  h5: H5AuthContext,
  auth: CommunityAuthHeaders,
  communityId: string,
  courseId: string,
): Promise<{ courseTitle: string; tree: CourseTreeNode[]; lessons: CourseTreeNode[] }> {
  const courses = await fetchAllCommunityCourses(h5, auth, communityId).catch(() => []);
  const matched = courses.find((c) => c.course_id === courseId);
  const courseTitle = matched?.title || courseId;

  const subRes = await getCommunitySubCourses(h5.h5Client, auth, courseId).catch(() => null);
  const subCourses = Array.isArray(subRes?.data) ? subRes!.data : [];

  let tree: CourseTreeNode[] = [];
  if (subCourses.length > 0) {
    for (const sub of subCourses) {
      const subId = String(sub.sub_course_id || sub.id || '');
      const children = await buildCommunityCourseTree(h5, auth, communityId, courseId, 0, subId);
      tree.push({
        id: subId,
        resourceId: subId,
        title: String(sub.title || subId),
        type: 'chapter',
        resourceType: 0,
        progress: 0,
        sectionNum: flattenLessons(children).length,
        children,
      });
    }
  } else {
    tree = await buildCommunityCourseTree(h5, auth, communityId, courseId, 0);
  }

  return { courseTitle, tree, lessons: flattenLessons(tree) };
}

function renderCommunityTree(nodes: CourseTreeNode[], counter = { n: 0 }, indent = ''): void {
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    const isLast = i === nodes.length - 1;
    const connector = isLast ? '└── ' : '├── ';
    const nextIndent = indent + (isLast ? '    ' : '│   ');

    if (node.type === 'chapter') {
      const sectionInfo = node.sectionNum ? chalk.gray(` (${node.sectionNum}课时)`) : '';
      console.log(`${indent}${connector}${chalk.bold.cyan(node.title)}${sectionInfo}`);
      if (node.children.length > 0) {
        renderCommunityTree(node.children, counter, nextIndent);
      }
    } else {
      counter.n++;
      const num = chalk.gray(`${String(counter.n).padStart(2, '0')}.`);
      const typeName = getResourceTypeName(node.resourceType);
      const dur = formatDuration(node.duration);
      const durTag = dur ? chalk.gray(` ${dur}`) : '';
      const progress = node.progress > 0
        ? (node.progress >= 100 ? chalk.green(' ✓') : chalk.yellow(` ${node.progress}%`))
        : '';
      console.log(`${indent}${connector}${num} ${node.title} ${chalk.gray(`[${typeName}]`)}${durTag}${progress}  ${chalk.gray(node.resourceId || node.id)}`);
    }
  }
  void renderTree;
}

export async function showCommunityCourseTree(
  communityId: string,
  courseId: string,
  options: { json?: boolean } = {},
): Promise<void> {
  const spinner = options.json ? null : ora('正在获取圈子课程目录...').start();
  try {
    const { h5, auth } = await getCommunitySession(communityId);
    const { courseTitle, tree, lessons } = await loadCommunityCourseFullTree(
      h5,
      auth,
      communityId,
      courseId,
    );

    if (options.json) {
      console.log(JSON.stringify({
        community_id: communityId,
        course_id: courseId,
        title: courseTitle,
        total_lessons: lessons.length,
        tree,
        lessons: lessons.map((l, idx) => ({
          index: idx + 1,
          id: l.resourceId || l.id,
          title: l.title,
          resource_type: l.resourceType,
          resource_type_name: getResourceTypeName(l.resourceType),
          duration_seconds: l.duration ?? null,
          duration_text: formatDuration(l.duration),
          progress: l.progress,
        })),
      }, null, 2));
      return;
    }

    spinner?.succeed(chalk.green(`「${courseTitle}」目录获取成功 (${lessons.length} 课时)`));
    console.log(chalk.bold.white(courseTitle) + chalk.cyan(` [${courseId}]`));
    renderCommunityTree(tree);
  } catch (err) {
    spinner?.fail(chalk.red('获取圈子课程目录失败'));
    handleError(err, options.json);
  }
}

// ── Feeds, Notices, Detail & Files ──────────────────────────────────

function extractFeedFiles(feed: CommunityFeedItem): CommunityFeedFile[] {
  const files: CommunityFeedFile[] = [];
  if (feed.file_url) {
    files.push({
      file_url: feed.file_url,
      file_name: feed.file_name,
      file_size: feed.file_size,
    });
  }
  if (feed.file_json) {
    try {
      const parsed = typeof feed.file_json === 'string'
        ? JSON.parse(feed.file_json)
        : feed.file_json;
      if (Array.isArray(parsed)) {
        for (const f of parsed) {
          if (f && typeof f === 'object' && (f as CommunityFeedFile).file_url) {
            files.push(f as CommunityFeedFile);
          }
        }
      }
    } catch { /* ignore invalid JSON */ }
  }
  const mix = feed.content?.mix_records;
  if (Array.isArray(mix)) {
    for (const m of mix) {
      if (m?.file_url) {
        files.push({ file_url: m.file_url, file_name: m.file_name });
      }
    }
  }
  const seen = new Set<string>();
  return files.filter((f) => {
    const u = f.file_url || '';
    if (!u || seen.has(u)) return false;
    seen.add(u);
    return true;
  });
}

function summarizeFeedText(feed: CommunityFeedItem, maxLen = 120): string {
  const raw = (feed.title || feed.content?.text || feed.org_content || '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/?[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!raw) return '(无文本内容)';
  return raw.length > maxLen ? `${raw.slice(0, maxLen)}…` : raw;
}

function htmlToPlainText(raw: string): string {
  return raw
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<\/?[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function formatFeedForJson(feed: CommunityFeedItem): Record<string, unknown> {
  return {
    id: feed.id,
    title: feed.title ?? '',
    author: feed.nick_name ?? '',
    user_id: feed.user_id ?? '',
    role_name: feed.role_name ?? '',
    created_at: feed.created_at ?? feed.show_time ?? '',
    is_chosen: Boolean(feed.is_chosen),
    is_notice: Boolean(feed.is_notice),
    is_exercise: Boolean(feed.is_exercise),
    zan_num: feed.zan_num ?? 0,
    comment_count: feed.comment_count ?? 0,
    share_num: feed.share_num ?? 0,
    text: feed.content?.text ?? feed.org_content ?? '',
    tags: feed.tags ?? [],
    files: extractFeedFiles(feed),
    media_count: Array.isArray(feed.content?.mix_records) ? feed.content!.mix_records!.length : 0,
  };
}

export async function showCommunityNotices(
  communityId: string,
  options: { json?: boolean } = {},
): Promise<void> {
  const spinner = options.json ? null : ora('正在获取置顶/公告动态...').start();
  try {
    const { h5, auth } = await getCommunitySession(communityId);
    const res = await getCommunityNotices(h5.h5Client, auth, communityId);
    if (res.code !== 0) throw new Error(`获取公告失败: ${res.msg}`);
    const list = res.data || [];

    if (options.json) {
      console.log(JSON.stringify({ community_id: communityId, total: list.length, list: list.map(formatFeedForJson) }, null, 2));
      return;
    }

    if (list.length === 0) {
      spinner?.info('暂无置顶公告。');
      return;
    }
    spinner?.succeed(chalk.green(`共 ${list.length} 条置顶/公告动态`));
    for (let i = 0; i < list.length; i++) {
      const f = list[i];
      console.log(`${chalk.gray(`${i + 1}.`)} ${chalk.white(summarizeFeedText(f, 100))}`);
      console.log(`   ${chalk.gray(`${f.id} | ${f.nick_name || '未知'} | ${f.created_at || f.show_time || ''} | 赞${f.zan_num ?? 0} 评${f.comment_count ?? 0}`)}`);
    }
  } catch (err) {
    spinner?.fail(chalk.red('获取公告失败'));
    handleError(err, options.json);
  }
}

export interface ShowFeedsOptions {
  nav?: string;
  order?: string;
  pageSize?: number;
  limit?: number;
  all?: boolean;
  includeExercise?: boolean;
  json?: boolean;
}

export async function showCommunityFeeds(
  communityId: string,
  options: ShowFeedsOptions = {},
): Promise<void> {
  const spinner = options.json ? null : ora('正在获取圈子动态...').start();
  try {
    const { h5, auth } = await getCommunitySession(communityId);
    const pageSize = Math.min(options.pageSize ?? 20, 50);
    const limit = options.all ? Infinity : (options.limit ?? pageSize);
    const collected: CommunityFeedItem[] = [];
    let cursor = '';
    let page = 1;

    while (collected.length < limit) {
      const fetchSize = Math.min(pageSize, limit - collected.length);
      const res = await getCommunityFeeds(h5.h5Client, auth, {
        communityId,
        feedsListType: options.nav ?? '',
        orderFiled: options.order ?? 'created_at',
        hideExercise: options.includeExercise ? 0 : 1,
        page,
        pageSize: fetchSize,
        cursor,
      });
      if (res.code !== 0) {
        throw new Error(`获取动态失败: ${res.msg}`);
      }
      const list = res.data?.list || [];
      if (list.length === 0) break;
      collected.push(...list);

      const nextCursor = res.data?.cursor || '';
      if (!nextCursor || nextCursor === cursor || list.length < fetchSize) {
        break;
      }
      cursor = nextCursor;
      page++;
      if (spinner) spinner.text = `正在获取圈子动态... (已拉取 ${collected.length} 条)`;
    }

    const finalFeeds = collected.slice(0, limit === Infinity ? collected.length : limit);
    if (options.json) {
      console.log(JSON.stringify({
        community_id: communityId,
        nav: options.nav ?? null,
        total: finalFeeds.length,
        last_cursor: cursor || null,
        list: finalFeeds.map(formatFeedForJson),
      }, null, 2));
      return;
    }

    if (finalFeeds.length === 0) {
      spinner?.info('未获取到动态。');
      return;
    }

    spinner?.succeed(chalk.green(`已获取 ${finalFeeds.length} 条动态`));
    for (let i = 0; i < finalFeeds.length; i++) {
      const f = finalFeeds[i];
      const badges = [
        f.is_notice ? chalk.yellow('[置顶]') : '',
        f.is_chosen ? chalk.magenta('[精华]') : '',
        extractFeedFiles(f).length > 0 ? chalk.cyan(`[附件:${extractFeedFiles(f).length}]`) : '',
      ].filter(Boolean).join(' ');
      console.log(`${chalk.gray(`${String(i + 1).padStart(2, ' ')}.`)} ${badges ? badges + ' ' : ''}${chalk.white(summarizeFeedText(f, 100))}`);
      console.log(`    ${chalk.gray(`${f.id} | ${f.nick_name || '未知'} | ${f.created_at || f.show_time || ''} | 赞${f.zan_num ?? 0} 评${f.comment_count ?? 0}`)}`);
    }
  } catch (err) {
    spinner?.fail(chalk.red('获取圈子动态失败'));
    handleError(err, options.json);
  }
}

export async function showCommunityFeedDetail(
  communityId: string,
  feedsId: string,
  options: { commentsPage?: number; commentsSize?: number; json?: boolean } = {},
): Promise<void> {
  const spinner = options.json ? null : ora('正在获取动态详情...').start();
  try {
    const { h5, auth } = await getCommunitySession(communityId);
    const res = await getCommunityFeedDetail(h5.h5Client, auth, {
      communityId,
      feedsId,
      page: options.commentsPage ?? 1,
      pageSize: options.commentsSize ?? 20,
    });
    if (res.code !== 0) {
      throw new Error(`获取动态详情失败: ${res.msg}`);
    }
    const detail = res.data?.feedsDetail;
    const comments = res.data?.commentList?.list || [];
    const totalComments = res.data?.commentList?.total_count ?? comments.length;

    if (!detail) {
      throw new Error('未找到该动态');
    }

    const files = extractFeedFiles(detail);

    if (options.json) {
      console.log(JSON.stringify({
        community_id: communityId,
        feeds_id: feedsId,
        detail: formatFeedForJson(detail),
        files,
        comments_total: totalComments,
        comments,
      }, null, 2));
      return;
    }

    spinner?.succeed(chalk.green('动态详情获取成功'));
    console.log(chalk.bold.white(detail.title || '(无标题)'));
    console.log(chalk.gray(`ID: ${detail.id} | 作者: ${detail.nick_name || '未知'} | 时间: ${detail.created_at || detail.show_time || ''} | 赞: ${detail.zan_num ?? 0} | 评论: ${totalComments}`));
    console.log();
    console.log(htmlToPlainText(detail.content?.text || detail.org_content || '(无正文)'));

    if (files.length > 0) {
      console.log();
      console.log(chalk.bold(`附件 (${files.length}):`));
      for (const f of files) {
        console.log(`  - ${f.file_name || '未命名附件'}  ${chalk.gray(f.file_url || '')}`);
      }
    }

    if (comments.length > 0) {
      console.log();
      console.log(chalk.bold(`评论 (${comments.length}/${totalComments}):`));
      for (const c of comments) {
        console.log(`  ${chalk.cyan(c.nick_name || '匿名')} ${chalk.gray(c.created_at || c.show_time || '')}: ${c.content || ''}`);
        if (Array.isArray(c.reply_list)) {
          for (const r of c.reply_list) {
            console.log(`    ↳ ${chalk.gray(r.nick_name || '匿名')}: ${r.content || ''}`);
          }
        }
      }
    }
  } catch (err) {
    spinner?.fail(chalk.red('获取动态详情失败'));
    handleError(err, options.json);
  }
}

export async function showCommunityUserFeeds(
  communityId: string,
  feedsUserId: string,
  options: { page?: number; pageSize?: number; json?: boolean } = {},
): Promise<void> {
  const spinner = options.json ? null : ora('正在获取成员动态...').start();
  try {
    const { h5, auth } = await getCommunitySession(communityId);
    const res = await getCommunityUserFeeds(h5.h5Client, auth, {
      communityId,
      feedsUserId,
      page: options.page ?? 1,
      pageSize: options.pageSize ?? 20,
    });
    if (res.code !== 0) {
      throw new Error(`获取成员动态失败: ${res.msg}`);
    }
    const list = res.data?.list || [];
    if (options.json) {
      console.log(JSON.stringify({
        community_id: communityId,
        user_id: feedsUserId,
        total: list.length,
        list: list.map(formatFeedForJson),
      }, null, 2));
      return;
    }
    spinner?.succeed(chalk.green(`已获取 ${list.length} 条动态`));
    for (let i = 0; i < list.length; i++) {
      const f = list[i];
      console.log(`${chalk.gray(`${i + 1}.`)} ${summarizeFeedText(f, 100)}`);
      console.log(`   ${chalk.gray(`${f.id} | ${f.created_at || f.show_time || ''} | 赞${f.zan_num ?? 0} 评${f.comment_count ?? 0}`)}`);
    }
  } catch (err) {
    spinner?.fail(chalk.red('获取成员动态失败'));
    handleError(err, options.json);
  }
}

export async function downloadCommunityFeedFiles(
  communityId: string,
  feedsId: string,
  options: { outputDir?: string; json?: boolean } = {},
): Promise<void> {
  try {
    const { h5, auth } = await getCommunitySession(communityId);
    const res = await getCommunityFeedDetail(h5.h5Client, auth, {
      communityId,
      feedsId,
      page: 1,
      pageSize: 1,
    });
    if (res.code !== 0 || !res.data?.feedsDetail) {
      throw new Error(`获取动态详情失败: ${res.msg}`);
    }
    const detail = res.data.feedsDetail;
    const files = extractFeedFiles(detail);
    if (files.length === 0) {
      throw new Error('该动态没有可下载的附件');
    }

    const outDir = resolveOutputDir(
      options.outputDir,
      join(sanitizeFileName(h5.course.title || communityId), '附件', feedsId),
    );
    mkdirSync(outDir, { recursive: true });

    const results: Array<{ name: string; path: string; sizeBytes: number; skipped: boolean }> = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const url = f.file_url!;
      const fallbackName = url.split('?')[0].split('/').pop() || `file_${i + 1}`;
      const fileName = sanitizeFileName(f.file_name || fallbackName);
      const destPath = join(outDir, fileName);
      const r = await downloadAttachment(url, destPath, fileName, options.json);
      results.push({ name: fileName, ...r });
    }

    if (options.json) {
      console.log(JSON.stringify({ community_id: communityId, feeds_id: feedsId, output_dir: outDir, files: results }, null, 2));
    }
  } catch (err) {
    handleError(err, options.json);
  }
}

// ── Download Community Course Videos ────────────────────────────────

export async function downloadCommunityVideo(
  communityId: string,
  courseId: string,
  lessonId: string | undefined,
  options: DownloadOptions = {},
): Promise<void> {
  try {
    const { h5, auth } = await getCommunitySession(communityId);
    const { courseTitle, lessons } = await loadCommunityCourseFullTree(h5, auth, communityId, courseId);

    const ctx: DownloadContext = {
      appId: auth.appId,
      userId: h5.course.user_id || '',
      title: courseTitle,
      h5Client: h5.h5Client,
      koToken: h5.koToken,
      cookies: h5.cookies,
    };

    if (options.all || options.range || !lessonId) {
      const batch = lessons.map((l, idx) => ({
        index: idx + 1,
        id: l.resourceId || l.id,
        title: l.title,
        resourceType: l.resourceType,
      }));
      await downloadBatchWithContext(ctx, courseId, batch, options);
      return;
    }

    const res = await downloadWithContext(ctx, courseId, lessonId, options);
    if (options.json) {
      console.log(JSON.stringify(res, null, 2));
    }
  } catch (err) {
    handleError(err, options.json);
  }
}
