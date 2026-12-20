/* 本地报警适配层：校验成功后立即 confirmed，无审核、无远程接口。 */
(function (W) {
  'use strict';
  var STORAGE_KEY = 'zxsj_twin_alarms';
  var TYPES = { fire: true, stampede: true, medical: true };
  var SOURCES = { user: true, ai: true };
  var CAMPUS_KEY = {
    fenglin: { campus: '枫林校区', area: '主校区' },
    ml_south: { campus: '麦庐园', area: '南区' },
    ml_north: { campus: '麦庐园', area: '北区' },
    jq_south: { campus: '蛟桥园', area: '南区' },
    jq_north: { campus: '蛟桥园', area: '北区' }
  };
  var sequence = 0;

  function apiError(message, status) { var error = new Error(message); error.status = status || 500; return error; }
  function clone(value) { return value == null ? value : JSON.parse(JSON.stringify(value)); }
  function readAll() {
    try {
      var raw = W.localStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
      var parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) throw apiError('本地报警数据格式无效', 500);
      return parsed.filter(function (x) { return x && x.status === 'confirmed'; });
    } catch (error) {
      if (error && error.status) throw error;
      throw apiError('本地报警数据读取失败', 500);
    }
  }
  function writeAll(items) {
    try { W.localStorage.setItem(STORAGE_KEY, JSON.stringify(items.slice(-200))); }
    catch (error) { throw apiError('本地报警数据写入失败，请检查浏览器存储权限', 500); }
  }
  function emit(record) {
    if (!W.dispatchEvent || typeof W.CustomEvent !== 'function') return;
    try { W.dispatchEvent(new W.CustomEvent('alarm:changed', { detail: { id: record.id, status: record.status, campus: record.campus } })); } catch (e) {}
  }
  function cleanNote(note) {
    var text = String(note == null ? '' : note).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim();
    if (text.length > 120) throw apiError('备注不能超过 120 个字符', 400);
    if (/(?:^|\D)1\d{10}(?:\D|$)/.test(text) || /(?:^|\D)\d{8,12}(?:\D|$)/.test(text)) {
      throw apiError('备注中请勿填写手机号、学号等个人信息', 400);
    }
    return text;
  }
  function validSpot(spotId, campus, source) {
    if (source === 'ai' && campus === 'ml_south' && spotId === 'ml_tsg') return true;
    var key = CAMPUS_KEY[campus];
    return (W.spots || []).some(function (spot) {
      return spot.id === spotId && spot.campus === key.campus && spot.area === key.area;
    });
  }
  function validate(input) {
    var alarm = input || {};
    if (!TYPES[alarm.type]) throw apiError('报警类型无效', 400);
    if (!SOURCES[alarm.source]) throw apiError('报警来源无效', 400);
    if (alarm.source === 'ai' && alarm.type !== 'fire') throw apiError('AI 监控仅生成火灾报警', 400);
    if (!CAMPUS_KEY[alarm.campus]) throw apiError('校区无效', 400);
    var spotId = String(alarm.spotId || '');
    if (!/^[A-Za-z0-9_-]+$/.test(spotId) || !validSpot(spotId, alarm.campus, alarm.source)) throw apiError('点位不属于当前校区', 400);
    return alarm;
  }
  function nextId(items) {
    var id;
    do { sequence += 1; id = 'alr_' + Date.now().toString(36) + '_' + sequence.toString(36); }
    while (items.some(function (item) { return item.id === id; }));
    return id;
  }
  function submitLocal(input) {
    var alarm = validate(input), items = readAll();
    var record = {
      id: nextId(items), type: alarm.type, source: alarm.source, status: 'confirmed',
      spotId: String(alarm.spotId), campus: alarm.campus,
      ts: isFinite(Number(alarm.ts)) && Number(alarm.ts) > 0 ? Number(alarm.ts) : Date.now(),
      note: cleanNote(alarm.note)
    };
    items.push(record);
    writeAll(items);
    emit(record);
    return { id: record.id, status: record.status };
  }
  function listLocal(filter) {
    var f = filter || {};
    return clone(readAll().filter(function (item) {
      if (f.campus && item.campus !== f.campus) return false;
      if (f.type && item.type !== f.type) return false;
      if (f.source && item.source !== f.source) return false;
      if (f.status) {
        var statuses = Array.isArray(f.status) ? f.status : [f.status];
        if (statuses.indexOf(item.status) < 0) return false;
      }
      return true;
    }).sort(function (a, b) { return Number(b.ts) - Number(a.ts) || String(a.id).localeCompare(String(b.id)); }));
  }
  function getStatusLocal(id) {
    var hit = readAll().filter(function (item) { return item.id === id; })[0];
    if (!hit) throw apiError('报警记录不存在', 404);
    return clone(hit);
  }
  function submit(alarm) { return Promise.resolve().then(function () { return submitLocal(alarm); }); }
  function list(filter) { return Promise.resolve().then(function () { return listLocal(filter); }); }
  function getStatus(id) { return Promise.resolve().then(function () { return getStatusLocal(id); }); }

  W.AlarmAPI = Object.freeze({ submit: submit, list: list, getStatus: getStatus });
})(typeof window !== 'undefined' ? window : globalThis);
