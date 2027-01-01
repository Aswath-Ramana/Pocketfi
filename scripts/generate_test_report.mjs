import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';

const TEST_ROOT = path.resolve(process.cwd(), 'test');
const MANIFEST_PATH = path.join(TEST_ROOT, 'manifest.json');
const AUTH_STATUS_PATH = path.join(TEST_ROOT, '.auth', 'status.json');
const REPORT_DIR = path.join(TEST_ROOT, 'report');
const REPORT_PATH = path.join(REPORT_DIR, 'index.html');

const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf-8'));
const sheetOrder = Object.keys(manifest.sheets);

let authStatus = null;
if (fs.existsSync(AUTH_STATUS_PATH)) {
  try {
    authStatus = JSON.parse(fs.readFileSync(AUTH_STATUS_PATH, 'utf-8'));
  } catch {
    authStatus = null;
  }
}

const allResults = [];
const sheetStats = [];

for (const sheet of sheetOrder) {
  const resultsFile = path.join(TEST_ROOT, sheet, 'results.json');
  let entries = [];
  if (fs.existsSync(resultsFile)) {
    try {
      entries = JSON.parse(fs.readFileSync(resultsFile, 'utf-8'));
    } catch {
      entries = [];
    }
  }
  const byId = new Map(entries.map((e) => [e.testId, e]));
  const manifestCases = manifest.cases.filter((c) => c.sheet === sheet);

  let pass = 0;
  let fail = 0;
  let skipped = 0;
  let blocked = 0;

  for (const mc of manifestCases) {
    const r = byId.get(mc.testId) || {
      testId: mc.testId,
      sheet,
      route: mc.route,
      title: mc.title,
      priority: mc.priority,
      launchGate: mc.launchGate,
      status: 'BLOCKED',
      durationMs: 0,
      screenshotPath: '',
      error: 'Not yet executed',
      notes: 'Missing from results.json',
    };
    if (r.status === 'PASS') pass++;
    else if (r.status === 'FAIL') fail++;
    else if (r.status === 'SKIPPED_PROD_ONLY') skipped++;
    else blocked++;

    let thumbDataUri = '';
    if (r.screenshotPath) {
      const fullImg = path.join(TEST_ROOT, r.screenshotPath);
      if (fs.existsSync(fullImg)) {
        try {
          const tmpJpg = path.join(os.tmpdir(), `pf_thumb_${process.pid}_${Math.random().toString(36).slice(2)}.jpg`);
          execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '62', '-Z', '900', fullImg, '--out', tmpJpg], { stdio: 'ignore' });
          thumbDataUri = 'data:image/jpeg;base64,' + fs.readFileSync(tmpJpg).toString('base64');
          fs.unlinkSync(tmpJpg);
        } catch {
          try {
            thumbDataUri = 'data:image/png;base64,' + fs.readFileSync(fullImg).toString('base64');
          } catch {
            thumbDataUri = '';
          }
        }
      }
    }
    allResults.push({ ...r, thumbDataUri });
  }

  sheetStats.push({
    sheet,
    total: manifestCases.length,
    pass,
    fail,
    skipped,
    blocked,
  });
}

const total = allResults.length;
const passed = allResults.filter((r) => r.status === 'PASS').length;
const failed = allResults.filter((r) => r.status === 'FAIL').length;
const skipped = allResults.filter((r) => r.status === 'SKIPPED_PROD_ONLY').length;
const blocked = allResults.filter((r) => r.status === 'BLOCKED').length;

const lgCases = allResults.filter((r) => String(r.launchGate).toLowerCase() === 'yes');
const lgExec = lgCases.filter((r) => r.status === 'PASS' || r.status === 'FAIL');
const lgPass = lgCases.filter((r) => r.status === 'PASS').length;
const lgPct = lgExec.length ? ((lgPass / lgExec.length) * 100).toFixed(1) : '0.0';

