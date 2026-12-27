import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const API_ORIGIN = (process.env.API_ORIGIN ?? 'https://twiggy-genie-mb3w.onrender.com').replace(
  /\/+$/,
  '',
);
const API_BASE = `${API_ORIGIN}/api/v1`;
const MCP_URL = process.env.MCP_URL ?? `${API_ORIGIN}/mcp`;
const useEvalToken = process.argv.includes('--use-eval-token');
const outIdx = process.argv.indexOf('--out');
const outPath = outIdx >= 0 ? process.argv[outIdx + 1] : null;

const REQUIRED_8_TOOLS = [
  'search_restaurants',
  'get_menu',
  'add_to_cart',
  'view_cart',
  'preview_order',
  'place_order',
  'track_order',
  'cancel_order',
];
const EXPECTED_13_TOOLS = [
  ...REQUIRED_8_TOOLS,
  'clear_cart',
  'update_cart_item',
  'get_profile',
  'get_order_history',
  'get_recommendations',
].sort();

const tag = crypto.randomBytes(5).toString('hex');
const emailA = `mcp-eval-a-${tag}@twiggy.local`;
const emailB = `mcp-eval-b-${tag}@twiggy.local`;
const pwdA = `McpEval!A#${tag}`;
const pwdB = `McpEval!B#${tag}`;

const checks = [];
function record(name, status, detail = '') {
  checks.push({ name, status, detail });
  console.log(`[${status}] ${name}${detail ? ` — ${detail}` : ''}`);
}

async function parseMcp(res) {
  const ct = res.headers.get('content-type') ?? '';
  const text = await res.text();
  if (ct.includes('text/event-stream')) {
    const dataLine = text.split(/\r?\n/).find((l) => l.startsWith('data: '));
    return dataLine ? JSON.parse(dataLine.slice(6)) : {};
  }
  return text ? JSON.parse(text) : {};
}

async function httpJson(url, opts = {}) {
  const res = await fetch(url, { signal: AbortSignal.timeout(45_000), ...opts });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, headers: res.headers, body };
}

let tokenA = '';
let tokenB = '';
let sessionA = '';
let sessionB = '';
let addressAId = '';
let canDeleteA = false;
let canDeleteB = false;
let rpcId = 1;

async function mcpRpc(method, params, token, sessionId) {
  const headers = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
    Authorization: `Bearer ${token}`,
  };
  if (sessionId) headers['mcp-session-id'] = sessionId;
  const t0 = performance.now();
  const res = await fetch(MCP_URL, {
    method: 'POST',
    headers,
    body: JSON.stringify({ jsonrpc: '2.0', id: rpcId++, method, params }),
    signal: AbortSignal.timeout(45_000),
  });
  const ms = Math.round(performance.now() - t0);
  const parsed = await parseMcp(res);
  return { status: res.status, ms, headers: res.headers, parsed };
}

async function callTool(name, args, token, sessionId) {
  const resp = await mcpRpc('tools/call', { name, arguments: args }, token, sessionId);
  const result = resp.parsed?.result ?? {};
  return {
    status: resp.status,
    ms: resp.ms,
    isError: Boolean(result.isError),
    data: result.structuredContent ?? {},
  };
}

