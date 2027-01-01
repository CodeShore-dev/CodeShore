import type { PuppeteerCrawlingContext } from 'crawlee';
import type { Page } from 'puppeteer';

import { JobDetailOnHTML } from './@types';

export const isTheHost = (host: string) => host === 'www.cake.me';

export const CAKE_HOMEPAGE_URL = 'https://www.cake.me/jobs?ref=navs_jobs';

/**
 * 導向清單頁(含分頁)的 job source URL 之前,先造訪 cake.me 首頁——模擬一般
 * 使用者「先進站再點進職缺搜尋頁」的瀏覽路徑,而非直接打搜尋頁網址,藉此降低
 * 被 Cloudflare 判定為爬蟲流量而擋下的機率。只套用在清單頁請求(無
 * `label`),詳情頁請求(`label === 'DETAIL'`)略過,避免每個職缺詳情都重複
 * 繞去首頁,徒增請求量又拖慢爬取速度。
 */
export const createHomepageWarmupHook =
  () =>
  async ({ request, page }: PuppeteerCrawlingContext): Promise<void> => {
    if (request.label === 'DETAIL') return;
    await page.goto(CAKE_HOMEPAGE_URL, { waitUntil: 'domcontentloaded' });
  };

async function clickDropdownButton(page: Page, buttonText: string): Promise<void> {
  await page.evaluate((text: string) => {
    const btn = [...document.querySelectorAll('button[class*="DropdownButton"]')].find(
      b => b.textContent?.trim() === text,
    );
    (btn as HTMLElement | undefined)?.click();
  }, buttonText);
}

async function clickLocationCity(page: Page, cityText: string): Promise<void> {
  await page.evaluate((city: string) => {
    const items = [...document.querySelectorAll('[class*="TranslatedFacetList"][class*="__list"] > [class*="__item"]')];
    const target = items.find(item => {
      const style = item.getAttribute('style') ?? '';
      const isCityLevel = style.includes('padding-left') && style.includes('32px');
      const text = item.querySelector('[class*="__text"]')?.textContent?.trim();
      return isCityLevel && text === city;
    });
    (target as HTMLElement | undefined)?.click();
  }, cityText);
}

/**
 * 點選 Cake.me 篩選條件:地點(台北市、新北市)與職務類別(軟體 > 全選)。
 * 由 `interceptListResponse` 在架設回應監聽器之前呼叫(`prepareListPage`),
 * 確保篩選過程產生的中間 API 回應不會被監聽器提早捕捉到。
 * 若 URL 已包含 `/for-it` 與 `locations=`,表示篩選條件已套用,直接返回。
 */
export async function applySearchFilters(page: Page): Promise<void> {
  const url = page.url();
  if (url.includes('/for-it') && url.includes('locations=')) return;

  await clickDropdownButton(page, '地點');
  await page.waitForSelector('[class*="TranslatedFacetList"][class*="__list"]', { timeout: 5000 });

  await clickLocationCity(page, '台北市');
  await new Promise<void>(r => setTimeout(r, 800));

  await clickLocationCity(page, '新北市');
  await new Promise<void>(r => setTimeout(r, 800));

  await page.keyboard.press('Escape');
  await new Promise<void>(r => setTimeout(r, 200));

  await clickDropdownButton(page, '職務類別');
  await page.waitForSelector('[class*="FacetList"][class*="__categoryList"]', { timeout: 5000 });

  await page.evaluate(() => {
    const cats = [...document.querySelectorAll('[class*="FacetList"][class*="__categoryText"]')];
    const sw = cats.find(el => el.textContent?.trim() === '軟體');
    (sw?.parentElement as HTMLElement | undefined)?.click();
  });
  await page.waitForSelector('[class*="FacetList"][class*="__nestedList"]', { timeout: 3000 }).catch(() => undefined);

  await page.evaluate(() => {
    const texts = [
      ...document.querySelectorAll('[class*="FacetList"][class*="__nestedList"] [class*="Checkbox"][class*="__text"]'),
    ];
    const all = texts.find(el => el.textContent?.trim() === '全選');
    (all?.parentElement as HTMLElement | undefined)?.click();
  });

  await page
    .waitForFunction(() => window.location.href.includes('/for-it') && window.location.href.includes('locations='), {
      timeout: 8000,
    })
    .catch(() => undefined);
}

