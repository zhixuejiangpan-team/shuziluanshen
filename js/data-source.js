/* 智行江畔 · 纯本地确定性数据层。所有拥挤度与天气均为演示数据。 */
(function () {
  'use strict';
  window.ZXSJ = window.ZXSJ || {};
  var DOC_SEEN_PREFIX = 'zxsj_twin_doc_seen_';

  function findSpot(id) {
    var all = window.spots || [];
    for (var i = 0; i < all.length; i++) if (all[i].id === id) return all[i];
    return null;
  }
  function gauss(t, mu, sig) { var d = (t - mu) / sig; return Math.exp(-d * d / 2); }
  function kindOf(sp) {
    var type = sp.type || '', name = sp.name || '', tags = (sp.tags || []).join('');
    if (type === '食堂') return 'canteen';
    if (/图书馆|图文/.test(name)) return 'library';
    if (/快递/.test(name + tags)) return 'express';
    if (type === '医疗') return 'clinic';
    return 'gym';
  }
  function isExamWeek(date) {
    try {
      var nodes = (window.calendarData && window.calendarData.nodes) || [];
      var now = date.getTime();
      for (var i = 0; i < nodes.length; i++) {
        if (!/考试|院考|校考/.test(nodes[i].title)) continue;
        if (Math.abs(now - new Date(nodes[i].date).getTime()) < 14 * 86400000) return true;
      }
    } catch (e) {}
    return false;
  }
  function capacityOf(sp) {
    var kind = kindOf(sp);
    if (kind === 'canteen') return 150 + ((sp.tags && sp.tags.length) || 2) * 30;
    if (kind === 'library') return 800;
    if (kind === 'express') return 300;
    if (kind === 'clinic') return 80;
    return 200;
  }
  function calculateCrowd(spotOrId, minutesOfDay, refDate) {
    var sp = typeof spotOrId === 'string' ? findSpot(spotOrId) : spotOrId;
    if (!sp) return { p: 0.02, n: 0, cap: 100, level: 'green', kind: 'gym' };
    var date = refDate || new Date(2026, 9, 14);
    var t = Math.max(0, Math.min(1439, minutesOfDay | 0)) / 60;
    var day = date.getDay(), weekend = day === 0 || day === 6, kind = kindOf(sp), cap = capacityOf(sp), p;
    if (kind === 'canteen') {
      p = 0.55 * gauss(t, 7.5, 1) + gauss(t, 12, 1.1) + 0.8 * gauss(t, 17.5, 1.1);
      if (t < 6 || t > 21) p = 0.02;
    } else if (kind === 'library') {
      p = (t < 8 || t > 22.5) ? 0.02 : 0.35 + 0.5 * gauss(t, 19, 3);
      if (isExamWeek(date)) p = Math.min(1, p * 1.4);
      if (t >= 22.5) p = 0;
    } else if (kind === 'express') {
      p = 0.9 * gauss(t, 17, 1.6);
      if (weekend) p = Math.min(1, p * 1.25);
      if (t < 9 || t > 20) p = 0.03;
    } else if (kind === 'clinic') {
      p = 0.5 * gauss(t, 10, 2) + 0.6 * gauss(t, 15.5, 2);
      if (t < 8 || t > 17.5) p = 0.03;
    } else p = (t < 7 || t > 21) ? 0.05 : 0.3 + 0.45 * gauss(t, 18, 2.5);
    p = Math.max(0.02, Math.min(1, p));
    return { p: p, n: Math.round(p * cap), cap: cap, level: p <= 0.6 ? 'green' : p <= 0.85 ? 'yellow' : 'red', kind: kind };
  }
  function isClosed(kind, hour) {
    if (kind === 'canteen') return hour < 6 || hour > 21;
    if (kind === 'library') return hour >= 22.5;
    if (kind === 'express') return hour < 9 || hour > 20;
    if (kind === 'clinic') return hour < 8 || hour > 17.5;
    return hour < 7 || hour > 21;
  }
  var DEMO_WEATHER = { condition: 'sunny', temp: 20, rh: 60, wind: 1, source: 'demo', isLive: false, text: '本地演示晴天' };
  function weather() { return Object.assign({}, DEMO_WEATHER); }
  var DataSource = {
    getCrowd: function (spotId, minutesOfDay, refDate) {
      var sp = findSpot(spotId);
      if (!sp) return { level: 0, color: 'green', source: 'simulation', n: 0, cap: 100, kind: 'gym' };
      var result = calculateCrowd(sp, minutesOfDay, refDate);
      return { level: Math.round(result.p * 100), color: result.level, source: 'simulation', n: result.n, cap: result.cap, kind: result.kind };
    },
    getWeather: weather,
    refreshWeather: function () { return Promise.resolve(weather()); },
    getSpotFile: function (spotId) {
      var sp = findSpot(spotId);
      return sp && sp.docUrl ? { pdfUrl: sp.docUrl, updateTime: sp.docUpdateTime || '' } : null;
    },
    hasUnreadDoc: function (spotId) {
      var file = DataSource.getSpotFile(spotId);
      if (!file || !file.updateTime) return false;
      try { var seen = localStorage.getItem(DOC_SEEN_PREFIX + spotId); return !seen || file.updateTime > seen; }
      catch (e) { return true; }
    },
    markDocSeen: function (spotId) {
      var file = DataSource.getSpotFile(spotId);
      try { localStorage.setItem(DOC_SEEN_PREFIX + spotId, file ? file.updateTime : new Date().toISOString()); } catch (e) {}
    }
  };
  window.ZXSJ.DataSource = DataSource;
  window.ZXSJ.calculateCrowd = calculateCrowd;
  window.ZXSJ.isClosed = isClosed;
  window.ZXSJ.capacityOf = capacityOf;
})();