try {
  // 1. Auth guardrails on /mcp
  const noAuth = await fetch(MCP_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
    signal: AbortSignal.timeout(30_000),
  });
  record(
    'missing_token_rejected',
    noAuth.status === 401 ? 'PASS' : 'FAIL',
    `status=${noAuth.status}`,
  );

  const badAuth = await fetch(MCP_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer not.a.valid.jwt' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
    signal: AbortSignal.timeout(30_000),
  });
  record(
    'invalid_token_rejected',
    badAuth.status === 401 ? 'PASS' : 'FAIL',
    `status=${badAuth.status}`,
  );

  // 2. Provision two isolated evaluation users (either /api/eval/token or standard /register)
  if (useEvalToken) {
    const tA = await httpJson(`${API_ORIGIN}/api/eval/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 500 }),
    });
    const tB = await httpJson(`${API_ORIGIN}/api/eval/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ diet: 'jain', allergens: ['dairy'], city: 'Mumbai', budget: 400 }),
    });
    tokenA = tA.body?.token ?? '';
    tokenB = tB.body?.token ?? '';
    record(
      'eval_token_provisioning',
      tA.status === 200 && tB.status === 200 && Boolean(tokenA) && Boolean(tokenB)
        ? 'PASS'
        : 'FAIL',
      `statusA=${tA.status} statusB=${tB.status}`,
    );
  } else {
    const rA = await httpJson(`${API_BASE}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: emailA, password: pwdA, fullName: 'MCP Eval A' }),
    });
    const rB = await httpJson(`${API_BASE}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: emailB, password: pwdB, fullName: 'MCP Eval B' }),
    });
    tokenA = rA.body?.data?.tokens?.accessToken ?? '';
    tokenB = rB.body?.data?.tokens?.accessToken ?? '';
    canDeleteA = Boolean(tokenA);
    canDeleteB = Boolean(tokenB);
    record(
      'temp_user_registration',
      rA.status === 201 && rB.status === 201 && canDeleteA && canDeleteB ? 'PASS' : 'FAIL',
      `statusA=${rA.status} statusB=${rB.status}`,
    );
    if (tokenA) {
      const hA = { Authorization: `Bearer ${tokenA}`, 'Content-Type': 'application/json' };
      await httpJson(`${API_BASE}/users/me/dietary-preferences`, {
        method: 'PUT',
        headers: hA,
        body: JSON.stringify({ codes: ['veg'] }),
      });
      await httpJson(`${API_BASE}/users/me/allergies`, {
        method: 'PUT',
        headers: hA,
        body: JSON.stringify({ items: [{ code: 'peanut', severity: 'SEVERE' }] }),
      });
    }
  }

  if (!tokenA || !tokenB) {
    throw new Error('Failed to obtain evaluation access tokens.');
  }

  // Create isolated delivery address for User A preview
  const addrRes = await httpJson(`${API_BASE}/users/me/addresses`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${tokenA}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      label: 'Eval Home',
      line1: '10 Evaluation Road',
      city: 'Bengaluru',
      country: 'IN',
      lat: 12.9716,
      lng: 77.5946,
      isDefault: true,
    }),
  });
  addressAId = addrRes.body?.data?.id ?? '';

  // 3. Initialize isolated MCP sessions & verify hijack rejection
  const initA = await mcpRpc(
    'initialize',
    {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 'round2-mcp-live-eval', version: '1.0' },
    },
    tokenA,
  );
  sessionA = initA.headers.get('mcp-session-id') ?? '';
  record(
    'mcp_initialize_user_a',
    initA.status === 200 && Boolean(sessionA) ? 'PASS' : 'FAIL',
    `status=${initA.status} ms=${initA.ms}`,
  );

  const initB = await mcpRpc(
    'initialize',
    {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 'round2-mcp-live-eval', version: '1.0' },
    },
    tokenB,
  );
  sessionB = initB.headers.get('mcp-session-id') ?? '';

  const hijack = await mcpRpc('tools/list', {}, tokenB, sessionA);
  record(
    'cross_user_session_hijack_blocked',
    hijack.status === 403 ? 'PASS' : 'FAIL',
    `status=${hijack.status}`,
  );

  // 4. Discover all 13 tools
  const listRes = await mcpRpc('tools/list', {}, tokenA, sessionA);
  const discovered = (listRes.parsed?.result?.tools ?? []).map((t) => t.name).sort();
  const hasAll13 =
    discovered.length === 13 && EXPECTED_13_TOOLS.every((name) => discovered.includes(name));
  record('tools_list_13_tools', hasAll13 ? 'PASS' : 'FAIL', `count=${discovered.length}`);

  // 5. search_restaurants + untrustedDataNotice
  const openSearch = await callTool(
    'search_restaurants',
    { availableOnly: true, limit: 10 },
    tokenA,
    sessionA,
  );
  const openRests = openSearch.data?.restaurants ?? [];
  record(
    'tool_search_restaurants_and_injection_notice',
    !openSearch.isError &&
      typeof openSearch.data?.untrustedDataNotice === 'string' &&
      openRests.length > 0
      ? 'PASS'
      : 'FAIL',
    `ms=${openSearch.ms} count=${openRests.length}`,
  );

  // 6. get_menu + dietary & allergen exclusion verification
  let safeDish = null;
  for (const r of openRests) {
    const menu = await callTool(
      'get_menu',
      {
        restaurantId: r.id,
        vegType: 'VEG',
        excludeAllergens: ['peanut'],
        availableOnly: true,
        limit: 20,
      },
      tokenA,
      sessionA,
    );
    if (!menu.isError) {
      const items = menu.data?.items ?? [];
      const anyViolation = items.some(
        (d) => d.vegType !== 'VEG' || (d.allergens ?? []).some((a) => a.code === 'peanut'),
      );
      if (items.length > 0 && !anyViolation) {
        safeDish = items[0];
        record(
          'tool_get_menu_diet_allergen_filter',
          'PASS',
          `restaurant=${r.id} items=${items.length} ms=${menu.ms}`,
        );
        break;
      }
      if (anyViolation) {
        record('tool_get_menu_diet_allergen_filter', 'FAIL', `violation in ${r.id}`);
        break;
      }
    }
  }
  if (!safeDish) {
    record('tool_get_menu_diet_allergen_filter', 'FAIL', 'no open veg non-peanut dish found');
  }

  // 7. Closed restaurant check (non-destructive)
  const closedList = await httpJson(`${API_BASE}/restaurants?limit=50`);
  const closedRest = (closedList.body?.data?.items ?? []).find((r) => !r.isCurrentlyOpen);
  if (closedRest) {
    const closedMenu = await callTool(
      'get_menu',
      { restaurantId: closedRest.id, limit: 1 },
      tokenA,
      sessionA,
    );
    const closedDish = (closedMenu.data?.items ?? [])[0];
    if (closedDish) {
      const blocked = await callTool(
        'add_to_cart',
        { dishId: closedDish.id, quantity: 1 },
        tokenA,
        sessionA,
      );
      record(
        'closed_restaurant_blocked',
        blocked.isError ? 'PASS' : 'FAIL',
        `restaurant=${closedRest.id} isError=${blocked.isError}`,
      );
    } else {
      record('closed_restaurant_blocked', 'SKIP', 'closed restaurant had no dish in page 1');
    }
  } else {
    record('closed_restaurant_blocked', 'SKIP', 'no closed restaurant in first 50 catalog items');
  }

  // 8. get_recommendations respects veg + peanut profile
  const recs = await callTool('get_recommendations', { limit: 10 }, tokenA, sessionA);
  const recItems = recs.data?.items ?? [];
  const recViolation = recItems.some(
    (d) => d.vegType !== 'VEG' || (d.allergens ?? []).some((a) => a.code === 'peanut'),
  );
  record(
    'allergen_and_diet_hard_filter_recs',
    !recs.isError && !recViolation ? 'PASS' : 'FAIL',
    `count=${recItems.length} violation=${recViolation} ms=${recs.ms}`,
  );

  // 9. add_to_cart ignores forged client price + view_cart isolation
  if (safeDish) {
    const expectedUnitPaise = Math.round(safeDish.price * 100);
    const added = await callTool(
      'add_to_cart',
      { dishId: safeDish.id, quantity: 2, price: 1, totalPaise: 1 },
      tokenA,
      sessionA,
    );
    const cartA = added.data?.cart ?? {};
    const priceIgnored = !added.isError && cartA.subtotalPaise === expectedUnitPaise * 2;
    record(
      'tool_add_to_cart_ignores_client_price',
      priceIgnored ? 'PASS' : 'FAIL',
      `dish=${safeDish.id} expectedPaise=${expectedUnitPaise * 2} actualPaise=${cartA.subtotalPaise}`,
    );

    const viewA = await callTool('view_cart', {}, tokenA, sessionA);
    const viewB = await callTool('view_cart', {}, tokenB, sessionB);
    const isolatedCart =
      !viewA.isError &&
      !viewB.isError &&
      (viewA.data?.cart?.itemCount ?? 0) === 2 &&
      (viewB.data?.cart?.itemCount ?? 0) === 0;
    record(
      'tool_view_cart_user_isolation',
      isolatedCart ? 'PASS' : 'FAIL',
      `itemsA=${viewA.data?.cart?.itemCount} itemsB=${viewB.data?.cart?.itemCount}`,
    );

    // 10. preview_order (NO real order placed!)
    const prev = await callTool(
      'preview_order',
      { addressId: addressAId, paymentMethod: 'COD' },
      tokenA,
      sessionA,
    );
    const previewObj = prev.data?.preview ?? {};
    const confirmationId = previewObj.confirmationId ?? '';
    const expiresMs = previewObj.expiresAt ? Date.parse(previewObj.expiresAt) - Date.now() : 0;
    record(
      'tool_preview_order_expiring_confirmation',
      !prev.isError &&
        confirmationId.startsWith('cfm_') &&
        expiresMs > 60_000 &&
        expiresMs <= 660_000
        ? 'PASS'
        : 'FAIL',
      `ms=${prev.ms} hasCfm=${confirmationId.startsWith('cfm_')} ttlSec=${Math.round(expiresMs / 1000)}`,
    );

    // 11. place_order explicitConfirm=false MUST fail
    const denyNoConfirm = await callTool(
      'place_order',
      { confirmationId: confirmationId || 'cfm_invalid', explicitConfirm: false },
      tokenA,
      sessionA,
    );
    record(
      'place_order_requires_explicit_confirm',
      denyNoConfirm.isError ? 'PASS' : 'FAIL',
      `isError=${denyNoConfirm.isError}`,
    );

    // 12. place_order with invalid confirmationId MUST fail (safe, zero real order placed)
    const denyInvalidCfm = await callTool(
      'place_order',
      { confirmationId: 'cfm_000000000000000000000000', explicitConfirm: true },
      tokenA,
      sessionA,
    );
    record(
      'place_order_invalid_confirmation_rejected',
      denyInvalidCfm.isError ? 'PASS' : 'FAIL',
      `isError=${denyInvalidCfm.isError}`,
    );

    await callTool('clear_cart', {}, tokenA, sessionA);
  }

  // 13. Explicitly mark live order-mutation tests skipped per no-real-order production safety policy
  record(
    'tool_place_order_real_execution',
    'SKIP',
    'skipped on live prod (no real orders policy); verified in tests/evaluations/mcp-contract-invariants.test.ts',
  );
  record(
    'tool_track_order_real_order',
    'SKIP',
    'skipped on live prod (no real orders policy); verified in tests/evaluations/mcp-contract-invariants.test.ts',
  );
  record(
    'tool_cancel_order_real_order',
    'SKIP',
    'skipped on live prod (no real orders policy); verified in tests/evaluations/mcp-contract-invariants.test.ts',
  );
} finally {
  if (tokenA && sessionA) {
    await fetch(MCP_URL, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenA}`, 'mcp-session-id': sessionA },
    }).catch(() => undefined);
    const postDel = await mcpRpc('tools/list', {}, tokenA, sessionA).catch(() => ({ status: 0 }));
    record(
      'mcp_session_delete_cleanup',
      postDel.status === 404 ? 'PASS' : 'FAIL',
      `postDeleteStatus=${postDel.status}`,
    );
  }
  if (tokenB && sessionB) {
    await fetch(MCP_URL, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenB}`, 'mcp-session-id': sessionB },
    }).catch(() => undefined);
  }
  if (tokenA && addressAId) {
    await fetch(`${API_BASE}/users/me/addresses/${addressAId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenA}` },
    }).catch(() => undefined);
  }
  for (const [label, canDel, tok, pwd] of [
    ['user_a', canDeleteA, tokenA, pwdA],
    ['user_b', canDeleteB, tokenB, pwdB],
  ]) {
    if (!canDel || !tok) continue;
    const del = await httpJson(`${API_BASE}/auth/delete-account`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentPassword: pwd, confirmation: 'DELETE' }),
    });
    const postMe = await httpJson(`${API_BASE}/auth/me`, {
      headers: { Authorization: `Bearer ${tok}` },
    });
    record(
      `cleanup_${label}`,
      del.status === 200 && postMe.status === 401 ? 'PASS' : 'FAIL',
      `delete=${del.status} postMe=${postMe.status}`,
    );
  }
}

const passed = checks.filter((c) => c.status === 'PASS').length;
const failed = checks.filter((c) => c.status === 'FAIL').length;
const skipped = checks.filter((c) => c.status === 'SKIP').length;
const report = {
  mode: 'live-mcp-non-destructive',
  mcpUrl: MCP_URL,
  apiOrigin: API_ORIGIN,
  useEvalToken,
  executedAt: new Date().toISOString(),
  summary: { total: checks.length, passed, failed, skipped },
  checks,
};
if (outPath) {
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
}
console.log(JSON.stringify(report.summary));
process.exit(failed > 0 ? 1 : 0);
