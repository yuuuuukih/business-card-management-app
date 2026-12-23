// 偽のClaude APIが返す、見本の読み取り結果（すべて架空）
import { emptyCardData, type CardData } from '../src/shared/model';

export const aiCard = (over: Partial<CardData> = {}): CardData => ({
  ...emptyCardData(),
  ja: { name: '見本 一郎', company: '株式会社みほん製作所', department: ['営業本部', '第一営業部'], title: '課長', address: '東京都架空区見本町 0-1-2' },
  kana: 'みほん いちろう',
  companyKana: 'みほんせいさくしょ',
  phones: [{ kind: '代表', value: '03-0000-0100' }],
  emails: ['mihon@example.co.jp'],
  urls: ['https://example.co.jp/'],
  seniority: '課長級',
  industry: '製造',
  occupation: '営業',
  rawText: '株式会社みほん製作所\n見本 一郎',
  ...over,
});

export const aiMessage = (data: unknown, stop = 'end_turn') => ({ id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-sonnet-5-6', content: [{ type: 'text', text: typeof data === 'string' ? data : JSON.stringify(data) }], stop_reason: stop, stop_sequence: null, usage: { input_tokens: 5000, output_tokens: 600 } });
