import { createSyncRouter } from '@codeshore/sync-core';

import { ExistingJob } from '../@types';
import { PersistItem, sourceRegistry, syncRepository } from '../persistence';
import { JobDetailOnHTML, JobOnAPI, JobsAPIResponse } from './@types';
import { buildPersistItem } from './formatter';
import { applySearchFilters, clickNextPageButton, extractJobDetailOnHTML, waitFordDetailPageSelector } from './utils';

export const parsePagination = (response: JobsAPIResponse) => ({
  currentPage: response.current_page,
  totalPages: response.total_pages,
  totalEntries: response.total_entries,
});

// 搜尋結果裡混有導向外部網站的職缺(`job_source: 'external'`),它們沒有
// `path` 與 `page`(公司),無法組出 Cake 詳情頁網址。不濾掉的話,後面
// `transformItem` 讀 `job.page.path` 會丟錯,整個清單頁的職缺都被跳過。
const hasCakeDetailPage = (x: Partial<JobOnAPI>): x is JobOnAPI =>
  typeof x.path === 'string' && x.path !== '' && typeof x.page?.path === 'string' && x.page.path !== '';

export const extractItems = (response: JobsAPIResponse) =>
  response.data.filter(hasCakeDetailPage).map(x => ({
    ...x,
    id: x.path,
  }));

export const createHandler = (
  allGroupKeywords: string[],
  totalSourceCount?: number,
  knownPageFloors?: Map<string, number>,
  useUiFilters = false,
) =>
  createSyncRouter<JobsAPIResponse, JobOnAPI & { id: string }, JobDetailOnHTML, PersistItem, ExistingJob>({
    totalSourceCount,
    knownPageFloors,
    matchListResponse: (url: string) => url.includes('/api/client/v1/jobs/search'),
    ...(useUiFilters
      ? {
          prepareListPage: applySearchFilters,
          clickToNextPage: clickNextPageButton,
        }
      : {}),
    parsePagination,
    extractItems,
    transformItem: job => ({
      ...job,
      url: `https://www.cake.me/companies/${job.page.path}/jobs/${job.path}`,
      title: job.title,
    }),
    detailPageWaitSelector: waitFordDetailPageSelector,
    extractDetailOnHTML: extractJobDetailOnHTML,
    buildPersistItem: buildPersistItem(allGroupKeywords),
    resolveBatchSize: response => response.per_page,
    repository: syncRepository,
    sourceRegistry,
  });
