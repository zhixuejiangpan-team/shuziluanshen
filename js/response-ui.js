/* 已生效报警的普通用户处置界面：疏散三步卡、AED 导航与医疗联动。 */
(function (W, D) {
  'use strict';

  var CAMPUS_LABEL = { fenglin: '枫林', ml_south: '麦庐南', ml_north: '麦庐北', jq_south: '蛟桥南', jq_north: '蛟桥北' };
  var TYPE_LABEL = { fire: '火灾', stampede: '踩踏', medical: '医疗' };
  var active = null, root = null, clocks = {}, callSeq = 0;

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function finite(value, fallback) { return isFinite(Number(value)) ? Number(value) : fallback; }
  function currentMinute() { return Math.max(0, finite(W.__twinMinute, 0)); }
  function spotName(id) {
    var hit = (W.spots || []).filter(function (s) { return s.id === id; })[0];
    return hit ? hit.name : id;
  }
  function alarmTime(ts) {
    try { return new Date(Number(ts)).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false }); }
    catch (e) { return '--:--'; }
  }
  function clockText(seconds) {
    var n = Math.max(0, Math.ceil(finite(seconds, 0))), m = Math.floor(n / 60), s = n % 60;
    return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
  }
  function secondsText(seconds) {
    var n = Math.max(0, Math.round(finite(seconds, 0)));
    return n >= 60 ? Math.floor(n / 60) + ' 分 ' + (n % 60) + ' 秒' : n + ' 秒';
  }
  function toast(message) { if (W.__toast) W.__toast(message); }
  function confirmed(record) { return record && record.status === 'confirmed'; }
  function viewKind(record) { return record.type === 'medical' ? 'medical' : 'evacuation'; }

  function ensureRoot() {
    if (root && root.isConnected) return root;
    var host = D.querySelector('.twin-mapwrap');
    if (!host) return null;
    root = D.createElement('div'); root.id = 'responseLayer'; root.className = 'response-layer';
    root.innerHTML = '<div class="response-banner" id="responseBanner" role="status" aria-live="polite"></div>' +
      '<aside class="response-panel" id="responsePanel" aria-label="本地应急处置"></aside>';
    host.appendChild(root);
    if (D.body) D.body.classList.add('response-active');
    root.addEventListener('click', onRootClick);
    return root;
  }

  function drawEvacuation() {
    if (!active || active.kind !== 'evacuation') return;
    var result = null;
    if (W.TwinOverview && W.TwinOverview.ready && W.TwinOverview.ready()) {
      try {
        result = W.TwinOverview.showEvacuationResponse({
          alarmId: active.record.id, spotId: active.record.spotId, assemblies: active.assets.assemblies
        });
      } catch (e) {}
    }
    active.evacRoute = result; active.layer3d = !!result;
  }

  function drawMedical() {
    if (!active || active.kind !== 'medical') return;
    var result = null;
    if (W.TwinOverview && W.TwinOverview.ready && W.TwinOverview.ready()) {
      try {
        result = W.TwinOverview.showMedicalResponse({
          alarmId: active.record.id, spotId: active.record.spotId, aedStations: active.assets.aedStations
        });
      } catch (e) {}
    }
    active.medicalRoutes = result; active.layer3d = !!result;
  }

  function renderBanner() {
    if (!active || !ensureRoot()) return;
    var banner = D.getElementById('responseBanner'), r = active.record;
    var main = esc(TYPE_LABEL[r.type]) + ' · ' + esc(spotName(r.spotId));
    var meta = '事发点位 ' + esc(spotName(r.spotId)) + ' · 报警记录 ' + esc(alarmTime(r.ts)) + ' · 本地模拟';
    banner.className = 'response-banner ' + (active.kind === 'medical' ? 'medical' : 'evacuation');
    banner.innerHTML = '<div class="response-banner-main"><span class="response-live-dot"></span><b>' + main + ' · 已生效</b><small>' + meta + '</small></div>' +
      '<div class="response-banner-action">' + (active.kind === 'medical' ? 'AED 导航与三方联动 · 模型推演' : '请确认方位，沿高亮路径前往集结点') + '</div>';
  }

  function panelHead(title, badge) {
    return '<header class="response-panel-head"><div><span>RESPONSE ACTIVE</span><h3>' + esc(title) + '</h3>' +
      '<p>' + esc(CAMPUS_LABEL[active.record.campus]) + ' · ' + esc(spotName(active.record.spotId)) + '</p></div>' +
      '<button type="button" class="response-exit" data-response-exit aria-label="退出应急视图">退出</button></header>' +
      '<div class="response-role-line"><span>' + esc(badge) + '</span><small>报警数据 · 非真实监测</small></div>';
  }

  function evacuationPanel() {
    var route = active.evacRoute, step = active.evacStep || 0;
    var routeHtml = route ? '<div class="response-route-card"><span>最近集结点</span><b>' + esc(route.name) + '</b>' +
      '<div><strong>' + Math.round(route.distanceMeters) + ' m</strong><small>既有路网 Dijkstra · 实际绕行长度</small></div>' +
      '<p class="' + (route.safe ? 'safe-text' : 'danger-text') + '">' + (route.safe ? '路径已通过建筑碰撞检查' : '路径未通过碰撞检查，请按现场标识撤离') + '</p></div>'
      : '<div class="response-route-card unavailable"><b>三维路径暂不可用</b><p>当前为列表降级模式；请按现场疏散标识前往最近集结点。</p></div>';
    var labels = [
      ['确认当前方位', '演示方位：' + spotName(active.record.spotId) + '（请人工核对）'],
      ['沿高亮路径撤离', route ? '前往 ' + route.name : '等待路径恢复'],
      ['抵达集结点', step >= 3 ? '已完成本次模拟疏散' : '抵达后人工确认']
    ];
    var steps = labels.map(function (x, i) {
      var done = step > i, current = step === i, disabled = i > step || step >= 3;
      return '<button type="button" class="response-evac-step ' + (done ? 'done' : current ? 'current' : '') + '" data-evac-step="' + i + '" ' + (disabled ? 'disabled' : '') + '>' +
        '<i>' + (done ? '✓' : (i + 1)) + '</i><span><b>' + esc(x[0]) + '</b><small>' + esc(x[1]) + '</small></span></button>';
    }).join('');
    return panelHead('疏散引导', '普通用户 · 人工确认') + routeHtml +
      '<div class="response-step-title"><b>三步疏散卡</b><span>' + Math.min(step, 3) + ' / 3</span></div><div class="response-evac-steps">' + steps + '</div>' +
      '<button type="button" class="response-secondary-btn" data-response-retry>重新聚焦高亮路径</button>' +
      '<p class="response-footnote">路径为既有路网模拟，不是实时定位或实景导航。退出本视图必须人工确认。</p>';
  }

  function ringHtml(p) {
    var circumference = 125.664;
    return '<div class="response-party" data-party="' + esc(p.id) + '"><div class="response-ring">' +
      '<svg viewBox="0 0 48 48" aria-hidden="true"><circle class="response-ring-track" cx="24" cy="24" r="20"></circle>' +
      '<circle class="response-ring-value" data-party-ring cx="24" cy="24" r="20" stroke-dasharray="' + circumference + '" stroke-dashoffset="' + circumference + '"></circle></svg>' +
      '<span data-party-check>…</span></div><div class="response-party-copy"><div><b>' + esc(p.name) + '</b><small>λ=' + p.lambda + ' · 期望 ' + p.expectedMinutes + 'min</small></div>' +
      '<strong data-party-status>等待响应</strong><span data-party-prob>F(t)=0% · 模型推演</span><small>' + esc(p.placeholder) + '</small></div></div>';
  }

  function medicalPanel() {
    var state = W.NetworkData.medicalResponseState(active.record.id, active.elapsedMinute || 0);
    var nearest = active.medicalRoutes && active.medicalRoutes.nearest;
    var routeHtml = nearest ? '<section class="response-aed-card"><span>argmin(tAED) · 最近 AED</span><h4>' + esc(nearest.name) + '</h4>' +
      '<div class="response-aed-metrics"><div><strong>' + Math.round(nearest.distanceMeters) + 'm</strong><small>实际路径 D</small></div>' +
      '<div><strong>' + secondsText(nearest.tAEDSeconds) + '</strong><small>tAED = 2D/3 + 30s</small></div></div>' +
      '<p class="' + (nearest.safe ? 'safe-text' : 'danger-text') + '">' + (nearest.safe ? '路网路径未穿透建筑' : '路径碰撞自检未通过，请遵循现场指引') + '</p></section>'
      : '<section class="response-aed-card unavailable"><b>AED 三维导航暂不可用</b><p>医疗倒计时与三方模型仍可使用；请按校园 AED 标识取机。</p></section>';
    var callHtml = '<section class="response-call-section"><button type="button" class="response-call-btn" data-response-call="120">拨打 120（模拟）</button><span>演示模拟 · 不会拨出真实号码</span><div id="responseCallBox" class="response-call-box" aria-live="polite"></div></section>';
    return panelHead('医疗联动', '普通用户 · 医疗引导') + routeHtml +
      '<section class="response-survival"><div><span>黄金窗口倒计时</span><strong data-golden>' + clockText(state.goldenRemainingSeconds) + '</strong></div>' +
      '<div><span>当前存活率 <em>模型推演</em></span><strong data-survival>' + Math.round(state.survival * 100) + '%</strong></div>' +
      '<p>S(t) = 70% · 0.91<sup>t</sup> · 数据来源 AHA · 已用时 <b data-elapsed>' + clockText(state.elapsedMinutes * 60) + '</b></p></section>' +
      '<div class="response-feedback"><span>4 分钟内三方总反馈率 <em>模型推演</em></span><strong data-feedback>' + state.feedbackPercent + '%</strong><small><b data-golden-count>' + state.goldenResponses + '</b> / 3 方已响应</small></div>' +
      '<section class="response-parties"><h4>三方联系 · 同时开始模型计时</h4>' + state.parties.map(ringHtml).join('') + '</section>' + callHtml +
      '<button type="button" class="response-secondary-btn" data-response-retry>重新聚焦 AED 路线</button>' +
      '<p class="response-footnote">三方响应由确定性指数分布模型推演，超过 4 分钟的响应仍会在卡片显示，但不计入黄金窗口总反馈率。120 语音只在人工点击后模拟播放。本面板不用于真实医疗决策。</p>';
  }

  function renderPanel() {
    if (!active || !ensureRoot()) return;
    var panel = D.getElementById('responsePanel');
    panel.className = 'response-panel response-' + active.kind;
    panel.innerHTML = active.kind === 'evacuation' ? evacuationPanel() : medicalPanel();
    if (active.kind === 'medical') updateMedicalDom();
    if (active.call) renderCall();
  }

  function updateMedicalDom() {
    if (!active || active.kind !== 'medical' || !root) return;
    var state = W.NetworkData.medicalResponseState(active.record.id, active.elapsedMinute || 0);
    function text(selector, value) { var el = root.querySelector(selector); if (el) el.textContent = value; }
    text('[data-golden]', clockText(state.goldenRemainingSeconds));
    text('[data-survival]', Math.round(state.survival * 100) + '%');
    text('[data-elapsed]', clockText(state.elapsedMinutes * 60));
    text('[data-feedback]', state.feedbackPercent + '%');
    text('[data-golden-count]', state.goldenResponses);
    state.parties.forEach(function (p) {
      var row = root.querySelector('[data-party="' + p.id + '"]'); if (!row) return;
      var progress = p.responded ? 1 : Math.max(0, Math.min(1, state.elapsedMinutes / Math.max(0.0001, p.responseMinutes)));
      var ring = row.querySelector('[data-party-ring]'); if (ring) ring.style.strokeDashoffset = String(125.664 * (1 - progress));
      row.classList.toggle('responded', p.responded);
      var check = row.querySelector('[data-party-check]'); if (check) check.textContent = p.responded ? '✓' : Math.round(progress * 100) + '%';
      var status = row.querySelector('[data-party-status]');
      if (status) status.textContent = p.responded ? '已响应 · ' + p.responseMinutes.toFixed(2) + 'min' : '倒计时 ' + clockText(p.remainingSeconds);
      var prob = row.querySelector('[data-party-prob]'); if (prob) prob.textContent = 'F(t)=' + Math.round(p.probability * 100) + '% · 模型推演';
    });
    active.medicalState = state;
  }

  function renderCall() {
    if (!active || !active.call || !root) return;
    var box = D.getElementById('responseCallBox'); if (!box) return;
    var call = active.call;
    box.className = 'response-call-box ' + call.status;
    box.innerHTML = call.status === 'dialing'
      ? '<span class="response-dial-animation"><i></i><i></i><i></i></span><b>正在模拟拨号…</b><small>无任何真实呼叫</small>'
      : '<b>模拟接通</b><p>' + esc(call.text) + '</p><small>' + esc(call.speechNote || '语音由浏览器 speechSynthesis 播放') + '</small>';
  }

  function startCall(kind) {
    if (!active || kind !== '120' || active.record.type !== 'medical') return;
    var id = active.record.id, campus = CAMPUS_LABEL[active.record.campus] || active.record.campus;
    var text = '120 指挥中心，江财' + campus + '校区 ' + spotName(active.record.spotId) + '医疗报警，请指示';
    active.call = { kind: kind, status: 'dialing', text: text }; renderCall();
    var seq = ++callSeq;
    setTimeout(function () {
      if (seq !== callSeq || !active || active.record.id !== id || !active.call) return;
      active.call.status = 'connected';
      if (W.speechSynthesis && typeof W.SpeechSynthesisUtterance === 'function') {
        try {
          W.speechSynthesis.cancel();
          var utter = new W.SpeechSynthesisUtterance(text); utter.lang = 'zh-CN'; utter.rate = 0.95; utter.pitch = 1;
          W.speechSynthesis.speak(utter);
        } catch (e) { active.call.speechNote = '语音播放受限；模拟接通文案已显示'; }
      } else active.call.speechNote = '当前浏览器无语音合成；模拟接通文案已显示';
      renderCall();
    }, 900);
  }

  function onRootClick(e) {
    if (!active) return;
    var target = e.target.closest ? e.target.closest('button') : null; if (!target) return;
    if (target.hasAttribute('data-response-exit')) { requestExit(); return; }
    if (target.hasAttribute('data-response-retry')) {
      if (active.kind === 'evacuation') drawEvacuation(); else drawMedical();
      renderPanel(); toast('已重新聚焦处置路线'); return;
    }
    var call = target.getAttribute('data-response-call'); if (call) { startCall(call); return; }
    var step = target.getAttribute('data-evac-step');
    if (step !== null && active.kind === 'evacuation') {
      var n = Number(step); if (n === (active.evacStep || 0) && n < 3) { active.evacStep = n + 1; renderPanel(); }
    }
  }

  function activate(record, options) {
    var opts = options || {}, campus = opts.campus || (record && record.campus);
    if (!confirmed(record) || !W.NetworkData || !record.campus || record.campus !== campus) return false;
    if (active && active.record.id !== record.id && !requestExit('切换到处置另一条已生效报警？当前应急视图将退出。')) return false;
    var kind = viewKind(record), same = active && active.record.id === record.id;
    if (!same) {
      if (!Object.prototype.hasOwnProperty.call(clocks, record.id)) clocks[record.id] = currentMinute();
      active = {
        record: record, role: 'user', campus: campus, kind: kind,
        assets: W.NetworkData.getResponseAssets(campus), startMinute: clocks[record.id], elapsedMinute: Math.max(0, currentMinute() - clocks[record.id]),
        evacStep: 0, call: null, medicalState: null
      };
    } else {
      active.record = record; active.kind = kind; active.campus = campus;
      active.elapsedMinute = Math.max(0, currentMinute() - active.startMinute);
    }
    ensureRoot();
    if (kind === 'evacuation') { drawEvacuation(); renderBanner(); }
    else { drawMedical(); renderBanner(); }
    renderPanel();
    return true;
  }

  function setContext(options) {
    if (!active) return false;
    var opts = options || {};
    if (opts.campus && opts.campus !== active.campus) { clear(); return false; }
    return activate(active.record, { campus: active.campus });
  }

  function tick(minute) {
    if (!active || active.kind !== 'medical') return;
    active.elapsedMinute = Math.max(0, finite(minute, currentMinute()) - active.startMinute);
    updateMedicalDom();
  }

  function clear() {
    ++callSeq;
    if (W.speechSynthesis) { try { W.speechSynthesis.cancel(); } catch (e) {} }
    if (W.TwinOverview && W.TwinOverview.clearResponse) { try { W.TwinOverview.clearResponse(); } catch (e) {} }
    if (root && root.parentNode) root.parentNode.removeChild(root);
    if (D.body) D.body.classList.remove('response-active');
    root = null; active = null;
  }

  function requestExit(message) {
    if (!active) return true;
    if (!W.confirm(message || '确认退出当前应急视图？疏散路线、医疗面板与三维叠加层将被清理。')) return false;
    clear(); return true;
  }

  function debugState() {
    if (!active) return { active: false };
    return {
      active: true, recordId: active.record.id, campus: active.campus, role: active.role, kind: active.kind,
      startMinute: active.startMinute, elapsedMinute: active.elapsedMinute,
      evacStep: active.evacStep || 0, layer3d: !!active.layer3d,
      medicalState: active.medicalState, call: active.call ? { kind: active.call.kind, status: active.call.status } : null,
      route: active.kind === 'medical' ? active.medicalRoutes : active.evacRoute
    };
  }

  W.ResponseUI = {
    activate: activate, setContext: setContext, tick: tick, clear: clear, requestExit: requestExit,
    isActive: function () { return !!active; },
    isMedicalActive: function () { return !!(active && active.kind === 'medical'); },
    state: debugState
  };
})(window, document);