const payloadJson = JSON.stringify({
  generatedAt: new Date().toISOString(),
  authStatus,
  summary: { total, passed, failed, skipped, blocked, lgTotal: lgCases.length, lgPass, lgExec: lgExec.length, lgPct },
  sheetStats,
  results: allResults,
}).replace(/</g, '\\u003c');

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>PocketFi E2E Evidence Report (${total} Cases)</title>
<style>
  :root {
    --bg: #0b0d10;
    --panel: #13161b;
    --panel-2: #191d24;
    --border: #252b34;
    --text: #f3f4f6;
    --muted: #9ca3af;
    --pass: #10b981;
    --fail: #ef4444;
    --skip: #f59e0b;
    --block: #6b7280;
    --accent: #34d399;
  }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: var(--bg); color: var(--text); }
  .layout { display: grid; grid-template-columns: 270px 1fr; min-height: 100vh; }
  aside { background: var(--panel); border-right: 1px solid var(--border); padding: 18px 12px; position: sticky; top: 0; height: 100vh; overflow-y: auto; }
  aside h2 { font-size: 13px; text-transform: uppercase; letter-spacing: .08em; color: var(--muted); margin: 0 8px 10px; }
  .sheet-btn { width: 100%; display: flex; justify-content: space-between; align-items: center; gap: 8px; padding: 8px 10px; border: 0; border-radius: 8px; background: transparent; color: var(--text); font-size: 13px; cursor: pointer; text-align: left; }
  .sheet-btn:hover { background: var(--panel-2); }
  .sheet-btn.active { background: #1f2937; color: var(--accent); font-weight: 600; }
  .sheet-counts { font-size: 11px; color: var(--muted); white-space: nowrap; }
  .sheet-counts .f { color: var(--fail); font-weight: 700; }
  main { padding: 24px 28px 60px; max-width: 1400px; }
  header { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; flex-wrap: wrap; margin-bottom: 20px; }
  h1 { margin: 0; font-size: 24px; }
  .sub { color: var(--muted); font-size: 13px; margin-top: 4px; }
  .kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(155px, 1fr)); gap: 12px; margin-bottom: 20px; }
  .kpi { background: var(--panel); border: 1px solid var(--border); border-radius: 12px; padding: 14px 16px; }
  .kpi .label { font-size: 12px; color: var(--muted); }
  .kpi .val { font-size: 26px; font-weight: 700; margin-top: 4px; }
  .kpi.pass .val { color: var(--pass); }
  .kpi.fail .val { color: var(--fail); }
  .kpi.skip .val { color: var(--skip); }
  .kpi.block .val { color: var(--block); }
  .filters { display: flex; gap: 10px; flex-wrap: wrap; background: var(--panel); border: 1px solid var(--border); border-radius: 12px; padding: 12px; margin-bottom: 16px; align-items: center; }
  .filters input, .filters select { background: var(--panel-2); border: 1px solid var(--border); color: var(--text); border-radius: 8px; padding: 7px 10px; font-size: 13px; }
  .filters input { flex: 1; min-width: 220px; }
  .table-wrap { background: var(--panel); border: 1px solid var(--border); border-radius: 12px; overflow: hidden; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th, td { padding: 10px 12px; border-bottom: 1px solid var(--border); text-align: left; vertical-align: top; }
  th { background: var(--panel-2); color: var(--muted); font-weight: 600; font-size: 12px; text-transform: uppercase; letter-spacing: .04em; }
  .badge { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 700; }
  .badge.PASS { background: rgba(16,185,129,.16); color: #34d399; }
  .badge.FAIL { background: rgba(239,68,68,.16); color: #f87171; }
  .badge.SKIPPED_PROD_ONLY { background: rgba(245,158,11,.16); color: #fbbf24; }
  .badge.BLOCKED { background: rgba(107,114,128,.2); color: #d1d5db; }
  .thumb { width: 110px; height: 68px; object-fit: cover; border-radius: 6px; border: 1px solid var(--border); cursor: pointer; background: #000; }
  .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; }
  details { margin-top: 6px; }
  summary { cursor: pointer; color: #f87171; font-size: 12px; }
  pre { background: #090b0e; border: 1px solid var(--border); border-radius: 8px; padding: 10px; white-space: pre-wrap; word-break: break-word; font-size: 12px; color: #e5e7eb; max-height: 260px; overflow: auto; }
  .modal { position: fixed; inset: 0; background: rgba(0,0,0,.85); display: none; align-items: center; justify-content: center; padding: 24px; z-index: 999; }
  .modal.open { display: flex; }
  .modal-inner { max-width: 96vw; max-height: 94vh; display: flex; flex-direction: column; gap: 8px; }
  .modal-inner img { max-width: 94vw; max-height: 85vh; border-radius: 8px; border: 1px solid var(--border); background: #fff; }
  .modal-bar { display: flex; justify-content: space-between; align-items: center; color: #fff; font-size: 13px; }
  .close-btn { background: #ef4444; color: #fff; border: 0; border-radius: 6px; padding: 6px 12px; cursor: pointer; font-weight: 600; }
  .auth-bar { background: var(--panel); border: 1px solid var(--border); border-radius: 12px; padding: 10px 14px; font-size: 12px; color: var(--muted); margin-bottom: 16px; display: flex; gap: 18px; flex-wrap: wrap; }
  .auth-bar strong { color: var(--text); }
  @media (max-width: 900px) { .layout { grid-template-columns: 1fr; } aside { position: static; height: auto; border-right: 0; border-bottom: 1px solid var(--border); } }
</style>
</head>
<body>
<div class="layout">
  <aside>
    <h2>Sheets (28)</h2>
    <div id="sidebar"></div>
  </aside>
  <main>
    <header>
      <div>
        <h1>PocketFi Playwright Evidence Report</h1>
        <div class="sub" id="meta"></div>
      </div>
    </header>
    <div class="auth-bar" id="authBar"></div>
    <section class="kpis" id="kpis"></section>
    <div class="filters">
      <input id="search" type="search" placeholder="Search Test ID, title, route, or notes..." />
      <select id="statusFilter">
        <option value="ALL">All Statuses</option>
        <option value="PASS">PASS</option>
        <option value="FAIL">FAIL</option>
        <option value="SKIPPED_PROD_ONLY">SKIPPED_PROD_ONLY</option>
        <option value="BLOCKED">BLOCKED</option>
      </select>
      <select id="priorityFilter">
        <option value="ALL">All Priorities</option>
        <option value="Critical">Critical</option>
        <option value="High">High</option>
        <option value="Medium">Medium</option>
        <option value="Low">Low</option>
      </select>
      <select id="gateFilter">
        <option value="ALL">All Launch Gate</option>
        <option value="Yes">Launch Gate = Yes</option>
        <option value="No">Launch Gate = No</option>
      </select>
    </div>
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th style="width:120px;">Test ID</th>
            <th style="width:140px;">Status / Meta</th>
            <th>Title, Route &amp; Notes</th>
            <th style="width:130px;">Evidence</th>
          </tr>
        </thead>
        <tbody id="tbody"></tbody>
      </table>
    </div>
  </main>
</div>

<div class="modal" id="modal">
  <div class="modal-inner">
    <div class="modal-bar">
      <span id="modalTitle" class="mono"></span>
      <button class="close-btn" id="closeModal">Close</button>
    </div>
    <img id="modalImg" src="" alt="Screenshot preview" />
  </div>
</div>

<script>
const DATA = ${payloadJson};
let activeSheet = 'ALL';

const el = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');

el('meta').textContent = 'Generated ' + new Date(DATA.generatedAt).toLocaleString() + ' · ' + DATA.summary.total + ' test cases across 28 sheets';

if (DATA.authStatus) {
  const su = DATA.authStatus.standardUser;
  const au = DATA.authStatus.adminUser;
  el('authBar').innerHTML =
    '<div><strong>Env:</strong> ' + esc(DATA.authStatus.testEnv) + ' (' + esc(DATA.authStatus.baseUrl) + ')</div>' +
    '<div><strong>User:</strong> ' + esc(su.email) + ' (me=' + esc(su.meStatus) + ', ' + esc(su.dbStatus) + ')</div>' +
    '<div><strong>Admin:</strong> ' + esc(au.email) + ' (me=' + esc(au.meStatus) + ', isAdmin=' + esc(au.isAdmin) + ')</div>';
}

const s = DATA.summary;
el('kpis').innerHTML = [
  ['Total Cases', s.total, ''],
  ['Passed', s.passed, 'pass'],
  ['Failed', s.failed, 'fail'],
  ['Skipped (Prod Only)', s.skipped, 'skip'],
  ['Blocked', s.blocked, 'block'],
  ['Launch Gate Pass %', s.lgPct + '% (' + s.lgPass + '/' + s.lgExec + ')', 'pass'],
].map(([label, val, cls]) => '<div class="kpi ' + cls + '"><div class="label">' + label + '</div><div class="val">' + val + '</div></div>').join('');

function renderSidebar() {
  const allBtn = '<button class="sheet-btn ' + (activeSheet === 'ALL' ? 'active' : '') + '" data-sheet="ALL"><span>All Sheets</span><span class="sheet-counts">' + s.passed + '/' + s.total + (s.failed ? ' · <span class="f">' + s.failed + 'F</span>' : '') + '</span></button>';
  const items = DATA.sheetStats.map(st =>
    '<button class="sheet-btn ' + (activeSheet === st.sheet ? 'active' : '') + '" data-sheet="' + esc(st.sheet) + '">' +
    '<span>' + esc(st.sheet) + '</span>' +
    '<span class="sheet-counts">' + st.pass + '/' + st.total + (st.fail ? ' · <span class="f">' + st.fail + 'F</span>' : '') + '</span>' +
    '</button>'
  ).join('');
  el('sidebar').innerHTML = allBtn + items;
  el('sidebar').querySelectorAll('.sheet-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      activeSheet = btn.dataset.sheet;
      renderSidebar();
      renderRows();
    });
  });
}

function renderRows() {
  const q = el('search').value.trim().toLowerCase();
  const statusF = el('statusFilter').value;
  const prioF = el('priorityFilter').value;
  const gateF = el('gateFilter').value;

  const filtered = DATA.results.filter(r => {
    if (activeSheet !== 'ALL' && r.sheet !== activeSheet) return false;
    if (statusF !== 'ALL' && r.status !== statusF) return false;
    if (prioF !== 'ALL' && String(r.priority).toLowerCase() !== prioF.toLowerCase()) return false;
    if (gateF !== 'ALL' && String(r.launchGate).toLowerCase() !== gateF.toLowerCase()) return false;
    if (q) {
      const hay = (r.testId + ' ' + r.sheet + ' ' + r.title + ' ' + r.route + ' ' + (r.notes || '') + ' ' + (r.error || '')).toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (!filtered.length) {
    el('tbody').innerHTML = '<tr><td colspan="4" style="color:var(--muted); text-align:center; padding:28px;">No matching test cases.</td></tr>';
    return;
  }

  el('tbody').innerHTML = filtered.map(r => {
    const imgSrc = r.thumbDataUri || (r.screenshotPath ? '../' + r.screenshotPath : '');
    const errBlock = r.error ? '<details><summary>Show Error Details</summary><pre>' + esc(r.error) + '</pre></details>' : '';
    return '<tr>' +
      '<td class="mono"><strong>' + esc(r.testId) + '</strong><div style="color:var(--muted);font-size:11px;margin-top:4px;">' + esc(r.sheet) + '</div></td>' +
      '<td><span class="badge ' + esc(r.status) + '">' + esc(r.status) + '</span><div style="color:var(--muted);font-size:11px;margin-top:6px;">' + esc(r.priority || '-') + ' · LG: ' + esc(r.launchGate || 'No') + '</div><div style="color:var(--muted);font-size:11px;">' + (r.durationMs || 0) + ' ms</div></td>' +
      '<td><div style="font-weight:600;margin-bottom:4px;">' + esc(r.title) + '</div><div class="mono" style="color:var(--muted);margin-bottom:4px;">' + esc(r.route) + '</div>' + (r.notes ? '<div style="color:#d1d5db;font-size:12px;">' + esc(r.notes) + '</div>' : '') + errBlock + '</td>' +
      '<td>' + (imgSrc ? '<img class="thumb" loading="lazy" src="' + imgSrc + '" data-title="' + esc(r.testId + ' (' + r.status + ')') + '" alt="' + esc(r.testId) + '" />' : '<span style="color:var(--muted);font-size:11px;">—</span>') + '</td>' +
      '</tr>';
  }).join('');

  el('tbody').querySelectorAll('.thumb').forEach(img => {
    img.addEventListener('click', () => {
      el('modalImg').src = img.src;
      el('modalTitle').textContent = img.dataset.title;
      el('modal').classList.add('open');
    });
  });
}

el('closeModal').addEventListener('click', () => el('modal').classList.remove('open'));
el('modal').addEventListener('click', (e) => { if (e.target === el('modal')) el('modal').classList.remove('open'); });
['search', 'statusFilter', 'priorityFilter', 'gateFilter'].forEach(id => {
  el(id).addEventListener('input', renderRows);
  el(id).addEventListener('change', renderRows);
});

renderSidebar();
renderRows();
</script>
</body>
</html>
`;

fs.mkdirSync(REPORT_DIR, { recursive: true });
fs.writeFileSync(REPORT_PATH, html);
console.log(`Generated ${REPORT_PATH}`);
console.log(`Summary: total=${total} pass=${passed} fail=${failed} skipped_prod_only=${skipped} blocked=${blocked} lg=${lgPass}/${lgExec.length} (${lgPct}%)`);
