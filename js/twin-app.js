/* 智行江畔 · 纯数字孪生独立版。报警提交即生效，无后台审核。 */
(function () {
  'use strict';

  /* ---------- 环境判定 ---------- */
  var RM = false;
  try { RM = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) {}
  var FINE = false;
  try { FINE = !!(window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches); } catch (e) {}
  var MOBILE = false;
  try { MOBILE = window.matchMedia && window.matchMedia('(max-width: 768px)').matches; } catch (e) {}
  var LOWEND = (navigator.hardwareConcurrency || 8) <= 4 || (navigator.deviceMemory || 8) <= 4;

  function cssVar(name, fb) { var v = ''; try { v = getComputedStyle(document.documentElement).getPropertyValue(name).trim(); } catch (e) {} return v || fb; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function load(k, def) { try { var v = JSON.parse(localStorage.getItem(k)); return v == null ? def : v; } catch (e) { return def; } }
  function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }

  /* ---------- Toast ---------- */
  var toastEl = document.createElement('div');
  toastEl.className = 'app-toast'; toastEl.hidden = true; document.body.appendChild(toastEl);
  var toastTimer = null;
  function toast(msg) { toastEl.textContent = msg; toastEl.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(function () { toastEl.hidden = true; }, 2600); }
  window.__toast = toast;

  /* ================= 数字孪生（段落版） ================= */
  var TwinModule = (function () {
    var listEl, clockEl, demoCb, segEl, segInd, wxEl;
    var demo = false, tier = 0, virtualT = 6 * 60 + 55;
    var rows = [];
    var openFlag = false, timer = null, fadeTimer = null, bindDone = false;
    var LEVEL_TXT = { green: '畅通', yellow: '较拥挤', red: '拥挤' };
    var previewMin = null;
    var currentNet = null, netPanelSeq = 0;
    var teacherMajor = 'all', eduExpanded = false, wifiBest = false;
    var lastRiskData = null, lastRiskCampus = '', riskReturnFocus = null, riskReturnDetail = null;
    /* 报警无需后台审核：提交即生效并进入处置。 */
    var alarmRole = 'user';
    var lastUserAlarm = null, alarmReturnFocus = null;
    var fireTickStreaks = {}, lastDataMinute = null, timerDelay = 0;
    var NET_TITLE = { life: '生活拥挤度', edu: '教育资源', traffic: '共享单车', wifi: '校园网信号', teachers: '答疑教师', emergency: '预警监控', all: '六网摘要' };

    function statusOf(sp, date, t) { var r = window.ZXSJ.DataSource.getCrowd(sp.id, Math.round(t * 60), date); return { p: r.level / 100, n: r.n, cap: r.cap, level: r.color, kind: r.kind, source: r.source }; }
    function predictOf(sp, date, t, aheadH) {
      var cur = window.ZXSJ.calculateCrowd(sp, Math.round(t * 60), date);
      var prev = window.ZXSJ.calculateCrowd(sp, Math.round((t - aheadH) * 60), date);
      if (window.ZXSJ.isClosed(cur.kind, t) || window.ZXSJ.isClosed(cur.kind, t + aheadH)) return { p: 0, n: 0, cap: cur.cap, level: 'green', kind: cur.kind, closed: true };
      var p = Math.max(0, Math.min(1, cur.p + (cur.p - prev.p)));
      return { p: p, n: Math.round(p * cur.cap), cap: cur.cap, level: p <= 0.6 ? 'green' : (p <= 0.85 ? 'yellow' : 'red'), kind: cur.kind, closed: false };
    }
    function adviceOf(p) { return (p <= 0.6 ? '现在去' : (p <= 0.85 ? '建议错峰' : '别去')) + '（模拟预测）'; }
    function levelColor(level) { return cssVar('--twin-' + level, level === 'green' ? '#12A36B' : level === 'yellow' ? '#FFB000' : '#FF3B5C'); }
    function fmtTime(min) { var h = Math.floor(min / 60) % 24, m = Math.floor(min % 60); return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m; }
    function nowVirtual() {
      if (previewMin !== null) return previewMin;
      if (demo) return virtualT;
      var d = new Date(); return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60;
    }
    function isNightMin(mins) { return mins < 7 * 60 || mins >= 19 * 60; }

    var twinCampus = 'fenglin';
    var CAMPUS_KEY = { fenglin: { c: '枫林校区', a: '主校区' }, ml_south: { c: '麦庐园', a: '南区' }, ml_north: { c: '麦庐园', a: '北区' }, jq_south: { c: '蛟桥园', a: '南区' }, jq_north: { c: '蛟桥园', a: '北区' } };
    var CAMPUS_LABEL = { fenglin: '枫林', ml_south: '麦庐南', ml_north: '麦庐北', jq_south: '蛟桥南', jq_north: '蛟桥北' };
    /* V12.1：kind 映射与 3D/数据层（netKind/ovKindOf）完全对齐——列表即孪生建筑清单 */
    function modelKindOf(sp) {
      var t = sp.type || '', n = sp.name || '', tags = (sp.tags || []).join('');
      if (t === '食堂') return 'canteen';
      if (/图书馆|图文/.test(n)) return 'library';
      if (/快递/.test(n + tags)) return 'express';
      if (t === '医疗') return 'hospital';
      if (t === '体育' || t === '场馆' || /运动场|操场|球馆/.test(n)) return 'stadium';
      if (/宿舍|公寓|寝|君来安/.test(n)) return 'dorm';
      if (/行政|办公|团委|财务|资助|学工|教务|综合楼|大活/.test(n)) return 'admin';
      return 'academic';
    }
    var KIND_PRI = { canteen: 0, library: 1, express: 2, hospital: 3, stadium: 4, dorm: 5, admin: 6, academic: 7 };
    /* V12.1：修复稀疏校区（麦庐北仅 4 条 / 蛟桥南约 2 条）——全 kind 覆盖 + 生活类优先排序 */
    function pickSpots(campus) {
      var key = CAMPUS_KEY[campus || twinCampus] || CAMPUS_KEY.ml_south;
      return (window.spots || []).filter(function (s) { return s.campus === key.c && s.area === key.a; })
        .sort(function (a, b) { return (KIND_PRI[modelKindOf(a)] - KIND_PRI[modelKindOf(b)]) || String(a.id).localeCompare(String(b.id)); })
        .slice(0, 14);
    }

    function bindHoloDock() {
      var btn = document.getElementById('holoDockToggle'); if (!btn || bindHoloDock._bound) return;
      bindHoloDock._bound = true;
      function sync() {
        var dock = document.getElementById('holoDock');
        var hidden = dock ? dock.hidden : true;
        btn.textContent = hidden ? '显示全息控制台' : '隐藏全息控制台';
        btn.setAttribute('aria-pressed', hidden ? 'false' : 'true');
      }
      btn.addEventListener('click', function () {
        var dock = document.getElementById('holoDock');
        if (!dock) { toast('三维场景尚未就绪，请稍后重试'); return; }
        dock.hidden = !dock.hidden; sync();
      });
      window.addEventListener('zxsj:holo-dock-ready', sync); sync();
    }
    function buildDomRefs() {
      listEl = document.getElementById('twinList');
      clockEl = document.getElementById('twinClock');
      demoCb = document.getElementById('twinDemo');
      segEl = document.getElementById('twinSeg');
      segInd = document.getElementById('twinSegInd');
      wxEl = document.getElementById('twinWx');
      if (demoCb) {
        demoCb.checked = load('zxsj66_twin_demo', false); demo = demoCb.checked;
        demoCb.addEventListener('change', function () { demo = demoCb.checked; save('zxsj66_twin_demo', demo); tick(true); });
      }
      /* 逐项绑定并隔离异常：任何一项失败都不影响其余按键 */
      [bindTimeline, bindSeg, bindListClicks, bindNetwork, bindAlarm, bindCampus, bindHoloDock].forEach(function (fn) {
        try { fn(); } catch (e) { try { console.error('[twin] bind failed:', e && e.message ? e.message : e); } catch (x) {} }
      });
      bindDone = true;   /* V12.1：绑定完成标记（enter 中途失败重试时不重复绑定） */
    }

    /* V18：网络按钮与左侧数据面板统一入口。三维转场拒绝切换时，按钮与面板均不改变。 */
    function syncNetButtons() {
      var bar = document.getElementById('twinNetbar'); if (!bar) return;
      bar.querySelectorAll('.net-btn').forEach(function (x) {
        var on = x.getAttribute('data-net') === currentNet;
        x.classList.toggle('active', on); x.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    }
    function chooseNetwork(net) {
      var next = net === currentNet ? null : net;
      var ok = true;
      if (window.TwinOverview && window.TwinOverview.setNetwork) {
        try { ok = window.TwinOverview.setNetwork(next); } catch (err) { ok = false; }
      }
      if (ok === false) {
        var ready = window.TwinOverview && window.TwinOverview.ready && window.TwinOverview.ready();
        if (ready) { toast('视角转场中，请稍候再切换网络'); return false; }
        toast('3D 网络视图未就绪（当前为列表模式）');
      }
      currentNet = next;
      syncNetButtons();
      renderNetPanel(currentNet);
      return true;
    }
    function panelHead(net, sub) {
      return '<div class="net-panel-head"><div><span class="net-panel-kicker">CAMPUS NETWORK</span><h3>' + esc(NET_TITLE[net] || '网络面板') + '</h3></div><span class="net-sim-badge">' + (net === 'emergency' ? '模型推演' : 'AI 模拟') + '</span></div>' +
        '<p class="net-panel-sub">' + esc(CAMPUS_LABEL[twinCampus] || twinCampus) + ' · ' + fmtTime(nowVirtual()) + (sub ? ' · ' + esc(sub) : '') + '</p>';
    }
    function panelFoot(net) {
      return net === 'emergency'
        ? '<p class="net-sim-note net-warning-decl">本面板数据由数学模型模拟推演，非真实监测</p>'
        : '<p class="net-sim-note">数据为 AI 模拟演示，非真实监测</p>';
    }
    function occTier(p) { return p <= 60 ? 'green' : (p <= 85 ? 'yellow' : 'red'); }
    function meter(pct) {
      var p = Math.max(0, Math.min(100, Math.round(pct || 0)));
      return '<span class="net-meter ' + occTier(p) + '"><i style="width:' + p + '%"></i></span>';
    }
    function roomRow(r) {
      return '<button type="button" class="net-data-row net-room-row" data-focus="' + esc(r.spotId) + '">' +
        '<span class="net-row-main"><b>' + esc(r.name) + '</b><small>' + esc(r.buildingName || '') + (r.inClass ? ' · 上课中' : '') + '</small></span>' +
        '<span class="net-row-stats">容纳 ' + r.capacity + ' · 当前 ' + r.occupants + ' · 空位 ' + r.openSeats + '</span>' + meter(r.occupancy) + '</button>';
    }
    function eduPanelHtml(data) {
      var classes = (data.classrooms || []).slice(), studies = (data.studyRooms || []).slice();
      var sorter = function (a, b) { return b.openSeats - a.openSeats || a.occupancy - b.occupancy || String(a.name).localeCompare(String(b.name)); };
      classes.sort(sorter); studies.sort(sorter);
      var shownClasses = eduExpanded ? classes : classes.slice(0, studies.length ? 12 : 20);
      var shownStudies = eduExpanded ? studies : studies.slice(0, classes.length ? 8 : 20);
      var free = classes.concat(studies).filter(function (r) { return r.openSeats > 0; }).length;
      var html = panelHead('edu', (classes.length + studies.length) + ' 间 · ' + free + ' 间有空位') +
        '<div class="net-summary-strip"><span>当前空闲优先</span><b>' + (eduExpanded ? '全部房间' : '前 20 间') + '</b></div>';
      html += '<section class="net-group"><h4>空闲教室 <span>' + classes.length + '</span></h4>' + (shownClasses.length ? shownClasses.map(roomRow).join('') : '<p class="net-empty">本校区暂无细化教室数据</p>') + '</section>';
      html += '<section class="net-group"><h4>空闲自习室 <span>' + studies.length + '</span></h4>' + (shownStudies.length ? shownStudies.map(roomRow).join('') : '<p class="net-empty">本校区暂无图书馆自习室数据</p>') + '</section>';
      if ((classes.length + studies.length) > 20) html += '<button type="button" class="net-expand" data-edu-expand>' + (eduExpanded ? '收起至前 20 间' : '展开全部 ' + (classes.length + studies.length) + ' 间') + '</button>';
      return html + panelFoot();
    }
    function teacherPanelHtml(data) {
      var all = (data.teachers || []).slice(), majors = data.majors || [];
      if (!majors.length) { all.forEach(function (t) { if (majors.indexOf(t.major) === -1) majors.push(t.major); }); majors.sort(); }
      if (teacherMajor !== 'all' && majors.indexOf(teacherMajor) === -1) teacherMajor = 'all';
      var list = all.filter(function (t) { return teacherMajor === 'all' || t.major === teacherMajor; });
      list.sort(function (a, b) { return (a.status === 'free' ? 0 : 1) - (b.status === 'free' ? 0 : 1) || String(a.name).localeCompare(String(b.name)); });
      var freeN = all.filter(function (t) { return t.status === 'free'; }).length;
      var html = panelHead('teachers', freeN + ' 位空闲 / 共 ' + all.length + ' 位') +
        '<label class="net-filter">专业筛选<select id="teacherMajorFilter"><option value="all">全部专业</option>' + majors.map(function (m) { return '<option value="' + esc(m) + '"' + (m === teacherMajor ? ' selected' : '') + '>' + esc(m) + '</option>'; }).join('') + '</select></label>' +
        '<div class="net-teacher-list">' + (list.length ? list.map(function (t) {
          return '<button type="button" class="net-data-row net-teacher-row ' + (t.status === 'busy' ? 'busy' : 'free') + '" data-focus="' + esc(t.spotId) + '">' +
            '<span class="net-row-main"><b>' + esc(t.title) + ' · ' + esc(t.major) + ' · ' + esc(t.anonymousName || '') + '</b><small>' + esc(t.buildingName || '') + '</small></span>' +
            '<span class="net-status ' + t.status + '">' + (t.status === 'free' ? '空闲' : '忙碌') + '</span></button>';
        }).join('') : '<p class="net-empty">当前专业暂无教师数据</p>') + '</div>';
      return html + '<p class="net-panel-hint">点击教师行飞入所在楼栋 · 仅展示，不提供预约</p>' + panelFoot();
    }
    function trafficPanelHtml(data) {
      var parks = data.parkings || [];
      var html = panelHead('traffic', (data.ridingCount || 0) + ' 辆在途 · ' + parks.length + ' 个停车点');
      html += '<div class="net-traffic-list">' + (parks.length ? parks.map(function (p) {
        var pct = p.capacity ? p.bikes / p.capacity * 100 : 0;
        return '<button type="button" class="net-data-row" data-focus="' + esc(p.spotId) + '"><span class="net-row-main"><b>' + esc(p.name) + '</b><small>在停 ' + p.bikes + ' / 容量 ' + p.capacity + ' 辆</small></span><strong class="net-big-num">' + p.bikes + '</strong>' + meter(pct) + '</button>';
      }).join('') : '<p class="net-empty">暂无停车点数据</p>') + '</div>';
      return html + panelFoot();
    }
    function wifiPanelHtml(data) {
      var buildings = (data.buildings || []).slice();
      var top = buildings.slice().sort(function (a, b) { return (b.recommendScore || 0) - (a.recommendScore || 0); }).slice(0, 3);
      var html = panelHead('wifi', buildings.length + ' 栋建筑') +
        '<button type="button" class="net-best-btn" data-wifi-best>' + (wifiBest ? '收起最佳网点' : '哪里网最好？') + '</button>';
      if (wifiBest) html += '<div class="net-top3">' + top.map(function (b, i) {
        return '<button type="button" class="net-top-card" data-focus="' + esc(b.spotId) + '"><span>TOP ' + (i + 1) + '</span><b>' + esc(b.name) + '</b><small>' + b.dbm + ' dBm · ' + esc(b.signalRating) + ' · ' + b.devices + ' 台在线</small></button>';
      }).join('') + '</div>';
      html += '<div class="net-wifi-head"><span>建筑</span><span>信号</span><span>设备</span><span>占用</span><span>评级</span></div>' +
        '<div class="net-wifi-table">' + buildings.map(function (b) {
          var rc = b.signalRating === '优' ? 'good' : (b.signalRating === '良' ? 'fine' : (b.signalRating === '中' ? 'mid' : 'bad'));
          return '<button type="button" class="net-wifi-row" data-focus="' + esc(b.spotId) + '"><span>' + esc(b.name) + '</span><b>' + b.dbm + '<small> dBm</small></b><span>' + b.devices + '</span><span>' + b.occupancy + '%</span><i class="signal-rating ' + rc + '">' + esc(b.signalRating) + '</i></button>';
        }).join('') + '</div>';
      return html + panelFoot();
    }
    function modelTag() { return '<span class="risk-model-tag">模型推演</span>'; }
    function riskRows(list, type) {
      return (list || []).slice().sort(function (a, b) {
        return b.p - a.p || String(a.name).localeCompare(String(b.name)) || String(a.spotId).localeCompare(String(b.spotId));
      }).slice(0, 5).map(function (r, i) {
        var metric = type === 'stampede' ? 'ρ = ' + r.rho.toFixed(2) + ' 人/m²' : 'I气象 = ' + r.idx.toFixed(2);
        return '<div class="net-warning-row ' + esc(r.level) + '" data-focus="' + esc(r.spotId) + '" role="button" tabindex="0" aria-label="聚焦 ' + esc(r.name) + '">' +
          '<span class="net-warning-rank">' + (i + 1) + '</span><span class="net-warning-name"><b>' + esc(r.name) + '</b><small>' + esc(metric) + '</small></span>' +
          '<i class="net-warning-level ' + esc(r.level) + '">' + esc(r.levelText || (r.level === 'high' ? '高' : r.level === 'medium' ? '中' : '低')) + '</i>' +
          '<button type="button" class="net-warning-prob" data-risk-detail="' + type + '" data-spot="' + esc(r.spotId) + '" aria-label="查看 ' + esc(r.name) + ' 概率推导">' + Math.round(r.p * 100) + '%<small>模型推演</small></button></div>';
      }).join('');
    }
    function riskPanelHtml(data) {
      var warnings = data.warnings || { stampede: [], fire: [] };
      var wx = data.warningMeta && data.warningMeta.weather;
      var html = panelHead('emergency', '事前概率预警' + (wx ? ' · ' + wx.label : '')) +
        '<div class="net-warning-intro"><b>踩踏 + 火灾概率模型</b><span>点击行聚焦点位 · 点击概率查看完整推导</span></div>' +
        '<section class="net-warning-card stampede"><header><h4>踩踏风险榜</h4><span>TOP 5</span></header>' +
        (warnings.stampede && warnings.stampede.length ? riskRows(warnings.stampede, 'stampede') : '<p class="net-empty">暂无踩踏推演数据</p>') + '</section>' +
        '<section class="net-warning-card fire"><header><h4>火灾风险榜</h4><span>TOP 5</span></header>' +
        (warnings.fire && warnings.fire.length ? riskRows(warnings.fire, 'fire') : '<p class="net-empty">暂无火灾推演数据</p>') + '</section>' +
        '<div class="net-warning-legend"><span><i class="low"></i>低 &lt;20%</span><span><i class="medium"></i>中 20～50%</span><span><i class="high"></i>高 &gt;50%</span></div>';
      return html + panelFoot('emergency');
    }
    function riskDetailModal() {
      var el = document.getElementById('riskDetailModal');
      if (el) return el;
      el = document.createElement('div'); el.id = 'riskDetailModal'; el.className = 'risk-detail-modal'; el.hidden = true;
      el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-labelledby', 'riskDetailTitle');
      el.addEventListener('click', function (e) {
        if (e.target === el || (e.target.closest && e.target.closest('[data-risk-close]'))) closeRiskDetail();
      });
      document.body.appendChild(el); return el;
    }
    function closeRiskDetail() {
      var el = document.getElementById('riskDetailModal');
      if (el) { el.hidden = true; el.innerHTML = ''; }
      if (riskReturnFocus && riskReturnFocus.isConnected) { try { riskReturnFocus.focus(); } catch (e) {} }
      else if (riskReturnDetail && listEl) {
        var origin = listEl.querySelector('[data-risk-detail="' + riskReturnDetail.type + '"][data-spot="' + riskReturnDetail.spotId + '"]');
        if (origin) { try { origin.focus(); } catch (e2) {} }
      }
      riskReturnFocus = null; riskReturnDetail = null;
    }
    function openRiskDetail(type, spotId) {
      if (currentNet !== 'emergency' || !lastRiskData || lastRiskCampus !== twinCampus || !lastRiskData.warnings) return;
      var list = lastRiskData.warnings[type] || [], r = null;
      list.forEach(function (x) { if (x.spotId === spotId) r = x; });
      if (!r) { toast('该点位的推演明细暂不可用'); return; }
      riskReturnFocus = document.activeElement;
      riskReturnDetail = { type: type, spotId: spotId };
      var el = riskDetailModal(), title = type === 'stampede' ? '踩踏概率推导' : '火灾概率推导';
      var body = '', basis = type === 'stampede' ? 'Fruin 人群密度临界理论' : '改良 Angström 气象指数 × 场所荷载';
      if (type === 'stampede') {
        var f = r.factors, fm = r.factorMeta, w = r.weights;
        body = '<section class="risk-derive-section"><h4>① 有效人群密度</h4>' +
          '<div class="risk-kv"><span>点位人数 N</span><b>' + r.n + ' 人</b></div><div class="risk-kv"><span>有效集聚面积 A</span><b>' + r.area + ' m²</b></div>' +
          '<div class="risk-equation">ρ = N / A = ' + r.n + ' / ' + r.area + ' = <b>' + r.rho.toFixed(2) + ' 人/m²</b></div>' +
          '<p>人数来源：既有拥挤度确定性模拟；面积为模型有效集聚面积，非建筑产权面积。</p></section>' +
          '<section class="risk-derive-section"><h4>② 临界密度基础概率</h4><p>国际通行临界密度 ρc = <b>4.0 人/m²</b></p>' +
          '<div class="risk-equation">P₀ = 1 / (1 + e<sup>−2.5×(ρ−4.0)</sup>)</div>' +
          '<div class="risk-equation">P₀ = 1 / (1 + e<sup>−2.5×(' + r.rho.toFixed(2) + '−4.0)</sup>) ≈ <b>' + Math.round(r.baseP * 100) + '%</b> ' + modelTag() + '</div></section>' +
          '<section class="risk-derive-section"><h4>③ 场景修正因子</h4><div class="risk-factor-head"><span>因子</span><span>取值</span><span>权重</span></div>' +
          '<div class="risk-factor-row"><span>楼梯瓶颈</span><b>' + f.staircase + '</b><b>' + w.staircase.toFixed(2) + '</b></div>' +
          '<div class="risk-factor-row"><span>对冲人流</span><b>' + f.counterflow + '</b><b>' + w.counterflow.toFixed(2) + '</b></div>' +
          '<div class="risk-factor-row"><span>夜间照明不足</span><b>' + f.lighting + '</b><b>' + w.lighting.toFixed(2) + '</b></div>' +
          '<p>照明点位预设 ' + fm.lightingPreset + ' · 当前夜间状态 ' + fm.night + ' · 有效取值 = 预设 × 夜间状态 = ' + f.lighting + '。</p>' +
          '<div class="risk-equation">修正倍率 = 1 + 0.30×' + f.staircase + ' + 0.20×' + f.counterflow + ' + 0.15×' + f.lighting + ' = <b>' + r.correction.toFixed(2) + '</b></div></section>' +
          '<section class="risk-derive-section"><h4>④ 修正与封顶</h4><div class="risk-equation">封顶前 P′ = P₀ × 修正倍率 ≈ <b>' + Math.round(r.rawP * 100) + '%</b> ' + modelTag() + '</div>' +
          '<p>' + (r.capped ? '修正值超过 95%，最终结果按 95% 封顶。' : '修正值未触及 95% 上限，无需封顶。') + '</p>' +
          '<div class="risk-equation risk-final-line">最终概率 = min(P′, 95%) = <b>' + Math.round(r.p * 100) + '%</b> ' + modelTag() + '</div></section>';
      } else {
        body = '<section class="risk-derive-section"><h4>① 当前气象输入</h4>' +
          '<div class="risk-weather-source">天气来源：<b>' + esc(r.weatherLabel) + '</b></div>' +
          '<div class="risk-weather-grid"><span>RH 相对湿度<b>' + r.rh + '%</b></span><span>T 气温<b>' + r.temp + '℃</b></span><span>Wind 风力<b>' + r.wind + ' 级</b></span></div></section>' +
          '<section class="risk-derive-section"><h4>② 改良 Angström 气象指数</h4><div class="risk-equation">I气象 = (100−RH)/20 + (T−5)/10 + 0.5×Wind</div>' +
          '<div class="risk-equation">I气象 = (100−' + r.rh + ')/20 + (' + r.temp + '−5)/10 + 0.5×' + r.wind + ' = <b>' + r.idx.toFixed(2) + '</b></div></section>' +
          '<section class="risk-derive-section"><h4>③ 场所荷载与基础概率</h4><div class="risk-kv"><span>场所类型</span><b>' + esc(r.loadLabel) + '</b></div><div class="risk-kv"><span>W荷载</span><b>' + r.load.toFixed(1) + '</b></div>' +
          '<div class="risk-equation">基础 sigmoid = 1 / (1 + e<sup>−(I气象−4.5)</sup>)</div>' +
          '<div class="risk-equation">基础 sigmoid = 1 / (1 + e<sup>−(' + r.idx.toFixed(2) + '−4.5)</sup>) ≈ <b>' + Math.round(r.baseP * 100) + '%</b> ' + modelTag() + '</div></section>' +
          '<section class="risk-derive-section"><h4>④ 荷载修正与封顶</h4><div class="risk-equation">P = W荷载 × 基础 sigmoid = ' + r.load.toFixed(1) + ' × ' + Math.round(r.baseP * 100) + '% ≈ <b>' + Math.round(r.rawP * 100) + '%</b> ' + modelTag() + '</div>' +
          '<p>' + (r.capped ? '荷载修正值超过 90%，最终结果按 90% 封顶。' : '荷载修正值未触及 90% 上限，无需封顶。') + '</p>' +
          '<div class="risk-equation risk-final-line">最终概率 = min(P, 90%) = <b>' + Math.round(r.p * 100) + '%</b> ' + modelTag() + '</div></section>';
      }
      el.innerHTML = '<article class="risk-detail-card ' + esc(r.level) + '"><header class="risk-detail-head"><div><span class="net-panel-kicker">MODEL DERIVATION</span><h3 id="riskDetailTitle">' + esc(r.name) + ' · ' + title + '</h3><p>' + esc(basis) + '</p></div><button type="button" class="risk-detail-close" data-risk-close aria-label="关闭推演明细">×</button></header>' +
        '<div class="risk-detail-result"><span>最终' + (type === 'stampede' ? '踩踏' : '火灾') + '概率</span><strong>' + Math.round(r.p * 100) + '%</strong><i class="net-warning-level ' + esc(r.level) + '">' + esc(r.levelText) + '风险</i>' + modelTag() + '</div>' +
        '<div class="risk-detail-body">' + body + '<p class="risk-detail-note">本明细全部来自数学模型模拟推演，非真实监测，不构成事后报警。</p></div></article>';
      el.hidden = false;
      var close = el.querySelector('[data-risk-close]'); if (close) close.focus();
    }
    /* ================= 报警：本地校验后立即处置，无审核 ================= */
    function activateResponse(record) {
      if (!record || record.status !== 'confirmed') return false;
      if (!window.ResponseUI) { toast('应急处置模块尚未就绪'); return false; }
      var ok = window.ResponseUI.activate(record, { role: 'user', campus: twinCampus });
      if (ok) { closeAlarmModal(false); startTimer(); }
      return ok;
    }
    var ALARM_TYPE_LABEL = { fire: '火灾', stampede: '踩踏', medical: '医疗' };
    function allAlarmSpots(campus) {
      var key = CAMPUS_KEY[campus || twinCampus] || CAMPUS_KEY.ml_south;
      return (window.spots || []).filter(function (s) { return s.campus === key.c && s.area === key.a; })
        .slice().sort(function (a, b) { return String(a.name).localeCompare(String(b.name), 'zh-CN') || String(a.id).localeCompare(String(b.id)); });
    }
    function alarmPrivacyHtml() {
      return '<p class="alarm-privacy">数据仅保存在当前浏览器，用于本次模拟报警处置；不收集姓名、学号、手机号。</p>';
    }
    function alarmModal() {
      var el = document.getElementById('twinAlarmModal');
      if (el) return el;
      el = document.createElement('div'); el.id = 'twinAlarmModal'; el.className = 'alarm-modal'; el.hidden = true;
      document.body.appendChild(el);
      el.addEventListener('click', function (e) {
        if (e.target === el || e.target.closest('[data-alarm-close]')) { closeAlarmModal(); return; }
        var typeBtn = e.target.closest('[data-alarm-type]');
        if (typeBtn && el.dataset.mode === 'form') {
          el.dataset.type = typeBtn.getAttribute('data-alarm-type');
          el.querySelectorAll('[data-alarm-type]').forEach(function (b) {
            var on = b === typeBtn; b.classList.toggle('active', on); b.setAttribute('aria-pressed', on ? 'true' : 'false');
          });
          return;
        }
        if (e.target.closest('[data-alarm-submit]')) submitAlarmForm();
      });
      return el;
    }
    function closeAlarmModal(restoreFocus) {
      var el = document.getElementById('twinAlarmModal');
      if (el) { el.hidden = true; el.innerHTML = ''; el.removeAttribute('data-mode'); }
      if (restoreFocus !== false && alarmReturnFocus && alarmReturnFocus.isConnected) {
        try { alarmReturnFocus.focus(); } catch (e) {}
      }
      alarmReturnFocus = null;
    }
    function openAlarmForm() {
      if (!window.AlarmAPI) { toast('报警模块尚未就绪'); return; }
      var el = alarmModal(), spots = allAlarmSpots(twinCampus);
      if (!spots.length) { toast('当前校区没有可报警点位'); return; }
      alarmReturnFocus = document.activeElement;
      el.dataset.mode = 'form'; el.dataset.type = 'fire';
      el.innerHTML = '<article class="alarm-card" role="dialog" aria-modal="true" aria-labelledby="alarmFormTitle">' +
        '<header class="alarm-head"><div><span class="net-panel-kicker">POST-EVENT ALARM</span><h3 id="alarmFormTitle">紧急报警</h3><p>普通用户报警 · ' + esc(CAMPUS_LABEL[twinCampus]) + ' · 本地模拟</p></div>' +
        '<button type="button" class="alarm-close" data-alarm-close aria-label="关闭报警表单">×</button></header>' +
        '<div class="alarm-form-body"><label class="alarm-label">事件类型</label><div class="alarm-types">' +
        [['fire', '火灾'], ['stampede', '踩踏'], ['medical', '医疗']].map(function (x, i) { return '<button type="button" data-alarm-type="' + x[0] + '" class="' + (i === 0 ? 'active' : '') + '" aria-pressed="' + (i === 0 ? 'true' : 'false') + '">' + x[1] + '</button>'; }).join('') + '</div>' +
        '<p class="alarm-path-hint">提交后立即生效并进入应急处置，不需要后台审核。</p>' +
        '<label class="alarm-label" for="alarmSpotSelect">事发点位</label><select id="alarmSpotSelect" class="alarm-select">' + spots.map(function (sp) { return '<option value="' + esc(sp.id) + '">' + esc(sp.name) + '</option>'; }).join('') + '</select>' +
        '<label class="alarm-label" for="alarmNote">可选备注</label><textarea id="alarmNote" class="alarm-note" rows="3" maxlength="120" placeholder="简要描述现场情况；勿填姓名、学号、手机号"></textarea>' +
        '<p class="alarm-form-error" id="alarmFormError" role="alert"></p>' +
        '<button type="button" class="alarm-submit" data-alarm-submit>提交报警并立即处置</button>' +
        '<p class="alarm-submit-note">仅提交事件类型、点位、时间与可选备注 · 本地模拟</p>' + alarmPrivacyHtml() + '</div></article>';
      el.hidden = false;
      var select = el.querySelector('#alarmSpotSelect'); if (select) select.focus();
    }
    function submitAlarmForm() {
      var el = alarmModal(); if (el.dataset.mode !== 'form') return;
      var type = el.dataset.type, campus = twinCampus;
      var spot = el.querySelector('#alarmSpotSelect'), note = el.querySelector('#alarmNote');
      var btn = el.querySelector('[data-alarm-submit]'), errEl = el.querySelector('#alarmFormError');
      if (!spot || !spot.value) { if (errEl) errEl.textContent = '请选择事发点位'; return; }
      if (btn) { btn.disabled = true; btn.textContent = '正在提交…'; }
      var payload = { type: type, source: 'user', spotId: spot.value, campus: campus, ts: Date.now(), note: note ? note.value : '' };
      window.AlarmAPI.submit(payload).then(function (res) {
        if (res.status !== 'confirmed') throw new Error('报警未能立即生效');
        lastUserAlarm = { id: res.id, campus: campus };
        return window.AlarmAPI.getStatus(res.id);
      }).then(function (record) {
        if (!activateResponse(record)) throw new Error('应急处置未能启动，请重试');
        toast(ALARM_TYPE_LABEL[record.type] + '报警已生效，已进入应急处置');
      }).catch(function (err) {
        if (errEl) errEl.textContent = err && err.message ? err.message : '提交失败，请稍后重试';
        if (btn) { btn.disabled = false; btn.textContent = '提交报警并立即处置'; }
      });
    }
    function bindAlarm() {
      if (bindAlarm._bound) return; bindAlarm._bound = true;
      var btn = document.getElementById('alarmBtn'); if (btn) btn.addEventListener('click', openAlarmForm);
    }

    function allPanelHtml(results) {
      var life = results[0], edu = results[1], traffic = results[2], wifi = results[3], teachers = results[4], risk = results[5];
      var rooms = (edu.classrooms || []).concat(edu.studyRooms || []);
      var freeRooms = rooms.filter(function (r) { return r.openSeats > 0; }).length;
      var freeTeachers = (teachers.teachers || []).filter(function (t) { return t.status === 'free'; }).length;
      var best = (wifi.buildings || []).slice().sort(function (a, b) { return b.recommendScore - a.recommendScore; })[0];
      var chips = [
        ['life', '🍚 生活', (life.canteens || []).length + ' 食堂 · ' + (life.expresses || []).length + ' 快递'],
        ['edu', '📚 教育', rooms.length + ' 间 · ' + freeRooms + ' 间有空位'],
        ['traffic', '🚲 交通', (traffic.ridingCount || 0) + ' 辆在途 · ' + (traffic.parkings || []).length + ' 停车点'],
        ['wifi', '📶 校园网', best ? '最佳 ' + best.name + ' ' + best.dbm + ' dBm' : '暂无信号数据'],
        ['teachers', '👩‍🏫 教师', freeTeachers + ' 位空闲 / 共 ' + (teachers.teachers || []).length + ' 位'],
        ['emergency', '🛡 预警', '踩踏 / 火灾双榜 · 事前模型推演']
      ];
      return panelHead('all', '六网同校区聚合') + '<div class="net-all-grid">' + chips.map(function (c) {
        return '<button type="button" class="net-summary-chip" data-net-jump="' + c[0] + '"><b>' + c[1] + '</b><span>' + esc(c[2]) + '</span></button>';
      }).join('') + '</div><p class="net-panel-hint">点击摘要可进入对应网络</p>' + panelFoot();
    }
    function renderNetPanel(net) {
      var seq = ++netPanelSeq, campus = twinCampus, mins = nowVirtual();
      if (!listEl) return;
      if (net !== 'emergency') { closeRiskDetail(); lastRiskData = null; lastRiskCampus = ''; }
      if (!net) {
        rows = []; listEl.className = 'twin-list'; listEl.hidden = true; listEl.innerHTML = ''; listEl.removeAttribute('data-net');
        return;
      }
      var scrollTop = listEl.scrollTop, scrollLeft = listEl.scrollLeft;
      listEl.hidden = false; listEl.className = 'twin-list net-panel net-panel-' + net; listEl.setAttribute('data-net', net);
      listEl.innerHTML = panelHead(net, '数据载入中') + '<div class="net-loading"><i></i><span>正在读取本校区模拟数据…</span></div>' + panelFoot(net);
      var ND = window.NetworkData;
      if (!ND) { listEl.innerHTML = panelHead(net) + '<p class="net-empty">数据层未就绪</p>' + panelFoot(net); return; }
      function valid() { return seq === netPanelSeq && campus === twinCampus && currentNet === net; }
      function done(html) {
        if (!valid()) return;
        listEl.innerHTML = html; listEl.scrollTop = scrollTop; listEl.scrollLeft = scrollLeft;
      }
      function failed() { if (valid()) done(panelHead(net) + '<p class="net-empty">面板数据暂时不可用，请稍后重试</p>' + panelFoot(net)); }
      if (net === 'life') {
        ND.getLife(campus, mins).then(function (data) {
          if (!valid()) return;
          buildList(pickSpots(campus));
          listEl.hidden = false; listEl.className = 'twin-list net-panel net-panel-life'; listEl.setAttribute('data-net', net);
          listEl.insertAdjacentHTML('afterbegin', panelHead('life', (data.canteens || []).length + ' 食堂 · ' + (data.expresses || []).length + ' 快递'));
          listEl.insertAdjacentHTML('beforeend', panelFoot());
          updateLifeRows(new Date(), mins);
          listEl.scrollTop = scrollTop; listEl.scrollLeft = scrollLeft;
        }).catch(failed);
        return;
      }
      if (net === 'all') {
        Promise.all([ND.getLife(campus, mins), ND.getEdu(campus, mins), ND.getTraffic(campus, mins), ND.getWifi(campus, mins), ND.getTeachers(campus, mins), ND.getRisk(campus, mins)])
          .then(function (results) { if (valid()) { rows = []; done(allPanelHtml(results)); } }).catch(failed);
        return;
      }
      var method = { edu: 'getEdu', traffic: 'getTraffic', wifi: 'getWifi', teachers: 'getTeachers', emergency: 'getRisk' }[net];
      if (!method || !ND[method]) { failed(); return; }
      ND[method](campus, mins).then(function (data) {
        if (!valid()) return;
        rows = [];
        if (net === 'edu') done(eduPanelHtml(data));
        else if (net === 'traffic') done(trafficPanelHtml(data));
        else if (net === 'wifi') done(wifiPanelHtml(data));
        else if (net === 'teachers') done(teacherPanelHtml(data));
        else if (net === 'emergency') {
          /* 定时/时间轴刷新只更新榜单与缓存，不强行关闭正在阅读的推导弹层。 */
          lastRiskData = data; lastRiskCampus = campus;
          done(riskPanelHtml(data));
        }
      }).catch(failed);
    }
    function bindNetwork() {
      if (bindNetwork._bound) return; bindNetwork._bound = true;
      document.addEventListener('click', function (e) {
        var b = e.target.closest && e.target.closest('#twinNetbar .net-btn'); if (!b) return;
        chooseNetwork(b.getAttribute('data-net'));
      });
      window.addEventListener('keydown', function (e) {
        if (e.key !== 'Escape') return;
        var alarm = document.getElementById('twinAlarmModal');
        if (alarm && !alarm.hidden) {
          closeAlarmModal();
          if (e.stopImmediatePropagation) e.stopImmediatePropagation(); else if (e.stopPropagation) e.stopPropagation();
          if (e.preventDefault) e.preventDefault();
          return;
        }
        if (!currentNet) return;
        var detail = document.getElementById('riskDetailModal');
        if (detail && !detail.hidden) {
          closeRiskDetail();
          /* 阻止同一次 Escape 继续落到三维总览的“退出网络”监听。 */
          if (e.stopImmediatePropagation) e.stopImmediatePropagation(); else if (e.stopPropagation) e.stopPropagation();
          if (e.preventDefault) e.preventDefault();
          return;
        }
        chooseNetwork(null);
      });
    }
    /* V12：校区切换器（仅麦庐南可用，其余建设中；双击回默认） */
    function bindCampus() {
      if (bindCampus._bound) return; bindCampus._bound = true;
      /* document 级委托，避免单项绑定失败导致校区按钮失效 */
      document.addEventListener('click', function (e) {
        var menu = document.getElementById('campusMenu');
        var btn = document.getElementById('twinCampusBtn');
        var item = e.target.closest && e.target.closest('#campusMenu button[data-campus]');
        if (item) {
          var c = item.getAttribute('data-campus'); if (menu) menu.hidden = true;
          try { switchCampus(c); } catch (err) { try { console.error('[campus] switch', err); } catch (e2) {} }
          return;
        }
        if (btn && e.target.closest && e.target.closest('#twinCampusBtn')) { if (menu) menu.hidden = !menu.hidden; return; }
        if (menu) menu.hidden = true;
      });
      document.addEventListener('dblclick', function (e) {
        if (e.target.closest && e.target.closest('#twinCampusBtn')) {
          var menu = document.getElementById('campusMenu'); if (menu) menu.hidden = true;
          try { switchCampus('fenglin'); } catch (err) {}
        }
      });
    }
    /* P5：校区切换（全量开放四校区，场景重建 + 列表刷新 + 网络状态隔离）
       V12.1 修复「切校区没反应」：UI 先行 + 3D 独立 try/catch——3D 重建失败不再吞掉按钮/列表更新 */
    function switchCampus(c) {
      if (!CAMPUS_KEY[c] || c === twinCampus) return;
      if (window.ResponseUI && window.ResponseUI.isActive() &&
        !window.ResponseUI.requestExit('确认退出当前校区应急视图并切换校区？')) return false;
      twinCampus = c;
      closeAlarmModal(false); lastUserAlarm = null; fireTickStreaks = {};
      closeRiskDetail(); lastRiskData = null; lastRiskCampus = '';
      var btn = document.getElementById('twinCampusBtn');
      if (btn) btn.textContent = '📍 ' + (CAMPUS_LABEL[c] || c) + ' ▾';
      /* V18：保留当前网络与按钮态，强制按新校区重取面板；使旧异步请求立即失效。 */
      ++netPanelSeq; teacherMajor = 'all';
      var ok3d = true;
      try {
        if (window.TwinOverview && window.TwinOverview.setCampus) {
          ok3d = window.TwinOverview.setCampus(c);
          if (ok3d !== false && currentNet && window.TwinOverview.setNetwork) ok3d = window.TwinOverview.setNetwork(currentNet);
        }
      } catch (err) { ok3d = false; try { console.error('[campus] 3D switch failed:', err && err.message ? err.message : err); } catch (e2) {} }
      if (ok3d === false) toast('已切换到' + (CAMPUS_LABEL[c] || c) + '（3D 场景未就绪，仅列表模式）');
      syncNetButtons();
      tick(true);
    }
    function bindTimeline() {
      var tl = document.getElementById('twinTl'), tlTime = document.getElementById('twinTlTime'), tlLabel = document.getElementById('twinTlLabel'), tlNow = document.getElementById('twinTlNow'), previewTag = document.getElementById('twinPreviewTag');
      var tlThrottle = 0;
      function realNowMin() { var d = new Date(); return d.getHours() * 60 + d.getMinutes(); }
      function syncPreviewUI() {
        var on = previewMin !== null;
        segEl.style.display = on ? 'none' : ''; previewTag.hidden = !on; tlNow.hidden = !on;
        tlLabel.textContent = on ? '预览' : '实时'; tlLabel.classList.toggle('on', on);
        document.getElementById('sec-twin').classList.toggle('twin-preview', on);
      }
      tl.value = Math.max(360, Math.min(1380, realNowMin()));
      tl.addEventListener('input', function () {
        var v = +tl.value; tlTime.textContent = fmtTime(v);
        var now = Date.now(); if (now - tlThrottle < 100) return; tlThrottle = now;
        previewMin = v; syncPreviewUI(); tick(true);
      });
      tl.addEventListener('change', function () {
        var v = +tl.value;
        if (Math.abs(v - realNowMin()) <= 30) { previewMin = null; tl.value = Math.max(360, Math.min(1380, realNowMin())); }
        else previewMin = v;
        syncPreviewUI(); tick(true);
      });
      tlNow.addEventListener('click', function () { previewMin = null; tl.value = Math.max(360, Math.min(1380, realNowMin())); syncPreviewUI(); tick(true); });
      /* V12：双击时间轴回实时 */
      tl.addEventListener('dblclick', function () { previewMin = null; tl.value = Math.max(360, Math.min(1380, realNowMin())); syncPreviewUI(); tick(true); });
    }
    function bindSeg() {
      segEl.addEventListener('click', function (e) {
        var b = e.target.closest('button[data-tier]'); if (!b) return;
        var nt = +b.getAttribute('data-tier'); if (nt === tier) return;
        tier = nt;
        segInd.style.transform = 'translateX(' + (nt / 30 * 100) + '%)';
        segEl.querySelectorAll('button').forEach(function (x) { x.classList.toggle('on', +x.getAttribute('data-tier') === tier); });
        if (RM) { tick(true); return; }
        document.getElementById('sec-twin').classList.add('twin-fading');
        clearTimeout(fadeTimer);
        fadeTimer = setTimeout(function () { tick(true); document.getElementById('sec-twin').classList.remove('twin-fading'); }, 300);
      });
    }
    function bindListClicks() {
      listEl.addEventListener('click', function (e) {
        var detailBtn = e.target.closest('[data-risk-detail]');
        if (detailBtn) {
          e.preventDefault(); e.stopPropagation();
          openRiskDetail(detailBtn.getAttribute('data-risk-detail'), detailBtn.getAttribute('data-spot'));
          return;
        }
        var focusBtn = e.target.closest('[data-focus]');
        if (focusBtn) {
          var spotId = focusBtn.getAttribute('data-focus'), focused = false;
          if (window.TwinOverview && window.TwinOverview.focus) { try { focused = window.TwinOverview.focus(spotId); } catch (err) {} }
          if (!focused) toast('该建筑暂不可定位或视角正在转场');
          return;
        }
        var jump = e.target.closest('[data-net-jump]');
        if (jump) { chooseNetwork(jump.getAttribute('data-net-jump')); return; }
        if (e.target.closest('[data-edu-expand]')) { eduExpanded = !eduExpanded; renderNetPanel('edu'); return; }
        if (e.target.closest('[data-wifi-best]')) { wifiBest = !wifiBest; renderNetPanel('wifi'); return; }
        var dd = e.target.closest('.doc-dot');
        if (dd) { var DS = window.ZXSJ.DataSource, f = DS.getSpotFile(dd.getAttribute('data-doc')); if (f) { window.open(f.pdfUrl, '_blank', 'noopener'); DS.markDocSeen(dd.getAttribute('data-doc')); dd.remove(); } return; }
        var b3 = e.target.closest('.twin-3d'); if (b3) { var r3 = rows[+b3.getAttribute('data-i')]; if (r3) open3DForRow(r3, b3); return; }
      });
      listEl.addEventListener('keydown', function (e) {
        if ((e.key === 'Enter' || e.key === ' ') && e.target.classList && e.target.classList.contains('net-warning-row')) {
          e.preventDefault(); e.target.click();
        }
      });
      listEl.addEventListener('change', function (e) {
        if (e.target && e.target.id === 'teacherMajorFilter') {
          teacherMajor = e.target.value || 'all'; renderNetPanel('teachers');
        }
      });
    }
    function buildList(spots) {
      var DS = window.ZXSJ.DataSource;
      listEl.innerHTML = spots.map(function (sp, i) {
        var docDot = (DS && DS.hasUnreadDoc(sp.id)) ? '<i class="doc-dot" data-doc="' + sp.id + '"></i>' : '';
        return '<div class="twin-row" data-i="' + i + '"><div class="twin-row-head"><b>' + esc(sp.name) + '</b>' + docDot + '<span class="twin-real" id="twinReal' + i + '" hidden>实测</span><span class="twin-kind">' + esc(sp.type || '') + '</span></div>' +
          '<div class="twin-nums"><span class="twin-n" id="twinN' + i + '">--</span><div class="twin-bar"><i id="twinBar' + i + '"></i></div></div>' +
          '<div class="twin-advice" id="twinAdv' + i + '" hidden></div>' +
          '<div class="twin-btns"><button class="twin-3d off" data-i="' + i + '">3D</button></div></div>';
      }).join('');
      rows = spots.map(function (sp, i) {
        return { sp: sp, nEl: document.getElementById('twinN' + i), barEl: document.getElementById('twinBar' + i), advEl: document.getElementById('twinAdv' + i), realEl: document.getElementById('twinReal' + i), btn3d: null, last: { n: 0, p: 0, level: 'green' } };
      });
      rows.forEach(function (r, i) { r.btn3d = listEl.querySelector('.twin-3d[data-i="' + i + '"]'); });
      apply3dAvail();
    }
    function apply3dAvail() {
      var avail = !!(window.Twin3D && window.Twin3D.available());
      rows.forEach(function (r) { if (r.btn3d) { r.btn3d.classList.toggle('off', !avail); r.btn3d.title = avail ? '3D 查看' : '当前设备不支持 3D 查看'; } });
    }
    window.__setTwin3dAvail = apply3dAvail;

    function open3DForRow(r, anchorEl) {
      var kind = modelKindOf(r.sp);
      if (kind === 'fallback') { show3dTip(anchorEl); return; }
      if (window.__sfx) window.__sfx.play('open3d');
      /* V12：麦庐南总览内的点位 → 镜头飞入单栋；否则回退全屏查看器 */
      if (window.TwinOverview && window.TwinOverview.available && window.TwinOverview.focus && window.TwinOverview.focus(r.sp.id)) return;
      if (!window.Twin3D || !window.Twin3D.available()) { toast('当前设备不支持 3D 查看'); return; }
      window.Twin3D.open({ name: r.sp.name, type: r.sp.type || '', kind: kind, id: r.sp.id, getState: function () { return r.last; } });
    }
    function show3dTip(anchorEl) {
      var tip = document.createElement('div'); tip.className = 'twin-3d-tip'; tip.textContent = '该点位暂无3D模型'; document.body.appendChild(tip);
      var rect = anchorEl && anchorEl.getBoundingClientRect ? anchorEl.getBoundingClientRect() : { left: innerWidth / 2, top: innerHeight / 2, width: 0 };
      tip.style.left = Math.min(Math.max(8, rect.left + rect.width / 2 - tip.offsetWidth / 2), innerWidth - tip.offsetWidth - 8) + 'px';
      tip.style.top = Math.max(8, rect.top - tip.offsetHeight - 10) + 'px';
      setTimeout(function () { tip.classList.add('fade'); }, 1200); setTimeout(function () { tip.remove(); }, 1550);
    }

    /* 雨/雪粒子已统一收编进 js/scene-fx.js 的单一 RAF（孪生卡片 + 主地图共用） */

    var lastClockTxt = '', clockFlashT = null;
    function updateLifeRows(date, mins) {
      var t = mins / 60, timeTxt = fmtTime(mins), effTier = previewMin !== null ? 0 : tier;
      rows.forEach(function (r) {
        if (!r.nEl || !r.barEl) return;
        var st = statusOf(r.sp, date, t); r.last = st;
        if (r.realEl) r.realEl.hidden = st.source !== 'real';
        try { window.dispatchEvent(new CustomEvent('twin:status-update', { detail: { id: r.sp.id, crowdLevel: st.level, color: levelColor(st.level) } })); } catch (e) {}
        var prefix = demo ? '（模拟时刻 ' + timeTxt + '）' : (previewMin !== null ? '（预览 ' + timeTxt + '）' : '');
        if (effTier > 0) {
          var pd = predictOf(r.sp, date, t, effTier / 60), predPct = Math.round(pd.p * 100);
          r.nEl.textContent = prefix + ' ' + st.n + ' 人 · ' + Math.round(st.p * 100) + '% → 预计 ' + predPct + '%';
          r.nEl.style.color = levelColor(pd.level); r.barEl.style.width = predPct + '%'; r.barEl.style.background = levelColor(pd.level);
          if (r.advEl) { r.advEl.hidden = false; r.advEl.textContent = '建议：' + (pd.closed ? '已闭馆（模拟预测）' : adviceOf(pd.p)); r.advEl.className = 'twin-advice ' + pd.level; }
        } else {
          r.nEl.textContent = prefix + ' ' + st.n + ' 人 · ' + Math.round(st.p * 100) + '%';
          r.nEl.style.color = levelColor(st.level); r.barEl.style.width = Math.round(st.p * 100) + '%'; r.barEl.style.background = levelColor(st.level);
          if (r.advEl) r.advEl.hidden = true;
        }
      });
    }
    /* ================= AI 火灾监控：模拟报警同样直接生效 ================= */
    function submitAiFireAlarm(record, streak, key) {
      streak.submitting = true;
      return window.AlarmAPI.submit({
        type: 'fire', source: 'ai', spotId: record.spotId, campus: record.campus, ts: Date.now(),
        note: 'AI 监控模拟：火灾概率连续 3 个 tickMinute 超过 60%（最近 ' + Math.round(record.p * 100) + '%）'
      }).then(function (res) {
        streak.submitted = true;
        return window.AlarmAPI.getStatus(res.id);
      }).then(function (record) {
        streak.submitting = false;
        if (fireTickStreaks[key] !== streak) return null;
        if (record && record.status === 'confirmed' && !(window.ResponseUI && window.ResponseUI.isActive())) {
          toast('AI 火灾模拟报警已直接生效'); activateResponse(record);
        }
        return record;
      }).catch(function () { streak.submitting = false; return null; });
    }
    function monitorFireTick(mins) {
      if (!window.AlarmAPI || !window.NetworkData) return Promise.resolve(null);
      var campus = twinCampus, discreteMinute = Math.floor(mins);
      return window.NetworkData.getRisk(campus, discreteMinute).then(function (risk) {
        if (campus !== twinCampus || !risk || !risk.warnings) return null;
        var seen = {}, list = risk.warnings.fire || [];
        list.forEach(function (record) {
          var key = campus + ':' + record.spotId; seen[key] = true;
          var streak = fireTickStreaks[key];
          if (record.p > 0.6) {
            if (!streak) streak = fireTickStreaks[key] = { count: 0, lastMinute: null, submitted: false, submitting: false };
            if (streak.lastMinute === discreteMinute) return;
            streak.count = streak.lastMinute == null ? 1 : streak.count + 1;
            streak.lastMinute = discreteMinute;
            if (streak.count >= 3 && !streak.submitted && !streak.submitting) submitAiFireAlarm({ spotId: record.spotId, campus: campus, p: record.p }, streak, key);
          } else if (streak) delete fireTickStreaks[key];
        });
        Object.keys(fireTickStreaks).forEach(function (key) {
          if (key.indexOf(campus + ':') === 0 && !seen[key]) delete fireTickStreaks[key];
        });
        return risk;
      }).catch(function () { return null; });
    }
    window.__forceAiFireAlarm = function (campus, spotId) {
      campus = campus || twinCampus;
      var spots = allAlarmSpots(campus);
      spotId = spotId || (lastRiskData && lastRiskCampus === campus && lastRiskData.warnings.fire[0] ? lastRiskData.warnings.fire[0].spotId : (spots[0] && spots[0].id));
      if (!spotId || !window.AlarmAPI) return Promise.reject(new Error('AI 报警测试参数不完整'));
      return window.AlarmAPI.submit({ type: 'fire', source: 'ai', spotId: spotId, campus: campus, ts: Date.now(), note: '测试函数强制触发：AI 火灾监控（模拟）' })
        .then(function (res) { return window.AlarmAPI.getStatus(res.id); })
        .then(function (record) { activateResponse(record); return record; });
    };

    function tick(force) {
      if (!openFlag) return;
      var date = new Date(), fineMedical = !!(window.ResponseUI && window.ResponseUI.isMedicalActive());
      if (demo && previewMin === null) virtualT = (virtualT + (fineMedical ? 1 / 60 : 10)) % (24 * 60);
      var mins = nowVirtual(); var t = mins / 60, timeTxt = fmtTime(mins);
      window.__twinMinute = mins;   /* E3 医疗秒级读数也只使用本时间轴。 */
      var clockTxt = previewMin !== null ? '预览 ' + timeTxt : (demo ? '模拟时刻 ' + timeTxt + (fineMedical ? ' · 医疗秒级' : ' · 600×') : ('实时 ' + timeTxt));
      if (clockTxt !== lastClockTxt) {
        lastClockTxt = clockTxt; clockEl.textContent = clockTxt;
        clockEl.classList.remove('tick'); void clockEl.offsetWidth; clockEl.classList.add('tick');
        clearTimeout(clockFlashT); clockFlashT = setTimeout(function () { clockEl.classList.remove('tick'); }, 120);
      }
      clockEl.classList.toggle('demo', demo || previewMin !== null);
      if (previewMin === null) { var tlT = document.getElementById('twinTlTime'); if (tlT) tlT.textContent = timeTxt; }
      window.__twinNight = isNightMin(mins) || (window.ZXSJ.Scene && window.ZXSJ.Scene.nightOverlay());
      document.getElementById('sec-twin').classList.toggle('twin-night', window.__twinNight);
      if (wxEl) {
        var Scene = window.ZXSJ.Scene;
        var wx = Scene ? Scene.weather() : window.ZXSJ.DataSource.getWeather();
        var sceneTag = Scene && Scene.get() !== 'live' ? ' · ' + Scene.label() + '（演示）' : '';
        var wxSource = Scene && Scene.get() !== 'live' ? '演示' : (wx.isLive ? '实时' : '演示');
        wxEl.textContent = (wx.condition === 'rain' ? '🌧' : wx.condition === 'snow' ? '❄' : '☀') + ' ' + wx.temp + '° · ' + wxSource + sceneTag;
        wxEl.title = wxSource + '天气' + (wx.text ? ' · ' + wx.text : '');
        if (window.TwinOverview && window.TwinOverview.setWeather) window.TwinOverview.setWeather(wx.condition);
      }
      if (window.ResponseUI) window.ResponseUI.tick(mins);
      var minuteKey = Math.floor(mins), refreshData = force || !fineMedical || lastDataMinute !== minuteKey;
      if (refreshData) {
        lastDataMinute = minuteKey;
        updateLifeRows(date, mins);
        /* 三维与网络业务数据按实际分钟刷新；医疗 UI 秒刷不放大业务请求频率。 */
        if (window.TwinOverview && window.TwinOverview.sync) window.TwinOverview.sync(mins);
        monitorFireTick(mins);
        renderNetPanel(currentNet);
      }
      var neededDelay = (demo || fineMedical) ? 1000 : 30000;
      if (timer && neededDelay !== timerDelay) startTimer();
    }
    function startTimer() {
      stopTimer();
      timerDelay = (demo || (window.ResponseUI && window.ResponseUI.isMedicalActive())) ? 1000 : 30000;
      timer = setInterval(function () { tick(); }, timerDelay);
    }
    function stopTimer() { if (timer) { clearInterval(timer); timer = null; } }

    function enter() {
      if (openFlag) return;
      openFlag = true;
      /* 兜底：清除可能残留的全屏遮罩/图层面板/应急横幅，避免遮挡孪生按键 */
      ['twinLayerPanel'].forEach(function (id) {
        var e = document.getElementById(id);
        if (!e) return;
        else if (e.parentNode) e.parentNode.removeChild(e);
      });
      if (!bindDone) buildDomRefs();   /* V12.1：绑定最优先，并整体 try 包住后续步骤 */
      if (window.ResponseUI) window.ResponseUI.setContext({ role: alarmRole, campus: twinCampus });
      try {
      if (!currentNet && listEl) { listEl.hidden = true; listEl.innerHTML = ''; }
      apply3dAvail();
      /* V12：挂载并启动多栋总览 3D 场景（失败也不阻断按键与心跳） */
      try {
        if (window.TwinOverview && window.TwinOverview.available()) {
          var ok = window.TwinOverview.mount(document.getElementById('twinOverviewStage'));
          window.TwinOverview.enter();
          if (ok === false) toast('当前设备 3D 初始化失败，已降级为列表模式');
        }
      } catch (e) { try { console.error('[twin] overview mount failed:', e && e.message ? e.message : e); } catch (x) {} }
      try { tick(true); } catch (e) {}
      startTimer();
      } catch (e) {
        /* V12.1：致命失败时放开 openFlag，下次进入可重试，避免「按键永久失灵」 */
        openFlag = false;
        try { console.error('[twin] enter failed:', e && e.message ? e.message : e); } catch (x) {}
        try { toast('数字孪生初始化异常，请刷新后重试'); } catch (t) {}
      }
    }
    function leave() {
      if (!openFlag) return;
      if (window.ResponseUI && window.ResponseUI.isActive() &&
        !window.ResponseUI.requestExit('确认退出应急视图并离开数字孪生？')) return false;
      if (window.ResponseUI) window.ResponseUI.clear();
      openFlag = false; stopTimer(); closeAlarmModal(false);
      lastUserAlarm = null; fireTickStreaks = {};
      closeRiskDetail(); lastRiskData = null; lastRiskCampus = '';
      if (window.TwinOverview) window.TwinOverview.leave();   /* V12：总览 3D 暂停渲染 */
      previewMin = null;
      if (segEl) segEl.style.display = '';
      var pt = document.getElementById('twinPreviewTag'); if (pt) pt.hidden = true;
      var tn = document.getElementById('twinTlNow'); if (tn) tn.hidden = true;
      var tl = document.getElementById('twinTl'); if (tl) { var d0 = new Date(); tl.value = Math.max(360, Math.min(1380, d0.getHours() * 60 + d0.getMinutes())); }
      var tlLab = document.getElementById('twinTlLabel'); if (tlLab) { tlLab.textContent = '实时'; tlLab.classList.remove('on'); }
      var sec = document.getElementById('sec-twin'); if (sec) sec.classList.remove('twin-preview', 'twin-night');
      window.__twinNight = false;
    }
    return {
      enter: enter, leave: leave, isOpen: function () { return openFlag; }, tick: tick,
      alarmState: function () {
        return { role: 'user', campus: twinCampus,
          lastUserAlarmId: lastUserAlarm ? lastUserAlarm.id : null, fireStreaks: JSON.parse(JSON.stringify(fireTickStreaks)),
          response: window.ResponseUI ? window.ResponseUI.state() : { active: false } };
      }
    };
  })();


  window.TwinModule = TwinModule;
  /* 微音效 */
  var Sfx = (function () {
    var ctx = null;
    function muted() { try { return localStorage.getItem('zxsj66_mute') !== '0'; } catch (e) { return true; } }
    function ac() { if (muted()) return null; if (!ctx) { try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return null; } } if (ctx.state === 'suspended') { try { ctx.resume(); } catch (e) {} } return ctx; }
    function tone(freq, ms, swell) {
      var c = ac(); if (!c) return;
      try { var o = c.createOscillator(), g = c.createGain(); o.type = 'sine'; o.frequency.value = freq; var t0 = c.currentTime, vol = 0.08, dur = ms / 1000; if (swell) { g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + dur * 0.4); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur); } else { g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur); } o.connect(g); g.connect(c.destination); o.start(t0); o.stop(t0 + dur + 0.02); } catch (e) {}
    }
    return { play: function (k) { if (k === 'view') tone(220, 50); else if (k === 'open3d') tone(110, 200, 1); else tone(440, 30); }, muted: muted, setMuted: function (m) { try { localStorage.setItem('zxsj66_mute', m ? '1' : '0'); } catch (e) {} } };
  })();
  window.__sfx = Sfx;


  var soundToggle = document.getElementById('soundToggle');
  if (soundToggle) { soundToggle.checked = !Sfx.muted(); soundToggle.addEventListener('change', function () { Sfx.setMuted(!soundToggle.checked); if (soundToggle.checked) Sfx.play('click'); }); }
  window.addEventListener('zxsj66:scene-change', function () { if (TwinModule.isOpen()) TwinModule.tick(true); });
  document.addEventListener('zxsj66:theme-change', function () { if (TwinModule.isOpen()) TwinModule.tick(true); });
  setTimeout(function () { TwinModule.enter(); }, 0);
})();
