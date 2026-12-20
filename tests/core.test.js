'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const { server, parseCli, normalizePort } = require('../server');
let base;

function read(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }
function browser(files) {
  const values = new Map();
  const localStorage = {
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) { values.set(key, String(value)); },
    removeItem(key) { values.delete(key); },
    clear() { values.clear(); }
  };
  const sandbox = {
    console, Promise, localStorage,
    setTimeout, clearTimeout, setInterval, clearInterval,
    CustomEvent: function (type, options) { this.type = type; this.detail = options && options.detail; },
    dispatchEvent() {}, addEventListener() {}, removeEventListener() {}
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  for (const file of files) vm.runInContext(read(file), sandbox, { filename: file });
  return { sandbox, localStorage, values };
}
function alarmContext() { return browser(['js/data.js', 'js/fenglin-data.js', 'js/alarm-api.js']); }
function networkContext() { return browser(['js/data.js', 'js/fenglin-data.js', 'js/campus-calendar.js', 'js/data-source.js', 'js/network-data.js']); }

test.before(async () => {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  base = 'http://127.0.0.1:' + server.address().port;
});
test.after(async () => {
  if (server.listening) await new Promise(resolve => server.close(resolve));
});

test('页面只含数字孪生，五校区默认枫林且全部脚本均为本地资源', () => {
  const html = read('index.html');
  assert.equal((html.match(/data-net="/g) || []).length, 7);
  assert.equal((html.match(/data-campus="/g) || []).length, 5);
  assert.match(html, /id="twinCampusBtn"[^>]*>枫林 ▾/);
  assert.ok(html.indexOf('data-campus="fenglin"') < html.indexOf('data-campus="ml_south"'));
  for (const id of ['sec-twin', 'twinOverviewStage', 'twinTimeline', 'alarmBtn', 'themeSwitcherMount']) assert.ok(html.includes('id="' + id + '"'));
  assert.ok(!/sec-map|sec-survey|sec-insight|admin|AMap|echarts|twinCards|campus-routes|survey-data|realtime|emergency-notify/.test(html));
  assert.ok(html.indexOf('js/vendor/Water.js') < html.indexOf('js/vendor/GLTFLoader.js'), '模型加载器必须使用同版本本地依赖');
  assert.ok(html.indexOf('js/data.js') < html.indexOf('js/fenglin-data.js'), '枫林点位必须在原点位之后追加');
  assert.ok(html.indexOf('js/fenglin-data.js') < html.indexOf('js/network-data.js'), '网络层必须读取完整五校区点位');
  assert.ok(html.indexOf('js/twin-overview.js') < html.indexOf('js/twin-app.js'), '启动脚本必须先加载三维模块');
  assert.ok(html.indexOf('js/response-ui.js') < html.indexOf('js/twin-app.js'), '启动脚本必须先加载应急处置模块');
  const urls = Array.from(html.matchAll(/<(?:script|link)\b[^>]+(?:src|href)="([^"]+)"/g), m => m[1]);
  assert.ok(urls.length > 10);
  for (const url of urls) {
    if (url.startsWith('data:')) continue;
    assert.ok(!/^https?:\/\//.test(url), '外部资源：' + url);
    assert.ok(fs.existsSync(path.join(ROOT, url.split(/[?#]/)[0])), '资源不存在：' + url);
  }
});

test('原 67 点保持不变，枫林追加 16 点且坐标、ID 与校历依赖正确', () => {
  const original = browser(['js/data.js']).sandbox.spots;
  const { sandbox } = browser(['js/data.js', 'js/fenglin-data.js', 'js/campus-calendar.js']);
  assert.equal(original.length, 67);
  assert.equal(sandbox.spots.length, 83);
  assert.equal(new Set(sandbox.spots.map(x => x.id)).size, 83);
  assert.deepEqual(JSON.parse(JSON.stringify(sandbox.spots.slice(0, 67))), JSON.parse(JSON.stringify(original)));
  const counts = {};
  for (const spot of sandbox.spots) {
    const key = spot.campus + '/' + spot.area;
    counts[key] = (counts[key] || 0) + 1;
    assert.ok(Number.isFinite(spot.lng) && Number.isFinite(spot.lat));
    assert.ok(!String(spot.id).startsWith('sur-'));
  }
  assert.deepEqual(counts, { '麦庐园/南区': 28, '麦庐园/北区': 4, '蛟桥园/南区': 10, '蛟桥园/北区': 25, '枫林校区/主校区': 16 });
  const fenglin = sandbox.FenglinData;
  assert.equal(fenglin.spots.length, 16);
  assert.equal(new Set(fenglin.spots.map(x => x.modelId)).size, 16);
  assert.ok(fenglin.spots.every(x => x.id.startsWith('fl_') && x.campus === '枫林校区' && x.area === '主校区'));
  assert.ok(!fenglin.spots.some(x => x.modelId === 'FL-CLINIC' || /校医/.test(x.name)));
  assert.equal(fenglin.origin.lng, 115.835701);
  assert.equal(fenglin.origin.lat, 28.732972);
  assert.equal(fenglin.scale, 0.22);
  assert.equal(fenglin.sourceVersion, 'fenglin-campus-v08');
  assert.equal(fenglin.modelUrl, 'assets/models/fenglin-campus-v08.glb');
  assert.equal(fenglin.modelBytes, fs.statSync(path.join(ROOT, fenglin.modelUrl)).size);
  assert.equal(fenglin.modelTriangles, 223300);
  assert.equal(fenglin.modelMeshes, 356);
  assert.equal(fenglin.modelPrimitives, 456);
  assert.ok(fenglin.spots.every(x => x.footprints.length > 0 && x.footprints.every(poly => poly.length >= 3)));
  assert.ok(fenglin.spots.filter(x => x.geometryKind === 'building').every(x => x.footprints.length > 0));
  assert.ok(fenglin.roads.some(x => x.path) && fenglin.roads.some(x => !x.path));
  assert.ok(fenglin.roads.some(x => x.junctionConnector));
  assert.ok(sandbox.calendarData.nodes.length >= 10);
  assert.equal(typeof sandbox.surroundingSpots, 'undefined');
});

test('人工三类报警全部立即 confirmed 并可读取完整记录', async () => {
  const { sandbox, values } = alarmContext();
  assert.deepEqual(Object.keys(sandbox.AlarmAPI).sort(), ['getStatus', 'list', 'submit']);
  for (const type of ['fire', 'stampede', 'medical']) {
    const result = await sandbox.AlarmAPI.submit({ type, source: 'user', campus: 'ml_south', spotId: 'ml_j1', ts: 1700000000000, note: '现场模拟' });
    assert.equal(result.status, 'confirmed');
    const record = await sandbox.AlarmAPI.getStatus(result.id);
    assert.equal(record.status, 'confirmed');
    assert.equal(record.type, type);
    assert.equal(record.spotId, 'ml_j1');
  }
  const records = await sandbox.AlarmAPI.list({ campus: 'ml_south' });
  assert.equal(records.length, 3);
  assert.ok(values.has('zxsj_twin_alarms'));
  assert.ok(!values.has('zxsj66_alarms'));
});

test('枫林三类报警立即 confirmed，且拒绝原校区点位冒充枫林点位', async () => {
  const { sandbox } = alarmContext();
  for (const type of ['fire', 'stampede', 'medical']) {
    const submitted = await sandbox.AlarmAPI.submit({ type, source: 'user', campus: 'fenglin', spotId: 'fl_qingyun', note: '枫林本地模拟' });
    assert.equal(submitted.status, 'confirmed');
    const record = await sandbox.AlarmAPI.getStatus(submitted.id);
    assert.equal(record.campus, 'fenglin');
    assert.equal(record.spotId, 'fl_qingyun');
    assert.equal(record.status, 'confirmed');
  }
  assert.equal((await sandbox.AlarmAPI.list({ campus: 'fenglin' })).length, 3);
  await assert.rejects(sandbox.AlarmAPI.submit({ type: 'fire', source: 'user', campus: 'fenglin', spotId: 'ml_j1' }), /不属于当前校区/);
  await assert.rejects(sandbox.AlarmAPI.submit({ type: 'fire', source: 'user', campus: 'ml_south', spotId: 'fl_qingyun' }), /不属于当前校区/);
});

test('报警校验拒绝审核来源、跨校区点位、非法 AI 类型和个人信息', async () => {
  const { sandbox } = alarmContext();
  const valid = { type: 'fire', source: 'user', campus: 'ml_south', spotId: 'ml_j1' };
  await assert.rejects(sandbox.AlarmAPI.submit({ ...valid, source: 'admin' }), /来源无效/);
  await assert.rejects(sandbox.AlarmAPI.submit({ ...valid, spotId: 'jq_tw' }), /不属于当前校区/);
  await assert.rejects(sandbox.AlarmAPI.submit({ ...valid, source: 'ai', type: 'medical' }), /仅生成火灾/);
  await assert.rejects(sandbox.AlarmAPI.submit({ ...valid, note: '电话 13800138000' }), /个人信息/);
  await assert.rejects(sandbox.AlarmAPI.submit({ ...valid, note: 'x'.repeat(121) }), /120/);
  const ai = await sandbox.AlarmAPI.submit({ type: 'fire', source: 'ai', campus: 'ml_south', spotId: 'ml_tsg' });
  assert.equal(ai.status, 'confirmed');
});

test('拥挤度与七类网络是确定性本地模拟，无远程开关', async () => {
  const { sandbox } = networkContext();
  const date = new Date(2026, 9, 14);
  const a = sandbox.ZXSJ.DataSource.getCrowd('ml_yst', 720, date);
  const b = sandbox.ZXSJ.DataSource.getCrowd('ml_yst', 720, date);
  assert.deepEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)));
  assert.equal(a.source, 'simulation');
  assert.ok(a.n > 0 && a.level > 60);
  const weather = sandbox.ZXSJ.DataSource.getWeather();
  assert.equal(weather.isLive, false);
  assert.equal(weather.source, 'demo');
  const results = await Promise.all([
    sandbox.NetworkData.getLife('ml_south', 720), sandbox.NetworkData.getEdu('ml_south', 720),
    sandbox.NetworkData.getTraffic('ml_south', 720), sandbox.NetworkData.getWifi('ml_south', 720),
    sandbox.NetworkData.getTeachers('ml_south', 720), sandbox.NetworkData.getRisk('ml_south', 720),
    sandbox.NetworkData.getFlow('ml_south', 720)
  ]);
  assert.equal(results.length, 7);
  assert.ok(results[0].canteens.length > 0);
  assert.ok(results[1].classrooms.length > 0);
  assert.ok(results[2].bikes.length > 0);
  assert.ok(results[3].buildings.length > 0);
  assert.ok(results[4].teachers.length > 0);
  assert.ok(Array.isArray(results[5].warnings.fire));
  assert.ok(results[6].roads.length > 0);
  assert.equal(results[5].warningMeta.weather.source, 'demo');
  assert.equal(sandbox.NetworkData.__USE_REAL_API__, undefined);
});

test('枫林七类网络与模拟处置资产完整，全部保持确定性本地模拟', async () => {
  const { sandbox } = networkContext();
  const ND = sandbox.NetworkData;
  assert.deepEqual(Array.from(ND.CAMPUSES), ['fenglin', 'ml_south', 'ml_north', 'jq_south', 'jq_north']);
  assert.equal(ND.spotsOf('fenglin').length, 16);
  const results = await Promise.all([
    ND.getLife('fenglin', 720), ND.getEdu('fenglin', 720), ND.getTraffic('fenglin', 720),
    ND.getWifi('fenglin', 720), ND.getTeachers('fenglin', 720), ND.getRisk('fenglin', 720), ND.getFlow('fenglin', 720)
  ]);
  assert.equal(results.length, 7);
  assert.ok(results[0].canteens.length > 0);
  assert.ok(results[1].classrooms.length > 0);
  assert.ok(results[2].bikes.length > 0 && results[2].roads.length > 0);
  assert.ok(results[3].buildings.length > 0);
  assert.ok(results[4].teachers.length > 0);
  assert.equal(results[5].warnings.fire.length, 16);
  assert.equal(results[5].warnings.stampede.length, 16);
  assert.ok(results[6].roads.length > 0);
  const assets = ND.getResponseAssets('fenglin');
  assert.ok(assets.bcasts.length >= 4 && assets.aedStations.length >= 3 && assets.assemblies.length >= 2);
  assert.equal(assets.simulated, true);
  for (const item of [...assets.bcasts, ...assets.aedStations, ...assets.assemblies]) {
    assert.ok(item.name.includes('模拟'), item.name + ' 必须明确公示为模拟资产');
    assert.ok(ND.spotsOf('fenglin').some(x => x.id === item.spotId));
  }
});

test('静态服务支持预览与健康检查，不暴露旧页面和业务 API', async () => {
  const health = await fetch(base + '/health').then(r => r.json());
  assert.deepEqual(health, { ok: true, mode: 'static' });
  for (const rel of ['/', '/index.html', '/css/twin.css', '/js/twin-app.js', '/js/fenglin-data.js', '/js/vendor/three.min.js', '/js/vendor/GLTFLoader.js', '/js/vendor/textures/waternormals.jpg']) {
    const response = await fetch(base + rel);
    assert.equal(response.status, 200, rel);
    assert.ok(Number(response.headers.get('content-length')) > 0, rel);
  }
  const modelResponse = await fetch(base + '/assets/models/fenglin-campus-v08.glb');
  assert.equal(modelResponse.status, 200);
  assert.equal(modelResponse.headers.get('content-type'), 'model/gltf-binary');
  const modelBytes = new Uint8Array(await modelResponse.arrayBuffer());
  assert.ok(modelBytes.length > 1000000);
  assert.deepEqual(Array.from(modelBytes.slice(0, 4)), [103, 108, 84, 70]);
  for (const rel of ['/admin.html', '/admin-login', '/api/weather', '/api/usage/summary', '/js/app.js', '/js/insight.js', '/server.js', '/README.md', '/assets/../server.js', '/assets/%2e%2e/server.js', '/assets/%2Fserver.js', '/assets/models/missing.glb']) {
    assert.equal((await fetch(base + rel)).status, 404, rel);
  }
  assert.equal((await fetch(base + '/', { method: 'POST' })).status, 405);
  assert.equal((await fetch(base + '/', { method: 'HEAD' })).status, 200);
});

test('CLI 参数可转发，端口与静态路径校验有效', () => {
  assert.deepEqual(parseCli(['--host', '127.0.0.1', '--port', '7100']), { host: '127.0.0.1', port: '7100' });
  assert.deepEqual(parseCli(['--host=0.0.0.0', '--port=3002']), { host: '0.0.0.0', port: '3002' });
  assert.equal(normalizePort('7100'), 7100);
  assert.throws(() => normalizePort('70000'));
  const { resolveStatic } = require('../server');
  assert.equal(resolveStatic('/admin.html'), null);
  assert.equal(resolveStatic('/api/weather'), null);
  assert.equal(resolveStatic('/js/../server.js'), null);
  assert.equal(resolveStatic('/assets/../server.js'), null);
  assert.equal(resolveStatic('/assets/%2e%2e/server.js'), null);
  assert.equal(resolveStatic('/assets\\server.js'), null);
  assert.equal(resolveStatic('/assets/models/fenglin-campus-v08.glb'), path.join(ROOT, 'assets', 'models', 'fenglin-campus-v08.glb'));
});

test('交付目录不包含旧业务文件、外部密钥与派生脚本', () => {
  const forbidden = ['admin.html', 'admin-login.html', 'admin-console.html', 'schema.sql', 'extract-twin.cjs', 'js/app.js', 'js/admin-console.js', 'js/insight.js', 'js/campus-routes.js', 'js/survey-data.js', 'js/realtime.js', 'js/emergency-notify.js', 'lib', 'functions', 'screens'];
  for (const rel of forbidden) assert.equal(fs.existsSync(path.join(ROOT, rel)), false, rel);
  const runtimeFiles = ['index.html', 'js/config.js', 'js/fenglin-data.js', 'js/data-source.js', 'js/network-data.js', 'js/alarm-api.js', 'js/twin-app.js', 'js/response-ui.js'];
  for (const rel of runtimeFiles) {
    const source = read(rel);
    assert.ok(!/AMAP_KEY|AMAP_SECURITY_JS_CODE|ADMIN_PASSWORD|ADMIN_TOKEN_SECRET/.test(source), rel);
    assert.ok(!/fetch\s*\(|XMLHttpRequest|EventSource/.test(source), rel);
  }
});
