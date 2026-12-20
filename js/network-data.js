/* ============================================================
   智行江畔数字孪生独立版 —— 七类网络本地数据层
   - 所有结果均为确定性模拟，不发起网络请求，不连接校园业务系统；
   - 时间统一为 minutesOfDay（0-1439），校历日期可由调用方传入；
   - 生活、教育、交通、校园网、教师、应急和全网视图共用本层。
   ============================================================ */
(function () {
  'use strict';

  var CAMPUSES = ['fenglin', 'ml_south', 'ml_north', 'jq_south', 'jq_north'];
  var CAMPUS_MAP = {
    fenglin: { campus: '枫林校区', area: '主校区' },
    ml_south: { campus: '麦庐园', area: '南区' },
    ml_north: { campus: '麦庐园', area: '北区' },
    jq_south: { campus: '蛟桥园', area: '南区' },
    jq_north: { campus: '蛟桥园', area: '北区' }
  };
  /* P5：校区差异参数（食堂强度/高峰时段；宿舍分布由 data.js 点位天然区分） */
  var CAMPUS_PARAMS = {
    fenglin: { canteenFactor: 0.96, lunch: 12.0, dinner: 17.5 },
    ml_south: { canteenFactor: 1.00, lunch: 12.0, dinner: 17.5 },
    ml_north: { canteenFactor: 0.82, lunch: 11.8, dinner: 17.2 },
    jq_south: { canteenFactor: 1.06, lunch: 11.9, dinner: 17.6 },
    jq_north: { canteenFactor: 0.94, lunch: 12.1, dinner: 17.4 }
  };
  /* 所有网络数据均在本文件内确定性生成，不访问业务 API。 */

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function spotsOf(campus) {
    var m = CAMPUS_MAP[campus] || CAMPUS_MAP.ml_south;
    return (window.spots || []).filter(function (s) { return s.campus === m.campus && s.area === m.area; });
  }
  function hashSeed(s) { var h = 2166136261; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; var t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function gauss(t, mu, sig) { var d = (t - mu) / sig; return Math.exp(-d * d / 2); }
  function isExamWeek(date) {
    try {
      var nodes = (window.calendarData && window.calendarData.nodes) || [];
      var now = date.getTime();
      for (var i = 0; i < nodes.length; i++) {
        if (!/考试|院考|校考/.test(nodes[i].title)) continue;
        var t0 = new Date(nodes[i].date).getTime();
        if (Math.abs(now - t0) < 14 * 86400000) return true;
      }
    } catch (e) {}
    return false;
  }
  function netKind(sp) {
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
  function isBuildingSpot(sp) {
    if (!sp || sp.type === '其他' || sp.type === '景观') return false;
    if (/运动场|操场|球场|西湖|湖泊/.test(sp.name || '')) return false;
    return ['学院', '教学楼', '宿舍', '食堂', '快递', '行政', '礼堂', '医疗', '体育', '场馆', '图书馆', '商店'].indexOf(sp.type) >= 0;
  }
  function tierOf(crowd) { return crowd <= 60 ? 'green' : (crowd <= 85 ? 'yellow' : 'red'); }

  /* ---------- 预警模型点位表：有效面积 m² + 0/1 场景因子 ----------
     stairs=楼梯瓶颈，counter=对冲人流，lowLight=照明不足点位（仅夜间生效）。
     面积为模型有效集聚面积，不是建筑产权/建筑面积；只用于预警推演，不改点位与建筑数据。 */
  var RISK_SPOT_TABLE = {
    ml_xgxy: { area: 120, stairs: 1, counter: 0, lowLight: 0 }, ml_xihu: { area: 90, stairs: 0, counter: 1, lowLight: 1 },
    ml_ysxy: { area: 120, stairs: 1, counter: 0, lowLight: 0 }, ml_ysnl: { area: 95, stairs: 1, counter: 0, lowLight: 0 },
    ml_glxy: { area: 110, stairs: 1, counter: 0, lowLight: 0 }, ml_jsjxy: { area: 130, stairs: 1, counter: 1, lowLight: 0 },
    ml_fxy: { area: 105, stairs: 1, counter: 0, lowLight: 0 }, ml_wgyxy: { area: 105, stairs: 1, counter: 0, lowLight: 0 },
    ml_tyxy: { area: 160, stairs: 0, counter: 1, lowLight: 0 }, ml_tyg: { area: 180, stairs: 1, counter: 1, lowLight: 0 },
    ml_ydc: { area: 600, stairs: 0, counter: 1, lowLight: 1 }, ml_j1: { area: 90, stairs: 1, counter: 1, lowLight: 0 },
    ml_j2: { area: 90, stairs: 1, counter: 1, lowLight: 0 }, ml_dlt: { area: 110, stairs: 1, counter: 1, lowLight: 0 },
    ml_dshd: { area: 80, stairs: 1, counter: 1, lowLight: 0 }, ml_nanmen: { area: 28, stairs: 0, counter: 1, lowLight: 1 },
    ml_yst: { area: 42, stairs: 1, counter: 1, lowLight: 0 }, ml_est: { area: 42, stairs: 1, counter: 1, lowLight: 0 },
    ml_sf: { area: 30, stairs: 0, counter: 1, lowLight: 0 }, ml_cn: { area: 30, stairs: 0, counter: 1, lowLight: 0 },
    ml_yz: { area: 26, stairs: 0, counter: 1, lowLight: 0 }, ml_kdyz: { area: 26, stairs: 0, counter: 1, lowLight: 0 },
    ml_jla: { area: 120, stairs: 1, counter: 0, lowLight: 1 }, ml_jlb: { area: 120, stairs: 1, counter: 0, lowLight: 1 },
    ml_jlc: { area: 120, stairs: 1, counter: 0, lowLight: 1 }, ml_jld: { area: 120, stairs: 1, counter: 0, lowLight: 1 },
    ml_jle: { area: 120, stairs: 1, counter: 0, lowLight: 1 }, ml_m6: { area: 28, stairs: 0, counter: 1, lowLight: 1 },
    ml_tsg: { area: 240, stairs: 1, counter: 1, lowLight: 0 },
    ml_gsglxy: { area: 120, stairs: 1, counter: 1, lowLight: 0 }, ml_bqst: { area: 42, stairs: 1, counter: 1, lowLight: 0 },
    ml_bmen: { area: 28, stairs: 0, counter: 1, lowLight: 1 }, ml_bnm: { area: 28, stairs: 0, counter: 1, lowLight: 1 },
    jq_dshd: { area: 80, stairs: 1, counter: 1, lowLight: 0 }, jq_zzzx: { area: 55, stairs: 1, counter: 0, lowLight: 0 },
    jq_nqst: { area: 42, stairs: 1, counter: 1, lowLight: 0 }, jq_xdf: { area: 45, stairs: 0, counter: 0, lowLight: 0 },
    jq_nqj1: { area: 90, stairs: 1, counter: 1, lowLight: 0 }, jq_sjjx: { area: 75, stairs: 1, counter: 1, lowLight: 0 },
    jq_mmyz: { area: 26, stairs: 0, counter: 1, lowLight: 0 }, jq_nqbg: { area: 90, stairs: 1, counter: 0, lowLight: 0 },
    jq_gjjl: { area: 55, stairs: 1, counter: 0, lowLight: 0 }, jq_nm: { area: 28, stairs: 0, counter: 1, lowLight: 1 },
    jq_gsyh: { area: 35, stairs: 0, counter: 0, lowLight: 0 }, jq_gwc: { area: 65, stairs: 0, counter: 1, lowLight: 0 },
    jq_yz: { area: 26, stairs: 0, counter: 1, lowLight: 0 }, jq_bm: { area: 28, stairs: 0, counter: 1, lowLight: 1 },
    jq_kjsxy: { area: 110, stairs: 1, counter: 1, lowLight: 0 }, jq_spm: { area: 80, stairs: 1, counter: 0, lowLight: 0 },
    jq_yd: { area: 35, stairs: 0, counter: 0, lowLight: 0 }, jq_bqbg: { area: 90, stairs: 1, counter: 0, lowLight: 0 },
    jq_gh: { area: 55, stairs: 1, counter: 0, lowLight: 0 }, jq_bqst: { area: 42, stairs: 1, counter: 1, lowLight: 0 },
    jq_hwjy: { area: 100, stairs: 1, counter: 0, lowLight: 0 }, jq_hwky: { area: 45, stairs: 0, counter: 0, lowLight: 0 },
    jq_tw: { area: 180, stairs: 1, counter: 1, lowLight: 0 }, jq_zhzl: { area: 55, stairs: 1, counter: 0, lowLight: 0 },
    jq_xyy: { area: 60, stairs: 1, counter: 0, lowLight: 0 }, jq_yjsy: { area: 90, stairs: 1, counter: 0, lowLight: 0 },
    jq_ysl: { area: 90, stairs: 1, counter: 1, lowLight: 0 }, jq_yy: { area: 140, stairs: 1, counter: 1, lowLight: 0 },
    jq_tyg: { area: 180, stairs: 1, counter: 1, lowLight: 0 }, jq_csgg: { area: 120, stairs: 1, counter: 1, lowLight: 0 },
    jq_kjxy: { area: 120, stairs: 1, counter: 1, lowLight: 0 }, jq_dlt: { area: 110, stairs: 1, counter: 1, lowLight: 0 },
    jq_yt: { area: 26, stairs: 0, counter: 1, lowLight: 0 }, jq_ydc: { area: 600, stairs: 0, counter: 1, lowLight: 1 },
    jq_sjkx: { area: 100, stairs: 1, counter: 0, lowLight: 0 }
  };
  function riskProfile(sp) {
    return RISK_SPOT_TABLE[sp.id] || { area: isBuildingSpot(sp) ? 100 : 80, stairs: 0, counter: 0, lowLight: 0 };
  }
  function warningLevel(p) {
    if (p < 0.2) return { level: 'low', color: 'green', text: '低' };
    if (p <= 0.5) return { level: 'medium', color: 'yellow', text: '中' };
    return { level: 'high', color: 'red', text: '高' };
  }
  function warningWeather() {
    var Scene = window.ZXSJ && window.ZXSJ.Scene, DS = window.ZXSJ && window.ZXSJ.DataSource;
    var wx = Scene && Scene.weather ? Scene.weather() : (DS ? DS.getWeather() : { condition: 'sunny', temp: 20, rh: 60, wind: 1 });
    var condition = wx.condition || 'sunny';
    var rh = wx.rh != null ? +wx.rh : (wx.humidity != null ? +wx.humidity : (condition === 'rain' ? 90 : condition === 'snow' ? 75 : 60));
    var wind = wx.wind != null ? +wx.wind : (condition === 'sunny' ? 1 : 2);
    var demo = Scene && Scene.get && Scene.get() !== 'live';
    return {
      condition: condition, temp: isFinite(+wx.temp) ? +wx.temp : 20,
      rh: clamp(isFinite(rh) ? rh : 60, 0, 100), wind: clamp(isFinite(wind) ? wind : 1, 0, 12),
      source: 'demo', label: demo ? Scene.label() + '（演示）' : '本地演示天气'
    };
  }
  function fireLoadOf(sp) {
    var k = netKind(sp), tags = (sp.tags || []).join('');
    if (k === 'canteen') return { value: 1.5, label: '食堂后厨' };
    if (sp.type === '宿舍' || k === 'dorm') return { value: 1.2, label: '宿舍' };
    if (k === 'library') return { value: 0.9, label: '图书馆' };
    if (isTeachingSpot(sp)) return { value: 1.0, label: '教学楼' };
    if (/运动场|操场|西湖|湖泊|校门/.test((sp.name || '') + tags)) return { value: 0.3, label: '露天' };
    if (sp.type === '其他' && !/博物馆|科研/.test(tags)) return { value: 0.3, label: '露天' };
    return { value: 1.0, label: '一般室内（按教学楼基准）' };
  }
  function buildWarnings(campus, mins) {
    var DS = window.ZXSJ && window.ZXSJ.DataSource, Scene = window.ZXSJ && window.ZXSJ.Scene;
    var wx = warningWeather(), night = mins < 7 * 60 || mins >= 19 * 60 || !!(Scene && Scene.nightOverlay && Scene.nightOverlay());
    var stampede = [], fire = [];
    eduSpotsOf(campus).forEach(function (sp) {
      var profile = riskProfile(sp), crowd;
      if (sp.virtual && window.ZXSJ && window.ZXSJ.calculateCrowd) crowd = window.ZXSJ.calculateCrowd(sp, mins);
      else crowd = DS ? DS.getCrowd(sp.id, mins) : { n: 0, source: 'simulation' };
      var n = Math.max(0, Math.round(crowd.n || 0)), rho = n / profile.area;
      var lighting = profile.lowLight && night ? 1 : 0;
      var baseStampede = 1 / (1 + Math.exp(-2.5 * (rho - 4.0)));
      var correction = 1 + 0.3 * profile.stairs + 0.2 * profile.counter + 0.15 * lighting;
      var rawStampede = baseStampede * correction, ps = Math.min(0.95, rawStampede), sl = warningLevel(ps);
      stampede.push({
        spotId: sp.id, name: sp.name, rho: rho, p: ps, level: sl.level, color: sl.color, levelText: sl.text,
        percent: Math.round(ps * 100), n: n, area: profile.area, criticalRho: 4.0, baseP: baseStampede,
        factors: { staircase: profile.stairs, counterflow: profile.counter, lighting: lighting },
        factorMeta: { lightingPreset: profile.lowLight, night: night ? 1 : 0 },
        weights: { staircase: 0.3, counterflow: 0.2, lighting: 0.15 },
        correction: correction, rawP: rawStampede, cap: 0.95, capped: rawStampede > 0.95,
        crowdSource: crowd.source || 'simulation', model: 'Fruin', simulated: true
      });
      var idx = (100 - wx.rh) / 20 + (wx.temp - 5) / 10 + 0.5 * wx.wind;
      var load = fireLoadOf(sp), baseFire = 1 / (1 + Math.exp(-(idx - 4.5)));
      var rawFire = load.value * baseFire, pf = Math.min(0.90, rawFire), fl = warningLevel(pf);
      fire.push({
        spotId: sp.id, name: sp.name, idx: idx, p: pf, level: fl.level, color: fl.color, levelText: fl.text,
        percent: Math.round(pf * 100), rh: wx.rh, temp: wx.temp, wind: wx.wind,
        weatherCondition: wx.condition, weatherSource: wx.source, weatherLabel: wx.label,
        load: load.value, loadLabel: load.label, baseP: baseFire, rawP: rawFire,
        cap: 0.90, capped: rawFire > 0.90, model: 'Angstrom-Load', simulated: true
      });
    });
    return { stampede: stampede, fire: fire, meta: { weather: wx, night: night, simulated: true } };
  }

  /* 教育时段分桶：课表节点（8:00/12:00/14:00/17:30/19:00/21:30/22:30） */
  function eduPeriodOf(min) {
    var m = clamp(min | 0, 0, 1439);
    if (m >= 1350) return 7;   /* 22:30+ 闭馆 */
    if (m >= 1290) return 6;   /* 21:30-22:30 收尾 */
    if (m >= 1140) return 5;   /* 19:00-21:30 晚自习 */
    if (m >= 1050) return 4;   /* 17:30-19:00 晚饭 */
    if (m >= 840) return 3;    /* 14:00-17:30 下午课 */
    if (m >= 720) return 2;    /* 12:00-14:00 午休 */
    if (m >= 480) return 1;    /* 08:00-12:00 早课 */
    return 0;                  /* 06:00-08:00 闭馆 */
  }
  var EDU_OPEN = [0.02, 0.65, 0.40, 0.70, 0.30, 0.85, 0.20, 0.02];
  var EDU_ANCHORS = [360, 480, 720, 840, 1050, 1140, 1290, 1350];
  var CLASS_BLOCKS = [[480, 570], [580, 720], [840, 930], [940, 1050], [1140, 1230]];

  function isTeachingSpot(sp) {
    return netKind(sp) === 'academic' && (sp.type === '学院' || sp.type === '教学楼' || /学院|教学楼|实践教学中心/.test(sp.name || ''));
  }
  function shortBuildingName(name) {
    var n = String(name || '教室');
    if (/南区第一教学楼/.test(n)) return '南一教';
    var m = n.match(/^[一二三四五六七八九]教学楼/);
    if (m) return m[0].replace('教学楼', '教');
    return n.replace(/（.*?）/g, '').replace(/大学|现代产业|实践教学中心|综合实验教学中心|管理学院|学院|教学楼|中心|楼/g, '').slice(0, 5) || '教室';
  }
  function classState(roomId, minute) {
    for (var i = 0; i < CLASS_BLOCKS.length; i++) {
      var b = CLASS_BLOCKS[i], busy = hashSeed(roomId + ':class:' + i) % 100 < 58;
      if (!busy) continue;
      if (minute >= b[0] && minute < b[1]) return { busy: true, release: false };
      if (minute >= b[1] && minute < b[1] + 10) return { busy: false, release: true };
    }
    return { busy: false, release: false };
  }
  /* 分钟级有界随机游走：同一分钟完全可复现；常规每分钟最多 1 人，下课释放最多 3 人。 */
  function roomOccupancy(roomId, capacity, minute, baseRatio, classroom) {
    var period = eduPeriodOf(minute), start = Math.min(EDU_ANCHORS[period], minute), prev = -1;
    for (var m = start; m <= minute; m++) {
      var cs = classroom ? classState(roomId, m) : { busy: false, release: false };
      var ratio = cs.busy ? 1 : baseRatio;
      var jitter = (hashSeed(roomId + ':minute:' + m) % 7) - 3;
      var target = clamp(Math.round(capacity * ratio) + jitter, 0, capacity);
      if (prev < 0) prev = target;
      else {
        var step = cs.release ? 3 : 1;
        prev += clamp(target - prev, -step, step);
      }
    }
    return clamp(prev, 0, capacity);
  }
  function majorOfBuilding(name) {
    var n = String(name || '');
    if (/VR|虚拟现实/i.test(n)) return '虚拟现实技术';
    if (/信息管理/.test(n)) return '信息管理与信息系统';
    if (/外国语/.test(n)) return '英语';
    if (/金融/.test(n)) return '金融学';
    if (/会计/.test(n)) return '会计学';
    if (/法学/.test(n)) return '法学';
    if (/工商|科技商/.test(n)) return '工商管理';
    if (/计算机|人工智能|数据科技/.test(n)) return '计算机科学与技术';
    if (/财税|公共管理|税票/.test(n)) return '财政学';
    if (/艺术|设计|影视/.test(n)) return '数字媒体艺术';
    if (/体育|游泳|运动/.test(n)) return '体育教育';
    if (/图书|图文/.test(n)) return '图书情报与档案管理';
    if (/经济/.test(n)) return '经济学';
    return '通识教育';
  }
  function eduSpotsOf(campus) {
    var list = spotsOf(campus).slice();
    /* 与既有三维总览使用同一合成图书馆锚点；不修改 MLX 足迹表。 */
    if (campus === 'ml_south' && !list.some(function (s) { return s.id === 'ml_tsg'; })) {
      list.push({ id: 'ml_tsg', name: '图书馆', type: '教学楼', tags: ['图书馆', '自习'], lng: 115.81655, lat: 28.72883, virtual: true });
    }
    return list;
  }

  /* ---------- 模拟器 ---------- */
  var simulate = {
    /* 生活网络：【真实接口契约】GET /api/life?campus=ml_south&t=720 频率 30s */
    life: function (campus, minute, date) {
      var mins = clamp(minute | 0, 0, 1439);
      var day = date || new Date();
      var t = mins / 60;
      var DS = window.ZXSJ && window.ZXSJ.DataSource;
      var CP = CAMPUS_PARAMS[campus] || CAMPUS_PARAMS.ml_south;
      var spots = spotsOf(campus);
      var canteens = [], expresses = [], buildings = [];
      spots.forEach(function (sp) {
        var k = netKind(sp);
        if (k === 'canteen') {
          var P = CAMPUS_PARAMS[campus] || CAMPUS_PARAMS.ml_south;
          var rawBase = DS ? DS.getCrowd(sp.id, mins, day).level : 40;
          var base = clamp(Math.round(rawBase * P.canteenFactor + (gauss(t, P.lunch, 1.1) + gauss(t, P.dinner, 1.1)) * 16 * P.canteenFactor), 0, 100);
          var rnd = mulberry32(hashSeed(sp.id + ':win'));
          var floors = [];
          for (var f = 1; f <= 2; f++) {
            var wc = 4 + Math.floor(rnd() * 3);   /* 每层 4-6 窗 */
            var windows = [];
            for (var w = 0; w < wc; w++) {
              windows.push({ id: sp.id + ':f' + f + ':w' + w, name: f + 'F-' + (w + 1) + '号窗', crowd: clamp(Math.round(base * (0.75 + rnd() * 0.5)), 0, 100) });
            }
            floors.push({ floor: f, windows: windows });
          }
          canteens.push({ id: sp.id, name: sp.name, spotId: sp.id, crowd: base, floors: floors });
          buildings.push({ spotId: sp.id, name: sp.name, kind: 'canteen', crowd: base, color: tierOf(base) });
        } else if (k === 'express') {
          /* 取件峰 16:00~19:00、寄件峰 12:00~14:00，独立波动 */
          var weekend = day.getDay() === 0 || day.getDay() === 6;
          var pickup = clamp(Math.round((0.9 * gauss(t, CP.dinner, 1.6) + (weekend ? 0.15 : 0)) * 100), 0, 100);
          var delivery = clamp(Math.round(0.85 * gauss(t, CP.lunch + 1, 1.2) * 100), 0, 100);
          if (t < 9 || t > 20) { pickup = Math.round(pickup * 0.1); delivery = Math.round(delivery * 0.1); }
          expresses.push({ id: sp.id, name: sp.name, spotId: sp.id, pickup: pickup, delivery: delivery });
          buildings.push({ spotId: sp.id, name: sp.name, kind: 'express', crowd: Math.max(pickup, delivery), color: tierOf(Math.max(pickup, delivery)) });
        }
      });
      return { campus: campus, minute: mins, buildings: buildings, canteens: canteens, expresses: expresses };
    },
    /* 教育网络：【真实接口契约】GET /api/edu?campus=&t= 频率 30s（分钟缓存） */
    edu: function (campus, minute, date) {
      var mins = clamp(minute | 0, 0, 1439);
      var day = date || new Date();
      var period = eduPeriodOf(mins);
      var openRate = EDU_OPEN[period];
      var exam = isExamWeek(day);
      var DS = window.ZXSJ && window.ZXSJ.DataSource;
      var spots = eduSpotsOf(campus);
      var teachings = [], library = null, buildings = [], classrooms = [], studyRoomsAll = [];
      /* 资源充足校区选 3 栋真实建筑做逐间细化；稀疏校区不虚构楼栋。
         2 栋时 5×8~9 间，3 栋时 4×7~8 间，校区总量控制在约 80~150。 */
      var candidates = spots.filter(isTeachingSpot).sort(function (a, b) {
        var ap = a.type === '教学楼' ? 0 : 1, bp = b.type === '教学楼' ? 0 : 1;
        return ap - bp;
      });
      var detailed = candidates.slice(0, 3), detailedCount = detailed.length;
      var detailedIds = detailed.map(function (sp) { return sp.id; });
      spots.forEach(function (sp) {
        var k = netKind(sp);
        if (isTeachingSpot(sp)) {
          var rnd = mulberry32(hashSeed(sp.id + ':zone'));
          var floors = [], rooms = [], isDetailed = detailedIds.indexOf(sp.id) !== -1;
          var floorCount = isDetailed ? (detailedCount <= 2 ? 5 : 4) : 3;
          for (var f = 1; f <= floorCount; f++) {
            var zc = 2 + Math.floor(rnd() * 2), zones = [];
            for (var z = 0; z < zc; z++) {
              var total = 8;
              var open = clamp(Math.round(total * openRate * (0.8 + rnd() * 0.4)), 0, total);
              zones.push({ id: sp.id + ':f' + f + ':z' + z, name: f + 'F-' + String.fromCharCode(65 + z) + '区', open: open, total: total });
            }
            floors.push({ floor: f, zones: zones });
            if (!isDetailed) continue;
            var roomRnd = mulberry32(hashSeed(sp.id + ':rooms:' + f));
            var basePerFloor = detailedCount === 1 ? 8 : (detailedCount === 2 ? 8 : 7);
            var roomCount = basePerFloor + Math.floor(roomRnd() * (detailedCount === 1 ? 3 : 2));
            for (var r = 0; r < roomCount; r++) {
              var roomId = sp.id + ':classroom:' + f + ':' + r;
              var capacity = 30 + Math.floor(roomRnd() * 4) * 10;
              var baseRatio = clamp(0.10 + openRate * 0.50 + (exam ? 0.08 : 0), 0.03, 0.82);
              var occupants = roomOccupancy(roomId, capacity, mins, baseRatio, true);
              var room = {
                id: roomId, spotId: sp.id, buildingName: sp.name, kind: 'classroom', floor: f,
                name: shortBuildingName(sp.name) + f + (r < 9 ? '0' : '') + (r + 1),
                capacity: capacity, occupants: occupants, openSeats: capacity - occupants,
                occupancy: Math.round(occupants / capacity * 100), inClass: classState(roomId, mins).busy
              };
              rooms.push(room); classrooms.push(room);
            }
          }
          teachings.push({ id: sp.id, name: sp.name, spotId: sp.id, floors: floors, rooms: rooms, openRate: Math.round(openRate * 100) });
          buildings.push({ spotId: sp.id, name: sp.name, kind: 'teaching', openRate: Math.round(openRate * 100) });
        } else if (k === 'library' && !library) {
          var base = DS ? DS.getCrowd(sp.id, mins, day).level : 30;
          var rr = mulberry32(hashSeed(sp.id + ':room'));
          var rc = 8 + Math.floor(rr() * 5), studyRooms = [];
          for (var sr = 0; sr < rc; sr++) {
            var seats = 36 + Math.floor(rr() * 7) * 6;
            var eveningLift = period === 5 ? 0.12 : 0;
            var ratio = clamp(base / 100 * (0.58 + openRate * 0.42) + eveningLift + (exam ? 0.12 : 0), 0.02, 0.96);
            var roomId2 = sp.id + ':study:' + sr;
            var people = roomOccupancy(roomId2, seats, mins, ratio, false);
            var crowd = Math.round(people / seats * 100);
            var study = {
              id: roomId2, spotId: sp.id, buildingName: sp.name, kind: 'study', floor: 1 + sr % 3,
              name: String.fromCharCode(65 + sr) + '区自习室', capacity: seats, occupants: people,
              crowd: crowd, occupancy: crowd, openSeats: Math.max(0, seats - people)
            };
            studyRooms.push(study); studyRoomsAll.push(study);
          }
          library = { id: sp.id, name: sp.name, spotId: sp.id, studyRooms: studyRooms, exam: exam };
          buildings.push({ spotId: sp.id, name: sp.name, kind: 'library', openRate: Math.round(openRate * 100) });
        }
      });
      return {
        campus: campus, minute: mins, period: period, exam: exam, buildings: buildings,
        teachings: teachings, library: library, classrooms: classrooms, studyRooms: studyRoomsAll,
        simulated: true
      };
    },
    /* 交通网络：【契约】GET /api/traffic?campus=&t= 频率 30s（单车位置由视图逐帧插值）
       每校区仅在途 5~8 辆，其余回停车点；路线使用稳定种子，30s 同步不重建逐帧路径。 */
    traffic: function (campus, minute) {
      var mins = clamp(minute | 0, 0, 1439), t = mins / 60;
      var rnd = mulberry32(hashSeed(campus + ':traffic'));
      var net = roadNetwork(campus);
      var parkings = net.parkings, R = net.roads;
      if (!parkings.length) return { campus: campus, minute: mins, peak: false, roads: [], parkings: [], bikes: [], ridingCount: 0, simulated: true };
      function connected(cur) { return R.filter(function (r) { return r.a === cur || r.b === cur; }); }
      function buildRoute(start) {
        var cur = start, route = [];
        for (var step = 0; step < 5; step++) {
          var cands = connected(cur); if (!cands.length) break;
          var r = cands[Math.floor(rnd() * cands.length)];
          route.push({ roadId: r.id, dir: (r.a === cur) ? 1 : -1 });
          cur = (r.a === cur) ? r.b : r.a;
        }
        return route;
      }
      var N = Math.max(40, parkings.length * 10), bikes = [], peak = (t >= 7.5 && t <= 8.5) || (t >= 17 && t <= 18.5);
      var ridingCount = Math.min(N, 5 + hashSeed(campus + ':riding:' + Math.floor(mins / 5)) % 4);
      var dorms = parkings.filter(function (p) { return p.kind === 'dorm'; });
      for (var bi = 0; bi < N; bi++) {
        if (bi >= ridingCount) {
          var pk = parkings[Math.floor(rnd() * parkings.length)];
          pk.bikes++;
          bikes.push({ id: 'b' + bi, status: 'idle', parkingId: pk.id, route: null, routeIdx: 0, t: 0, speed: 0, waitUntil: 0 });
        } else {
          var start = Math.floor(rnd() * parkings.length);
          if (peak && dorms.length && rnd() < 0.3) start = parkings.indexOf(dorms[Math.floor(rnd() * dorms.length)]);
          var route2 = [], endIndex = start;
          /* 在途路线不能绕回起点；有限次确定性重取，兜底使用一条既有相连道路。 */
          for (var attempt = 0; attempt < 6; attempt++) {
            route2 = buildRoute(start); endIndex = start;
            if (route2.length) {
              var lastRoad = R.filter(function (r) { return r.id === route2[route2.length - 1].roadId; })[0];
              if (lastRoad) endIndex = route2[route2.length - 1].dir === 1 ? lastRoad.b : lastRoad.a;
            }
            if (endIndex !== start) break;
          }
          if (endIndex === start) {
            var direct = connected(start)[0];
            if (direct) {
              route2 = [{ roadId: direct.id, dir: direct.a === start ? 1 : -1 }];
              endIndex = direct.a === start ? direct.b : direct.a;
            }
          }
          var lowbat = rnd() < 0.1;
          bikes.push({
            id: 'b' + bi, status: lowbat ? 'lowbat' : 'riding', parkingId: null,
            originParkingId: parkings[start].id, destinationParkingId: parkings[endIndex].id,
            route: route2, routeIdx: 0, t: rnd(), speed: (lowbat ? 0.03 : 0.06) + rnd() * 0.06,
            waitUntil: 0, waitProb: 0.3, waitMs: 3000 + rnd() * 3000
          });
        }
      }
      return { campus: campus, minute: mins, peak: peak, roads: R, parkings: parkings, bikes: bikes, ridingCount: ridingCount, simulated: true };
    },
    /* 校园网网络：【契约】GET /api/wifi?campus=&t= → { buildings:[{spotId,density,occupancy}] } 频率 30s */
    wifi: function (campus, minute) {
      var mins = clamp(minute | 0, 0, 1439), t = mins / 60;
      var spots = spotsOf(campus).filter(isBuildingSpot);
      var buildings = spots.map(function (sp) {
        /* 静庐等宿舍别名不落入默认 academic，保证宿舍时段节律与热图色带正确。 */
        var k = sp.type === '宿舍' ? 'dorm' : netKind(sp), base = 40;
        if (k === 'canteen') base = 60 * (gauss(t, 12, 1.2) + gauss(t, 17.5, 1.2));
        else if (k === 'library') base = 50 + 40 * gauss(t, 19, 3);
        else if (k === 'dorm') base = 25 + 55 * gauss(t, 21, 2.5) + 25 * gauss(t, 8, 2);
        else if (k === 'academic') base = 30 + 60 * (gauss(t, 10, 2) + gauss(t, 15, 2));
        else if (k === 'admin') base = 20 + 50 * gauss(t, 10, 3);
        else base = 30 + 30 * gauss(t, 18, 3);
        if (t < 6 || t > 23) base *= 0.15;
        var density = clamp(Math.round(base), 0, 100);
        var occupancy = clamp(Math.round(density * 0.8 + (hashSeed(sp.id) % 20)), 0, 100);
        var devices = Math.max(1, Math.round(8 + density * (2.2 + hashSeed(sp.id + ':devices') % 14 / 10)));
        var dbm = clamp(-67 + hashSeed(sp.id + ':signal') % 17 - Math.round(occupancy / 35), -85, -45);
        var signalRating = dbm >= -58 ? '优' : (dbm >= -68 ? '良' : (dbm >= -78 ? '中' : '差'));
        var recommendScore = Math.round((dbm + 90) * 2 + (100 - occupancy) * 0.35 - devices * 0.01);
        return {
          spotId: sp.id, name: sp.name, lng: sp.lng, lat: sp.lat,
          density: density, occupancy: occupancy, devices: devices, dbm: dbm,
          signalRating: signalRating, recommendScore: recommendScore
        };
      });
      return { campus: campus, minute: mins, buildings: buildings, simulated: true };
    },
    /* 教师网络：【契约】GET /api/teachers?campus=&t= 频率 30s
       新增 title/major/buildingName/anonymousName；同专业同职称按种子排序匿名编号。 */
    teachers: function (campus, minute) {
      var mins = clamp(minute | 0, 0, 1439), t = mins / 60;
      var spots = spotsOf(campus);
      var rnd = mulberry32(hashSeed(campus + ':teachers'));
      var COURSE_COLORS = { '正课': '#FF2E63', '实验': '#08D9D6', '讲座': '#F9ED69', '自习': '#6BCB77', '体育': '#F9ED69', '美育': '#08D9D6' };
      var COURSE_TYPES = ['正课', '实验', '讲座', '自习', '体育', '美育'];
      var teachers = [], courses = [];
      spots.forEach(function (sp) {
        var k = netKind(sp);
        if (k !== 'academic' && k !== 'library' && k !== 'admin') return;
        var n = 1 + Math.floor(rnd() * 3);
        var inClass = (t >= 8 && t < 12) || (t >= 14 && t < 17.5) || (t >= 19 && t < 21.5);
        for (var i = 0; i < n; i++) {
          var busy = inClass && rnd() < 0.6, titlePick = rnd();
          var title = titlePick < 0.4 ? '讲师' : (titlePick < 0.8 ? '副教授' : '教授');
          var major = majorOfBuilding(sp.name);
          teachers.push({
            spotId: sp.id, name: '', buildingName: sp.name, title: title, major: major,
            status: busy ? 'busy' : 'free', freeAt: busy ? null : mins,
            _order: hashSeed(campus + ':' + sp.id + ':teacher:' + i)
          });
        }
        var winN = k === 'academic' ? 6 : 3;
        for (var w = 0; w < winN; w++) {
          var type = COURSE_TYPES[Math.floor(rnd() * COURSE_TYPES.length)];
          var t0 = 8 + Math.floor(rnd() * 10);
          courses.push({ spotId: sp.id, floor: 1 + Math.floor(rnd() * 3), window: w, name: type + '课 · ' + (1 + Math.floor(rnd() * 6)) + ' 班', type: type, color: COURSE_COLORS[type], start: t0, end: t0 + 1 + Math.floor(rnd() * 2) });
        }
      });
      var groups = {};
      teachers.forEach(function (teacher) {
        var key = teacher.major + '|' + teacher.title;
        (groups[key] = groups[key] || []).push(teacher);
      });
      Object.keys(groups).forEach(function (key) {
        groups[key].sort(function (a, b) { return a._order - b._order; }).forEach(function (teacher, i) {
          teacher.anonymousName = '老师' + (i + 1);
          teacher.name = teacher.title + ' · ' + teacher.major + ' · ' + teacher.anonymousName;
          delete teacher._order;
        });
      });
      var majors = [];
      teachers.forEach(function (teacher) { if (majors.indexOf(teacher.major) === -1) majors.push(teacher.major); });
      return { campus: campus, minute: mins, teachers: teachers, courses: courses, majors: majors.sort(), simulated: true };
    },
    /* 应急风险预测：【契约】GET /api/risk?campus=&t= 综合各网络异常评分 */
    risk: function (campus, minute) {
      var mins = clamp(minute | 0, 0, 1439);
      var items = [], maxScore = 0;
      try {
        var life = simulate.life(campus, mins);
        (life.buildings || []).forEach(function (b) {
          var s = 0, reasons = [];
          if (b.crowd > 90) { s += 40; reasons.push('拥挤度 ' + b.crowd + '%'); }
          if (b.crowd > 95) { s += 20; reasons.push('持续高位'); }
          if (s > 0) { items.push({ spotId: b.spotId, name: b.name, kind: 'life', score: Math.min(100, s), reasons: reasons }); }
        });
        var wifi = simulate.wifi(campus, mins);
        (wifi.buildings || []).forEach(function (b) {
          if (b.density > 90) items.push({ spotId: b.spotId, name: b.name, kind: 'wifi', score: b.density, reasons: ['网络密度 ' + b.density + '%'] });
        });
      } catch (e) {}
      items.forEach(function (x) { if (x.score > maxScore) maxScore = x.score; });
      /* 预警为附加契约：原 score/items 保持原语义，供旧摘要兼容。 */
      var warningResult = buildWarnings(campus, mins);
      return {
        campus: campus, minute: mins, score: maxScore, items: items,
        warnings: { stampede: warningResult.stampede, fire: warningResult.fire },
        warningMeta: warningResult.meta
      };
    },
    /* 人流色带：【契约】GET /api/flow?campus=&t= 沿路网密度 0~100（复用路网） */
    flow: function (campus, minute) {
      var mins = clamp(minute | 0, 0, 1439), t = mins / 60;
      var net = roadNetwork(campus);
      var life = simulate.life(campus, mins);
      var peak = (t >= 7.5 && t <= 8.5) || (t >= 17 && t <= 18.5);
      var roads = net.roads.map(function (r) {
        var a = net.parkings[r.a], b = net.parkings[r.b], ca = 0, cb = 0;
        (life.buildings || []).forEach(function (bd) { if (bd.spotId === a.spotId) ca = bd.crowd; if (bd.spotId === b.spotId) cb = bd.crowd; });
        var base = (ca + cb) / 2;
        var density = clamp(Math.round(base * (peak ? 1.25 : 1)), 5, 100);
        return { id: r.id, lngA: a.lng, latA: a.lat, lngB: b.lng, latB: b.lat, spotA: a.spotId, spotB: b.spotId, density: density };
      });
      return { campus: campus, minute: mins, roads: roads };
    },
  };

  /* 教育缓存：校区 + 日期 + 分钟；30s 内重复读取稳定，跨分钟执行确定性小步游走。 */
  var eduCache = null;
  function getEduCached(campus, minute) {
    var c = CAMPUS_MAP[campus] ? campus : 'ml_south';
    var t = clamp(minute | 0, 0, 1439);
    var d = new Date();
    var key = c + '|' + d.toDateString() + '|' + t;
    if (eduCache && eduCache.key === key) return eduCache.result;
    eduCache = { key: key, result: simulate.edu(c, t, d) };
    return eduCache.result;
  }

  /* 路网生成（traffic / flow 共用，确定性、无随机） */
  function roadNetwork(campus) {
    var spots = spotsOf(campus);
    var pkSpots = spots.filter(function (sp) { var k = netKind(sp); return k === 'dorm' || k === 'admin' || k === 'canteen'; });
    if (pkSpots.length < 8) pkSpots = spots.slice(0, 10);
    var usedParkingNames = {};
    var buildingAnchors = spots.filter(isBuildingSpot);
    var parkings = pkSpots.slice(0, 12).map(function (sp, i) {
      var nearest = sp, best = Infinity;
      buildingAnchors.forEach(function (anchor) {
        var dx = (anchor.lng - sp.lng) * 97660, dz = (anchor.lat - sp.lat) * 110574;
        var dist = dx * dx + dz * dz;
        if (dist < best) { best = dist; nearest = anchor; }
      });
      var baseName = nearest.name + '停车点', name = baseName;
      if (usedParkingNames[baseName]) {
        var dx2 = (sp.lng - nearest.lng) * 97660, dz2 = (sp.lat - nearest.lat) * 110574;
        var bearing = Math.abs(dx2) > Math.abs(dz2) ? (dx2 >= 0 ? '东侧' : '西侧') : (dz2 >= 0 ? '北侧' : '南侧');
        name = baseName + '·' + bearing;
      }
      usedParkingNames[baseName] = (usedParkingNames[baseName] || 0) + 1;
      return { id: 'pk' + i, spotId: sp.id, anchorSpotId: nearest.id, name: name, kind: netKind(sp), lng: sp.lng, lat: sp.lat, capacity: 24, bikes: 0 };
    });
    if (!parkings.length) return { parkings: [], roads: [] };
    var R = [];
    parkings.forEach(function (p, i) {
      var ds = parkings.map(function (q, j) { return { j: j, d: (q.lng - p.lng) * (q.lng - p.lng) + (q.lat - p.lat) * (q.lat - p.lat) }; })
        .filter(function (x) { return x.j !== i; }).sort(function (a, b) { return a.d - b.d; }).slice(0, 3);
      ds.forEach(function (x) {
        var a = Math.min(i, x.j), b = Math.max(i, x.j);
        if (!R.some(function (r) { return r.a === a && r.b === b; })) R.push({ id: 'rd' + R.length, a: a, b: b });
      });
    });
    if (R.length > 26) R = R.slice(0, 26);
    return { parkings: parkings, roads: R };
  }

  /* ============================================================
     E3 应急处置数据：广播 / AED / 集结点 / 确定性医疗联动
     - 资产只挂既有 spotId；pos.dx/dz 为相对建筑锚点的米制偏移。
     - 覆盖率为“广播听音评估点”口径，不把 31.6m 误作世界单位。
     - 所有模型均为纯函数；医疗响应种子只依赖报警编号与响应方。
     ============================================================ */
  var RESPONSE_BCASTS = {
    ml_south: [
      ['ml_bc_xg', 'ml_xgxy', '信管学院西侧广播', 0, -8, 0, 3.55],
      ['ml_bc_ys', 'ml_ysxy', '艺术学院广播', 0, 0, 0, 3.45],
      ['ml_bc_gl', 'ml_glxy', '数智学院广播', 0, 0, 0, 2.70],
      ['ml_bc_tyg', 'ml_tyg', '体育馆外场广播', 0, 0, 0, 0.15],
      ['ml_bc_fxy', 'ml_fxy', '法学院广播', 0, 0, 0, 5.85],
      ['ml_bc_nm', 'ml_nanmen', '南门广播', 0, 0, 0, 4.65],
      ['ml_bc_yst', 'ml_yst', '一食堂室内广播', 2, -7, 0, 3.20],
      ['ml_bc_est', 'ml_est', '二食堂室内广播', 2, 7, 0, 6.20]
    ],
    ml_north: [
      ['mlb_bc_gs1', 'ml_gsglxy', '工商学院西广播', 0, -13, 0, 3.25],
      ['mlb_bc_gs2', 'ml_gsglxy', '工商学院东广播', 0, 13, 0, 6.20],
      ['mlb_bc_st1', 'ml_bqst', '三食堂西广播', 2, -9, 0, 3.20],
      ['mlb_bc_st2', 'ml_bqst', '三食堂东广播', 2, 9, 0, 6.20],
      ['mlb_bc_bm', 'ml_bmen', '北门广播', 0, 0, 0, 2.30],
      ['mlb_bc_nm', 'ml_bnm', '南门广播', 0, 0, 0, 4.70]
    ],
    jq_south: [
      ['jqs_bc_dsh', 'jq_dshd', '大活广播', 0, 0, 0, 2.40],
      ['jqs_bc_st1', 'jq_nqst', '南食堂西广播', 2, -9, 0, 3.20],
      ['jqs_bc_st2', 'jq_nqst', '南食堂东广播', 2, 9, 0, 6.20],
      ['jqs_bc_j1', 'jq_nqj1', '南一教广播', 0, 0, 0, 3.30],
      ['jqs_bc_bg', 'jq_nqbg', '综合办公楼广播', 0, 0, 0, 0.10],
      ['jqs_bc_nm', 'jq_nm', '蛟桥南门广播', 0, 0, 0, 4.65]
    ],
    jq_north: [
      ['jqn_bc_gwc', 'jq_gwc', '购物广场广播', 0, 0, 0, 2.80],
      ['jqn_bc_kj', 'jq_kjsxy', '科技商学院广播', 0, 0, 0, 2.20],
      ['jqn_bc_st', 'jq_bqst', '北食堂室内广播', 2, 0, 0, 5.90],
      ['jqn_bc_hw', 'jq_hwjy', '海外教育学院广播', 0, 0, 0, 3.40],
      ['jqn_bc_tw', 'jq_tw', '图文楼室内广播', 2, 0, 0, 4.80],
      ['jqn_bc_xyy', 'jq_xyy', '校医院广播', 0, 0, 0, 3.20],
      ['jqn_bc_tyg', 'jq_tyg', '蛟桥体育馆广播', 0, 0, 0, 0.20],
      ['jqn_bc_cs', 'jq_csgg', '财税学院广播', 0, 0, 0, 5.70]
    ],
    fenglin: [
      ['fl_bc_qingyun', 'fl_qingyun', '青云楼广播（模拟）', 0, 0, -10, 3.40],
      ['fl_bc_library', 'fl_library', '图书馆广播（模拟）', 0, 0, -10, 4.20],
      ['fl_bc_activity', 'fl_activity', '大学生活动中心广播（模拟）', 0, 0, 12, 1.60],
      ['fl_bc_dorm', 'fl_dorm_02', '学生宿舍广播（模拟）', 0, 10, 0, 5.10],
      ['fl_bc_canteen', 'fl_canteen', '学生食堂广播（模拟）', 0, -10, 0, 2.80],
      ['fl_bc_gym', 'fl_gym', '体育馆广播（模拟）', 0, 0, 10, 0.40]
    ]
  };
  var RESPONSE_AEDS = {
    ml_south: [
      ['ml_aed_lib', '图书馆一层 AED', 'ml_tsg', 0, 0], ['ml_aed_gym', '体育馆入口 AED', 'ml_tyg', 0, 0],
      ['ml_aed_st1', '一食堂入口 AED', 'ml_yst', 0, 0], ['ml_aed_st2', '二食堂入口 AED', 'ml_est', 0, 0],
      ['ml_aed_jla', '静庐 A 栋 AED', 'ml_jla', 0, 0], ['ml_aed_jld', '静庐 D 栋 AED', 'ml_jld', 0, 0]
    ],
    ml_north: [
      ['mlb_aed_st1', '三食堂东门 AED', 'ml_bqst', 12, 0], ['mlb_aed_st2', '三食堂西门 AED', 'ml_bqst', -12, 0],
      ['mlb_aed_st3', '三食堂南门 AED', 'ml_bqst', 0, 10], ['mlb_aed_st4', '三食堂北门 AED', 'ml_bqst', 0, -10]
    ],
    jq_south: [
      ['jqs_aed_st1', '南食堂东门 AED', 'jq_nqst', 12, 0], ['jqs_aed_st2', '南食堂西门 AED', 'jq_nqst', -12, 0],
      ['jqs_aed_st3', '南食堂南门 AED', 'jq_nqst', 0, 10], ['jqs_aed_st4', '南食堂北门 AED', 'jq_nqst', 0, -10]
    ],
    jq_north: [
      ['jqn_aed_lib', '图文楼一层 AED', 'jq_tw', 0, 0], ['jqn_aed_gym', '蛟桥体育馆 AED', 'jq_tyg', 0, 0],
      ['jqn_aed_pool', '游泳馆入口 AED', 'jq_yy', 0, 0], ['jqn_aed_st', '北食堂入口 AED', 'jq_bqst', 0, 0]
    ],
    fenglin: [
      ['fl_aed_library', '图书馆 AED（模拟）', 'fl_library', 0, 0],
      ['fl_aed_activity', '大学生活动中心 AED（模拟）', 'fl_activity', 0, 0],
      ['fl_aed_gym', '体育馆 AED（模拟）', 'fl_gym', 0, 0],
      ['fl_aed_canteen', '学生食堂 AED（模拟）', 'fl_canteen', 0, 0]
    ]
  };
  var RESPONSE_ASSEMBLIES = {
    ml_south: [['ml_asm_field', '运动场集结点', 'ml_ydc'], ['ml_asm_south', '南门集结点', 'ml_nanmen'], ['ml_asm_m6', '6 号门集结点', 'ml_m6']],
    ml_north: [['mlb_asm_south', '北区南门集结点', 'ml_bnm'], ['mlb_asm_north', '北区北门集结点', 'ml_bmen']],
    jq_south: [['jqs_asm_south', '蛟桥南门集结点', 'jq_nm']],
    jq_north: [['jqn_asm_field', '北区运动场集结点', 'jq_ydc'], ['jqn_asm_south', '北区南门集结点', 'jq_bm']],
    fenglin: [
      ['fl_asm_field', '操场集结点（模拟）', 'fl_sports_field'],
      ['fl_asm_plaza', '四大发明广场集结点（模拟）', 'fl_four_inventions'],
      ['fl_asm_basketball', '篮球场集结点（模拟）', 'fl_basketball']
    ]
  };
  function broadcastRadius(l0, nWalls) { return Math.pow(10, ((l0 == null ? 100 : l0) - 70 - 8 * (nWalls || 0)) / 20); }
  function broadcastLevel(bcast, distance) {
    var r = Math.max(1, Number(distance) || 0), l0 = bcast.l0 == null ? 100 : bcast.l0;
    return l0 - 20 * Math.log10(r) - 8 * (bcast.nWalls || 0);
  }
  function getResponseAssets(campus) {
    var c = CAMPUS_MAP[campus] ? campus : 'ml_south';
    var bcasts = (RESPONSE_BCASTS[c] || []).map(function (x) {
      return { id: x[0], spotId: x[1], name: x[2], l0: 100, nWalls: x[3], pos: { dx: x[4], dz: x[5] }, evaluationAngle: x[6] };
    });
    var evaluationPoints = bcasts.map(function (b) {
      var r = broadcastRadius(b.l0, b.nWalls) * 0.86, a = b.evaluationAngle;
      return { id: 'listen_' + b.id, spotId: b.spotId, broadcastId: b.id, name: b.name + '听音评估点',
        pos: { dx: b.pos.dx + Math.cos(a) * r, dz: b.pos.dz + Math.sin(a) * r } };
    });
    var aedStations = (RESPONSE_AEDS[c] || []).map(function (x) {
      return { id: x[0], name: x[1], spotId: x[2], pos: { dx: x[3], dz: x[4] } };
    });
    var assemblies = (RESPONSE_ASSEMBLIES[c] || []).map(function (x) {
      return { id: x[0], name: x[1], spotId: x[2], pos: { dx: 0, dz: 0 } };
    });
    return { campus: c, bcasts: bcasts, evaluationPoints: evaluationPoints, aedStations: aedStations, assemblies: assemblies, simulated: true };
  }
  function calculateBroadcastCoverage(bcasts, evaluationPoints, enabledIds) {
    var enabled = {}; (enabledIds || []).forEach(function (id) { enabled[id] = true; });
    var active = (bcasts || []).filter(function (b) { return enabled[b.id]; });
    var points = (evaluationPoints || []).map(function (p) {
      var best = { level: -Infinity, bcastId: null };
      active.forEach(function (b) {
        var r = Math.hypot((p.mx || 0) - (b.mx || 0), (p.mz || 0) - (b.mz || 0));
        var level = broadcastLevel(b, r);
        if (level > best.level) best = { level: level, bcastId: b.id, distanceMeters: r };
      });
      return { id: p.id, spotId: p.spotId, broadcastId: p.broadcastId, name: p.name, mx: p.mx, mz: p.mz,
        covered: best.level >= 70, maxLevel: isFinite(best.level) ? best.level : null,
        coveredBy: best.level >= 70 ? best.bcastId : null, distanceMeters: best.distanceMeters == null ? null : best.distanceMeters };
    });
    var covered = points.filter(function (p) { return p.covered; }).length, total = points.length;
    return { covered: covered, total: total, percent: total ? Math.round(covered / total * 100) : 0,
      blindIds: points.filter(function (p) { return !p.covered; }).map(function (p) { return p.id; }), points: points,
      activeIds: active.map(function (b) { return b.id; }), simulated: true };
  }
  function aedSeconds(distanceMeters) { return 2 * Math.max(0, Number(distanceMeters) || 0) / 3 + 30; }
  function rankAEDRoutes(routes) {
    return (routes || []).map(function (r) {
      var out = {}; for (var k in r) out[k] = r[k];
      out.tAEDSeconds = aedSeconds(r.distanceMeters); return out;
    }).sort(function (a, b) { return a.tAEDSeconds - b.tAEDSeconds || String(a.id).localeCompare(String(b.id)); });
  }
  function survivalRate(elapsedMinutes) { return 0.70 * Math.pow(0.91, Math.max(0, Number(elapsedMinutes) || 0)); }
  function responseProbability(lambda, elapsedMinutes) { return 1 - Math.exp(-lambda * Math.max(0, Number(elapsedMinutes) || 0)); }
  var MEDICAL_PARTIES = [
    { id: 'clinic', name: '校医院', lambda: 0.8, expectedMinutes: 1.25, placeholder: '校内演示号码 0001' },
    { id: 'counselor', name: '辅导员', lambda: 0.5, expectedMinutes: 2, placeholder: '校内演示号码 0002' },
    { id: 'emergency', name: '120', lambda: 0.15, expectedMinutes: 6.7, placeholder: '演示占位，不拨打真实号码' }
  ];
  function medicalResponsePlan(recordId) {
    return MEDICAL_PARTIES.map(function (p) {
      var rnd = mulberry32(hashSeed(String(recordId) + ':' + p.id)), u = Math.max(0.000001, Math.min(0.999999, rnd()));
      var responseMinutes = -Math.log(1 - u) / p.lambda;
      return { id: p.id, name: p.name, lambda: p.lambda, expectedMinutes: p.expectedMinutes,
        placeholder: p.placeholder, responseMinutes: responseMinutes, seedSample: u };
    });
  }
  function medicalResponseState(recordId, elapsedMinutes) {
    var t = Math.max(0, Number(elapsedMinutes) || 0), goldenT = Math.min(4, t);
    var parties = medicalResponsePlan(recordId).map(function (p) {
      var responded = t + 0.0000001 >= p.responseMinutes;
      return { id: p.id, name: p.name, lambda: p.lambda, expectedMinutes: p.expectedMinutes, placeholder: p.placeholder,
        responseMinutes: p.responseMinutes, probability: responseProbability(p.lambda, t), responded: responded,
        withinGoldenWindow: responded && p.responseMinutes <= 4,
        remainingSeconds: responded ? 0 : Math.max(0, (p.responseMinutes - t) * 60) };
    });
    var goldenResponses = parties.filter(function (p) { return p.withinGoldenWindow; }).length;
    return { elapsedMinutes: t, goldenElapsedMinutes: goldenT, goldenRemainingSeconds: Math.max(0, 240 - t * 60),
      survival: survivalRate(t), parties: parties, respondedCount: parties.filter(function (p) { return p.responded; }).length,
      goldenResponses: goldenResponses, feedbackPercent: Math.round(goldenResponses / 3 * 100), simulated: true, source: 'AHA 生存率衰减模型' };
  }

  /* ---------- 统一路由 ---------- */
  function route(net, campus, minute) {
    var c = CAMPUS_MAP[campus] ? campus : 'ml_south';
    var t = clamp(minute | 0, 0, 1439);
    if (net === 'edu') return Promise.resolve(getEduCached(c, t));
    return Promise.resolve(simulate[net](c, t));
  }

  var NetworkData = {
    CAMPUSES: CAMPUSES,
    CAMPUS_MAP: CAMPUS_MAP,
    spotsOf: spotsOf,
    netKind: netKind,
    eduPeriodOf: eduPeriodOf,
    getLife: function (campus, minute) { return route('life', campus, minute); },
    getEdu: function (campus, minute) { return route('edu', campus, minute); },
    getTraffic: function (campus, minute) { return route('traffic', campus, minute); },
    getWifi: function (campus, minute) { return route('wifi', campus, minute); },
    getTeachers: function (campus, minute) { return route('teachers', campus, minute); },
    getRisk: function (campus, minute) { return route('risk', campus, minute); },
    getFlow: function (campus, minute) { return route('flow', campus, minute); },
    getResponseAssets: getResponseAssets,
    broadcastRadius: broadcastRadius,
    broadcastLevel: broadcastLevel,
    calculateBroadcastCoverage: calculateBroadcastCoverage,
    aedSeconds: aedSeconds,
    rankAEDRoutes: rankAEDRoutes,
    survivalRate: survivalRate,
    responseProbability: responseProbability,
    medicalResponsePlan: medicalResponsePlan,
    medicalResponseState: medicalResponseState
  };

  window.NetworkData = NetworkData;
  window.ZXSJ = window.ZXSJ || {};
  window.ZXSJ.NetworkData = NetworkData;
})();
