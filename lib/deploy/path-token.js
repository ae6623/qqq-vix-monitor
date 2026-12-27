'use strict';

/* 部署接口路径令牌：网关剥离请求头时，把令牌编码进 /api/admin/t/<token>/... 路径。 */

const PREFIX = '/api/admin/t/';
const ADMIN_PREFIX = '/api/admin/';

function rewriteAdminPath(pathname, token) {
  const raw = String(pathname || '');
  const value = String(token || '').trim();
  if (!value || !raw.startsWith(ADMIN_PREFIX)) return raw;
  return PREFIX + encodeURIComponent(value) + raw.slice('/api/admin'.length);
}

function parseAdminPath(pathname) {
  const raw = String(pathname || '');
  if (!raw.startsWith(PREFIX)) return null;
  const rest = raw.slice(PREFIX.length);
  const slash = rest.indexOf('/');
  if (slash <= 0) return null;
  let token = '';
  try { token = decodeURIComponent(rest.slice(0, slash)); } catch { token = ''; }
  return { token, pathname: '/api/admin/' + rest.slice(slash + 1) };
}

module.exports = { PREFIX, rewriteAdminPath, parseAdminPath };
