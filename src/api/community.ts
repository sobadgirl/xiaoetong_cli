import type { AxiosInstance, AxiosResponse } from 'axios';
import { buildCookieHeader, type CatalogListData } from './course.js';

interface ApiResponse<T = unknown> {
  code: number;
  msg: string;
  data: T;
  forward_url?: string;
}

export interface CommunityAuthHeaders {
  appId: string;
  koToken: string;
  cookies?: Record<string, string>;
}

function makeHeaders(auth: CommunityAuthHeaders, json = false): Record<string, string> {
  const headers: Record<string, string> = {
    Cookie: buildCookieHeader(auth.koToken, auth.cookies),
    app_id: auth.appId,
    login_app_id: auth.appId,
    Accept: 'application/json, text/plain, */*',
  };
  if (json) {
    headers['Content-Type'] = 'application/json';
  }
  return headers;
}

// ── Community Info & Metadata ───────────────────────────────────────

export interface CommunitySummary {
  id: string;
  app_id: string;
  title: string;
  describe?: string;
  img_url?: string;
  feeds_count?: number;
  user_count?: number;
  created_at?: string;
  [key: string]: unknown;
}

export interface CommunityOwner {
  user_id?: string;
  nick_name?: string;
  wx_avatar?: string;
  [key: string]: unknown;
}

export interface CommunityInfoData {
  community?: CommunitySummary;
  owner?: CommunityOwner | null;
  rights?: Record<string, unknown>;
  config?: Record<string, unknown>;
  [key: string]: unknown;
}

export async function getMyCommunities(
  client: AxiosInstance,
  auth: CommunityAuthHeaders,
  options: { page?: number; pageSize?: number } = {},
): Promise<ApiResponse<{ list: Array<Record<string, unknown>> }>> {
  const { page = 1, pageSize = 20 } = options;
  const { data }: AxiosResponse<ApiResponse<{ list: Array<Record<string, unknown>> }>> =
    await client.get('/xe.community.community_service/small_community/my_community', {
      params: { from: 'index', page_index: page, page_size: pageSize },
      headers: makeHeaders(auth),
    });
  return data;
}

export async function getCommunityInfo(
  client: AxiosInstance,
  auth: CommunityAuthHeaders,
  communityId: string,
): Promise<ApiResponse<CommunityInfoData>> {
  const { data }: AxiosResponse<ApiResponse<CommunityInfoData>> = await client.post(
    '/xe.community.community/info/1.0.0',
    { app_id: auth.appId, community_id: communityId },
    { headers: makeHeaders(auth, true) },
  );
  return data;
}

export async function getCommunityOwner(
  client: AxiosInstance,
  auth: CommunityAuthHeaders,
  communityId: string,
): Promise<ApiResponse<{ owner?: CommunityOwner }>> {
  const { data }: AxiosResponse<ApiResponse<{ owner?: CommunityOwner }>> = await client.get(
    '/xe.community.community/owner/1.0.0',
    {
      params: { app_id: auth.appId, community_id: communityId },
      headers: makeHeaders(auth),
    },
  );
  return data;
}

export interface CommunityNavItem {
  id: string;
  navigation_id: string;
  navigation_name: string;
  bar_type: number;
  relation_list?: Array<{ tag_id: string; tag_name: string }>;
  [key: string]: unknown;
}

export async function getCommunityNavigations(
  client: AxiosInstance,
  auth: CommunityAuthHeaders,
  communityId: string,
): Promise<ApiResponse<CommunityNavItem[]>> {
  const { data }: AxiosResponse<ApiResponse<CommunityNavItem[]>> = await client.get(
    '/xe.community.community_service/small_community/get_community_navigation/2.0.0',
    {
      params: { app_id: auth.appId, community_id: communityId },
      headers: makeHeaders(auth),
    },
  );
  return data;
}

export async function getCommunityTags(
  client: AxiosInstance,
  auth: CommunityAuthHeaders,
  communityId: string,
): Promise<ApiResponse<{ community_tags?: unknown[]; recently_tags?: unknown[] }>> {
  const { data } = await client.get(
    '/xe.community.community_service/small_community/tags',
    {
      params: { app_id: auth.appId, community_id: communityId, type: 0 },
      headers: makeHeaders(auth),
    },
  );
  return data;
}

export async function getCommunityGroups(
  client: AxiosInstance,
  auth: CommunityAuthHeaders,
  communityId: string,
): Promise<ApiResponse<{ group_list?: Array<{ group_id: string; group_name: string; [key: string]: unknown }> }>> {
  const { data } = await client.get('/xe.community.user_group/group_list', {
    params: { app_id: auth.appId, community_id: communityId },
    headers: makeHeaders(auth),
  });
  return data;
}

