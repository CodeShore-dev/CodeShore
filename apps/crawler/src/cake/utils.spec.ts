// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  CAKE_HOMEPAGE_URL,
  createHomepageWarmupHook,
  extractJobDetailOnHTML,
  isTheHost,
  waitFordDetailPageSelector,
} from './utils';

describe('isTheHost', () => {
  it('accepts the cake.me job listing host', () => {
    expect(isTheHost('www.cake.me')).toBe(true);
  });

  it('rejects any other host', () => {
    expect(isTheHost('www.104.com.tw')).toBe(false);
  });
});

describe('createHomepageWarmupHook', () => {
  it('visits the cake.me homepage before a list-page (unlabeled) request', async () => {
    const goto = vi.fn().mockResolvedValue(undefined);
    const hook = createHomepageWarmupHook();

    await hook({
      request: { label: undefined },
      page: { goto },
    } as any);

    expect(goto).toHaveBeenCalledWith(CAKE_HOMEPAGE_URL, {
      waitUntil: 'domcontentloaded',
    });
  });

  it('skips the homepage warm-up for DETAIL (job detail page) requests', async () => {
    const goto = vi.fn().mockResolvedValue(undefined);
    const hook = createHomepageWarmupHook();

    await hook({
      request: { label: 'DETAIL' },
      page: { goto },
    } as any);

    expect(goto).not.toHaveBeenCalled();
  });
});

// Markup modelled on a real Cake job page (2026-11): CSS module classes are
// `<hash>_<name>`, the job body is also in __NEXT_DATA__.
const nextData = (job: Record<string, unknown>) =>
  `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
    props: { pageProps: { job } },
  })}</script>`;

const CURRENT_CAKE_PAGE = `
  <div class="YAkPFW_contentSection"><div class="YAkPFW_content"><div class="vtMrTq_container"><p>HTML body</p></div></div></div>
  <div class="_8f0Pbq_jobInfo">
    <a href="https://www.cake.me/jobs?location_list%5B0%5D%5B0%5D=x">北投區, 台北市, 台灣</a>
    <div class="aa_row"><span><i class="fa fa-house"></i></span><span>部分遠端工作</span></div>
  </div>
  <div class="Xy12ab_salaryWrapper">2,000,000 ~ 4,000,000 TWD / 年</div>
  <div class="_16Kv_a_companyInfo">
    <div class="bb_item"><span><i class="fa fa-briefcase"></i></span><span>半導體</span></div>
    <div class="bb_item"><span><i class="fa fa-users"></i></span><span>1,001〜5,000人 人</span></div>
  </div>
`;

describe('extractJobDetailOnHTML (current Cake markup)', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('reads description + requirements from __NEXT_DATA__ and the rest from the page', () => {
    document.body.innerHTML =
      nextData({
        description: '<h1>Intro</h1>   <p>We   build</p>',
        requirements: '<ul><li>Go</li></ul>',
      }) + CURRENT_CAKE_PAGE;

    expect(extractJobDetailOnHTML()).toEqual({
      description: '<h1>Intro</h1> <p>We build</p>\n<ul><li>Go</li></ul>',
      salary: '2,000,000 ~ 4,000,000 TWD / 年',
      location: '北投區, 台北市, 台灣',
      company_type: '半導體',
      remote: '部分遠端工作',
    });
  });

  it('falls back to the HTML content sections when __NEXT_DATA__ is missing or has no body', () => {
    document.body.innerHTML = CURRENT_CAKE_PAGE;
    expect(extractJobDetailOnHTML().description).toBe('<div class="vtMrTq_container"><p>HTML body</p></div>');

    document.body.innerHTML = nextData({ description: '  ', requirements: null }) + CURRENT_CAKE_PAGE;
    expect(extractJobDetailOnHTML().description).toContain('HTML body');
  });

  it('survives a broken __NEXT_DATA__ payload', () => {
    document.body.innerHTML =
      '<script id="__NEXT_DATA__" type="application/json">{not json</script>' + CURRENT_CAKE_PAGE;
    expect(extractJobDetailOnHTML().description).toContain('HTML body');
  });

  it('still matches the old `Name-module-scss-module__hash__name` classes', () => {
    document.body.innerHTML = `
      <div class="ContentSection-module-scss-module__a1__contentSection"><div class="ContentSection-module-scss-module__a1__content"><p>old</p></div></div>
      <div class="JobDescriptionRightColumn-module-scss-module__b2__salaryWrapper">面議</div>
    `;
    const detail = extractJobDetailOnHTML();
    expect(detail.description).toBe('<p>old</p>');
    expect(detail.salary).toBe('面議');
    expect(document.querySelector(waitFordDetailPageSelector)).not.toBeNull();
  });

  it('returns empty strings when the page has none of the fields', () => {
    document.body.innerHTML = '<div>nothing here</div>';
    expect(extractJobDetailOnHTML()).toEqual({
      description: '',
      salary: '',
      location: '',
      company_type: '',
      remote: '',
    });
  });
});
