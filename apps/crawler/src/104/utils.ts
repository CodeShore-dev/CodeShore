import { JobDetailOnHTML } from './@types';

export const isTheHost = (host: string) =>
  host === 'www.104.com.tw';

export const waitFordDetailPageSelector =
  '.job-description__content';

export function extractJobDetailOnHTML(): JobDetailOnHTML {
  const descriptionElement = document.querySelector(
    '.job-description__content',
  );
  const description = descriptionElement
    ? descriptionElement.innerHTML
        .replace(/ +/g, ' ')
        .replace(/\t+/g, '  ')
        .trim()
    : '';

  let requirement = '';
  const requirementElements = document.querySelectorAll(
    '.job-requirement .job-requirement-table__data p',
  );

  if (requirementElements.length > 0) {
    const parts = [];
    for (let i = 0; i < requirementElements.length; i++) {
      const cleaned = requirementElements[i]
        ? requirementElements[i].innerHTML
            .replace(/ +/g, ' ')
            .replace(/\t+/g, '  ')
            .trim()
        : '';
      if (cleaned) {
        parts.push(cleaned);
      }
    }
    requirement = parts.join('\n');
  } else {
    const requirementContainer = document.querySelector(
      '.job-requirement',
    );
    requirement = requirementContainer
      ? requirementContainer.innerHTML
          .replace(/ +/g, ' ')
          .replace(/\t+/g, '  ')
          .trim()
      : '';
  }

  let salary = '',
    tools = '';
  // 104 每個詳情頁都有「遠端工作」列:值為「完全遠端」、「部分遠端,<說明>」或空白
  // (無遠端)。找不到這一列時維持 null,代表版面可能改了,不要覆寫既有值。
  let remote: string | null = null;

  document.querySelectorAll('.list-row').forEach(el => {
    if (el.textContent?.startsWith('工作待遇')) {
      salary = el.textContent
        .trim()
        .replace(/工作待遇\s?/, '')
        .trimEnd();
      if (salary.includes('面議')) {
        salary = '面議';
      } else {
        const result =
          /(月|年)薪.*?元(以上)?/.exec(salary) ?? [];
        if (result && result[0]) {
          salary = result[0].replace('取得專屬你的薪水報告', '');
        }
      }
    } else if (el.textContent?.trim().startsWith('遠端工作')) {
      remote = el.textContent
        .trim()
        .replace(/^遠端工作s*/, '')
        .trim();
    } else if (el.textContent?.startsWith('擅長工具')) {
      tools = el.textContent
        .trim()
        .replace(/擅長工具\s?/, '')
        .trimEnd();
    }
  });

  const addressElement =
    document.querySelector('.job-address');
  let address = addressElement
    ? (addressElement.textContent?.trim() ?? '')
    : '';

  let [location] = /^.*?市.*?區/.exec(address) ?? [];
  location = location ?? address;

  return {
    description: [description, requirement, tools].join(
      '\n',
    ),
    salary,
    location,
    remote,
  };
}
