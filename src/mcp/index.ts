// Claudeからつなぐ入口。名刺アプリとは別のWorkerで、同じデータベースを見るだけに使う
import { serve } from './serve';
import { load } from './store';

export default serve('名刺アプリ', load);