/**
 * 點擊 Cake.me 分頁列的「下一頁」按鈕。
 * 回傳 `true` 表示已點擊且存在後續分頁,`false` 表示無下一頁按鈕。
 */
export async function clickNextPageButton(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const btn = document.querySelector(
      'a[class*="Pagination"][class*="__itemNavigation"]:not([class*="__itemDisabled"])',
    ) as HTMLAnchorElement | null;
    if (!btn) return false;
    btn.click();
    return true;
  });
}

// Cake 的 CSS module class 從 `ContentSection-module-scss-module__xxx__content`
// 改成 `YAkPFW_content` 這種「雜湊前綴 + 底線 + 名稱」的形式(2026-11 確認),
// 前綴每次改版都可能變,所以 selector 只比對結尾 `_name`。舊形式結尾是
// `__name`,同樣符合。
export const waitFordDetailPageSelector = '[class$=_contentSection] [class$=_content]';

/**
 * 在詳情頁裡執行(`page.evaluate`),所以不能引用這個函式外的任何東西,
 * 輔助函式都要寫在函式內。
 */
export function extractJobDetailOnHTML(): JobDetailOnHTML {
  // 內文優先讀 Next.js 的 `__NEXT_DATA__`:那是 Cake 自己的資料結構,不像
  // class 名稱會隨改版變動。`description` 與 `requirements` 就是頁面上
  // 「職缺描述」「職務需求」兩塊的 HTML。讀不到才退回 HTML 區塊。
  let jsonParts: string[] = [];
  try {
    const nextData = JSON.parse(document.getElementById('__NEXT_DATA__')?.textContent ?? '{}');
    const job = nextData?.props?.pageProps?.job;
    jsonParts = [job?.description, job?.requirements].filter(
      (x): x is string => typeof x === 'string' && x.trim() !== '',
    );
  } catch {
    jsonParts = [];
  }
  const htmlParts = [...document.querySelectorAll('[class$=_contentSection] [class$=_content]')].map(x => x.innerHTML);
  const description = (jsonParts.length > 0 ? jsonParts : htmlParts)
    .join('\n')
    .replace(/ +/g, ' ')
    .replace(/\t+/g, '  ')
    .trim();

  // 薪資刻意讀畫面上的文字(如「2,000,000 ~ 4,000,000 TWD / 年」「面議」),
  // 不讀 `__NEXT_DATA__` 的 salary_min/max:`parseSalary` 解析的是這個顯示格式。
  const salaryElem = document.querySelector('[class$=_salaryWrapper]');
  const salary = salaryElem ? (salaryElem.textContent?.trim() ?? '') : '';

  // 公司類型是公司資訊區裡帶公事包圖示(`i.fa-briefcase`)的那一列,例如
  // 「半導體」「軟體」。找法同下面的遠端資訊:往上找到第一個有文字的祖先。
  let company_type = '';
  for (const icon of document.querySelectorAll('i.fa-briefcase')) {
    let row: Element | null = icon.parentElement;
    while (row && !row.textContent?.trim()) row = row.parentElement;
    const text = row?.textContent?.trim() ?? '';
    if (text && text.length <= 30) {
      company_type = text;
      break;
    }
  }

  const locationElement = document.querySelector("a[href^='https://www.cake.me/jobs?location_list']");
  const location = locationElement ? (locationElement.textContent?.trim() ?? '') : '';

  // Cake 的遠端資訊是職缺資訊區裡帶房子圖示(`i.fa-house`)的那一列,文字為
  // 「100% 遠端工作」或「部分遠端工作」;沒有遠端選項的職缺不會出現這一列,
  // 所以找不到時回傳空字串(= 無遠端)。圖示外層包了幾層 tooltip 容器,往上
  // 找到第一個有文字的祖先就是整列。class 名稱是編譯後的雜湊值,不能拿來選。
  let remote = '';
  for (const icon of document.querySelectorAll('i.fa-house')) {
    let row: Element | null = icon.parentElement;
    while (row && !row.textContent?.trim()) row = row.parentElement;
    const text = row?.textContent?.trim() ?? '';
    // 長度上限避免 fa-house 出現在別處時,往上爬到整塊頁面內容而誤判。
    if (text.length <= 30 && /遠端|remote/i.test(text)) {
      remote = text;
      break;
    }
  }

  return {
    description,
    salary,
    location,
    company_type,
    remote,
  };
}
