// お試しの入口。架空の名刺だけを返す。本物のデータにはつながっていない
import type { AccessEnv } from '../worker/auth';
import { fiction } from './fiction';
import { serve } from './serve';

export default serve<AccessEnv>('名刺アプリ（お試し・架空の名刺）', async () => fiction(Date.now()));
