import { isJobRemoteType, parseRemoteType } from './remote-type';

describe('parseRemoteType', () => {
  it.each([
    ['完全遠端', 'full'],
    ['100% 遠端工作', 'full'],
    ['Fully remote', 'full'],
    ['部分遠端，Hybrid Working Model', 'partial'],
    ['部分遠端工作', 'partial'],
    ['Partially remote', 'partial'],
    ['', 'none'],
    ['   ', 'none'],
    ['需配合出差', 'none'],
  ])('classifies %j as %s', (raw, expected) => {
    expect(parseRemoteType(raw)).toBe(expected);
  });

  it('returns null when the remote information was not found', () => {
    expect(parseRemoteType(null)).toBeNull();
    expect(parseRemoteType(undefined)).toBeNull();
  });
});

describe('isJobRemoteType', () => {
  it('accepts only the three DB values', () => {
    expect(isJobRemoteType('full')).toBe(true);
    expect(isJobRemoteType('partial')).toBe(true);
    expect(isJobRemoteType('none')).toBe(true);
    expect(isJobRemoteType('remote')).toBe(false);
    expect(isJobRemoteType(null)).toBe(false);
  });
});