export async function getCommunityClocks(
  client: AxiosInstance,
  auth: CommunityAuthHeaders,
  communityId: string,
): Promise<ApiResponse<Array<Record<string, unknown>>>> {
  const { data } = await client.get(
    '/xe.community.community_service/small_community/get_show_clock_apply_list',
    {
      params: { app_id: auth.appId, community_id: communityId },
      headers: makeHeaders(auth),
    },
  );
  return data;
}

export async function getCommunityCourseApplyList(
  client: AxiosInstance,
  auth: CommunityAuthHeaders,
  communityId: string,
): Promise<ApiResponse<Record<string, unknown>>> {
  const { data } = await client.get(
    '/xe.community.community/get_show_course_apply_list/1.0.0',
    {
      params: { app_id: auth.appId, community_id: communityId },
      headers: makeHeaders(auth),
    },
  );
  return data;
}

// ── Community Courses ───────────────────────────────────────────────

export interface CommunityCourseItem {
  course_id: string;
  title: string;
  img_url?: string;
  task_num?: number;
  desc?: string;
  learning_state?: number;
  learning_progress?: number;
  last_learning_course_id?: string;
  last_learning_course_title?: string;
  [key: string]: unknown;
}

export interface CommunityCourseListData {
  list: CommunityCourseItem[];
  total?: number;
  [key: string]: unknown;
}

export async function getCommunityCourses(
  client: AxiosInstance,
  auth: CommunityAuthHeaders,
  communityId: string,
  options: { page?: number; pageSize?: number } = {},
): Promise<ApiResponse<CommunityCourseListData>> {
  const { page = 1, pageSize = 50 } = options;
  const { data }: AxiosResponse<ApiResponse<CommunityCourseListData>> = await client.get(
    '/xe.community.course/h5/list',
    {
      params: {
        is_get_user_progress: 1,
        community_id: communityId,
        page,
        page_size: pageSize,
        is_select_all: 1,
      },
      headers: makeHeaders(auth),
    },
  );
  return data;
}

export async function getCommunitySubCourses(
  client: AxiosInstance,
  auth: CommunityAuthHeaders,
  courseId: string,
): Promise<ApiResponse<Array<{ sub_course_id?: string; title?: string; [key: string]: unknown }>>> {
  const { data } = await client.post(
    '/xe.community.community/xe.course.business.avoidlogin.e_course.sub.course.list/1.0.0',
    { bizData: { course_id: courseId, app_id: auth.appId } },
    { headers: makeHeaders(auth, true) },
  );
  return data;
}

export async function getCommunityCourseCatalog(
  client: AxiosInstance,
  auth: CommunityAuthHeaders,
  params: {
    communityId: string;
    courseId: string;
    pId?: string | number;
    page?: number;
    pageSize?: number;
    subCourseId?: string;
  },
): Promise<ApiResponse<CatalogListData>> {
  const {
    communityId,
    courseId,
    pId = 0,
    page = 1,
    pageSize = 50,
    subCourseId = '',
  } = params;

  const { data }: AxiosResponse<ApiResponse<CatalogListData>> = await client.post(
    '/xe.community.community/xe.course.business.avoidlogin.e_course.resource_catalog_list.get/1.0.0',
    {
      bizData: {
        app_id: auth.appId,
        course_id: courseId,
        order: 'asc',
        p_id: pId,
        page,
        page_size: pageSize,
        sub_course_id: subCourseId,
        resource_id: '',
        is_display_auth_sections: 0,
        community_id: communityId,
      },
    },
    { headers: makeHeaders(auth, true) },
  );
  return data;
}

// ── Community Feeds / Notices / Comments ────────────────────────────

export interface CommunityFeedFile {
  file_url?: string;
  file_name?: string;
  file_size?: number | string;
  [key: string]: unknown;
}

export interface CommunityFeedContent {
  text?: string;
  mix_records?: Array<{
    type?: string;
    content?: string;
    url?: string;
    img_url?: string;
    file_url?: string;
    file_name?: string;
    [key: string]: unknown;
  }>;
  audio_records?: Array<Record<string, unknown>>;
  [key: string]: unknown;
}

