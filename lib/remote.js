'use strict';

/**
 * 可选：把整份数据同步到 Supabase（免费 Postgres 的 REST 接口）。
 *
 * 为什么需要它：免费云主机（Render / Koyeb 等）的本地磁盘是临时的，
 * 每次重启或重新部署都会清空。把数据落到 Supabase 之后，重启也不丢。
 *
 * 没配置环境变量时，本模块全部是空操作，本地 json 文件照常工作。
 *
 * 需要的环境变量：
 *   SUPABASE_URL   https://xxxx.supabase.co
 *   SUPABASE_KEY   service_role key（或带读写权限的 anon key）
 * 可选：
 *   SUPABASE_TABLE 默认 bridge_store
 */

const TABLE = process.env.SUPABASE_TABLE || 'bridge_store';
const ROW_ID = 'main';
const MAX_PUSH_BYTES = 4 * 1024 * 1024;

function readConfig() {
  const base = String(process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  const key = process.env.SUPABASE_KEY || process.env.SUPABASE_SERVICE_KEY || '';
  if (!base || !key) return null;
  return { endpoint: `${base}/rest/v1/${TABLE}`, key };
}

const CONFIG = readConfig();

function headers(key, extra) {
  return {
    apikey: key,
    Authorization: `Bearer ${key}`,
    'Content-Type': 'application/json',
    ...extra,
  };
}

async function pull() {
  if (!CONFIG) return null;
  const r = await fetch(`${CONFIG.endpoint}?id=eq.${ROW_ID}&select=payload`, {
    headers: headers(CONFIG.key),
  });
  if (!r.ok) throw new Error(`远端读取失败 HTTP ${r.status}: ${String(await r.text()).slice(0, 160)}`);
  const rows = await r.json();
  if (!Array.isArray(rows) || !rows.length) return null;
  const payload = rows[0].payload;
  return payload && typeof payload === 'object' && Array.isArray(payload.questions) ? payload : null;
}

async function push(db) {
  if (!CONFIG) return false;
  let body;
  try {
    body = JSON.stringify([{ id: ROW_ID, payload: db, updated_at: new Date().toISOString() }]);
  } catch (e) {
    console.error('[remote] 序列化失败', e.message);
    return false;
  }
  if (body.length > MAX_PUSH_BYTES) {
    console.error(`[remote] 数据已超过 ${MAX_PUSH_BYTES / 1048576}MB，已跳过远端同步`);
    return false;
  }
  try {
    const r = await fetch(`${CONFIG.endpoint}?on_conflict=id`, {
      method: 'POST',
      headers: headers(CONFIG.key, { Prefer: 'resolution=merge-duplicates,return=minimal' }),
      body,
    });
    if (!r.ok) {
      console.error(`[remote] 写入失败 HTTP ${r.status}: ${String(await r.text()).slice(0, 160)}`);
      return false;
    }
    return true;
  } catch (e) {
    console.error('[remote] 写入异常', e.message);
    return false;
  }
}

module.exports = {
  enabled: Boolean(CONFIG),
  table: TABLE,
  pull,
  push,
};