export interface CommunityFeedItem {
  id: string;
  app_id?: string;
  community_id?: string;
  title?: string;
  content?: CommunityFeedContent;
  org_content?: string;
  feeds_type?: number;
  apply_type?: string;
  user_id?: string;
  nick_name?: string;
  role_name?: string;
  is_chosen?: number;
  is_notice?: number;
  is_exercise?: number;
  zan_num?: number;
  comment_count?: number;
  share_num?: number;
  created_at?: string;
  show_time?: string;
  ip_place?: string;
  file_url?: string;
  file_name?: string;
  file_size?: number | string;
  file_json?: string | CommunityFeedFile[];
  tags?: Array<{ tag_id?: string; tag_name?: string }>;
  [key: string]: unknown;
}

export interface CommunityFeedsData {
  list: CommunityFeedItem[];
  total: number;
  return_feeds_num?: number;
  cursor?: string;
  [key: string]: unknown;
}

export async function getCommunityNotices(
  client: AxiosInstance,
  auth: CommunityAuthHeaders,
  communityId: string,
): Promise<ApiResponse<CommunityFeedItem[]>> {
  const { data }: AxiosResponse<ApiResponse<CommunityFeedItem[]>> = await client.get(
    '/xe.community.community_service/small_community/h5_get_notice_feeds',
    {
      params: { community_id: communityId, app_id: auth.appId },
      headers: makeHeaders(auth),
    },
  );
  return data;
}

export async function getCommunityFeeds(
  client: AxiosInstance,
  auth: CommunityAuthHeaders,
  params: {
    communityId: string;
    feedsListType?: string;
    orderFiled?: string;
    hideExercise?: number;
    page?: number;
    pageSize?: number;
    cursor?: string;
    createdStartAt?: string;
    createdEndAt?: string;
  },
): Promise<ApiResponse<CommunityFeedsData>> {
  const {
    communityId,
    feedsListType = '',
    orderFiled = 'created_at',
    hideExercise = 0,
    page = 1,
    pageSize = 20,
    cursor = '',
    createdStartAt = '',
    createdEndAt = '',
  } = params;

  const { data }: AxiosResponse<ApiResponse<CommunityFeedsData>> = await client.get(
    '/xe.community.community_service/small_community/xe.community/get_feeds_list/1.1.0',
    {
      params: {
        app_id: auth.appId,
        community_id: communityId,
        feeds_list_type: feedsListType,
        order_filed: orderFiled,
        hide_exercise: hideExercise,
        page,
        cursor,
        page_size: pageSize,
        created_start_at: createdStartAt,
        created_end_at: createdEndAt,
      },
      headers: makeHeaders(auth),
    },
  );
  return data;
}

export interface CommunityCommentItem {
  id?: string;
  user_id?: string;
  nick_name?: string;
  content?: string;
  created_at?: string;
  show_time?: string;
  zan_num?: number;
  reply_list?: CommunityCommentItem[];
  [key: string]: unknown;
}

export interface CommunityFeedDetailData {
  feedsDetail?: CommunityFeedItem;
  praise_list?: Array<Record<string, unknown>>;
  commentList?: {
    list?: CommunityCommentItem[];
    total_count?: number;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

export async function getCommunityFeedDetail(
  client: AxiosInstance,
  auth: CommunityAuthHeaders,
  params: {
    communityId: string;
    feedsId: string;
    commentOrder?: 'asc' | 'desc';
    page?: number;
    pageSize?: number;
    replyLimit?: number;
  },
): Promise<ApiResponse<CommunityFeedDetailData>> {
  const {
    communityId,
    feedsId,
    commentOrder = 'desc',
    page = 1,
    pageSize = 20,
    replyLimit = 10,
  } = params;

  const { data }: AxiosResponse<ApiResponse<CommunityFeedDetailData>> = await client.get(
    '/xe.community.community_service/small_community/h5_feeds_detail',
    {
      params: {
        feeds_id: feedsId,
        community_id: communityId,
        app_id: auth.appId,
        comment_order: commentOrder,
        page,
        page_size: pageSize,
        comment_order_filed: 'created_at',
        reply_limit: replyLimit,
      },
      headers: makeHeaders(auth),
    },
  );
  return data;
}

export async function getCommunityUserFeeds(
  client: AxiosInstance,
  auth: CommunityAuthHeaders,
  params: {
    communityId: string;
    feedsUserId: string;
    page?: number;
    pageSize?: number;
  },
): Promise<ApiResponse<CommunityFeedsData>> {
  const { communityId, feedsUserId, page = 1, pageSize = 20 } = params;
  const { data }: AxiosResponse<ApiResponse<CommunityFeedsData>> = await client.get(
    '/xe.community.community_service/small_community/get_user_feeds_list',
    {
      params: {
        app_id: auth.appId,
        community_id: communityId,
        feeds_user_id: feedsUserId,
        page,
        page_size: pageSize,
      },
      headers: makeHeaders(auth),
    },
  );
  return data;
}
