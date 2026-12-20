/* ============================================================
   智行江畔 V16.1 —— 数字孪生总览场景（科技风 · 全息）
   ------------------------------------------------------------
   由 V15.0 整目录复制而来：坐标配准 / 建筑体块几何 / 数据 / 图层 /
   拾取交互全部保留，视觉风格整体重做为「明亮发光的全息科技风」：
     · 高饱和冰蓝/电蓝主色 + 青/品红/琥珀霓虹点缀，绝不压暗发灰
     · 建筑玻璃金属质感 + EdgesGeometry 加色发光描边 + 发光窗阵列
     · 全息网格地面（shader 网格 + 径向脉冲）、上升数据粒子、扫描扩散环
     · 手写 Bloom 辉光管线（HDR 渲染靶 → 亮部提取 → 高斯模糊 → ACES 合成）
     · 彩色主光 / 轮廓光 / 补光 + PMREM 环境反射 + 明亮渐变天空穹顶
     · THREE.Water 实时反射水面（明亮科技色）
     · 常驻全息控制台：主题/辉光/边缘光/扫描/粒子/网格/曝光/线框/旋转/雾/
       画质 + 重置/随机/导出 PNG，全部实时生效
   布局：真实测绘配准（高德卫星 + 3D 楼块 + 720 全景交叉核对）
     · GCJ-02 → 校区局部米制坐标（等距投影，1 世界单位 ≈ 4.55m）
     · 麦庐南地标逐一手工建模：图书馆 H 形综合体、音乐广场环岛、
       西湖（不规则湖岸）、运动场跑道、体育馆蓝玻璃长楼、南门弧形广场
     · 路网为折线图（graph）：道路缎带、单车路径、疏散路线共用同一拓扑
   模块对外接口与 V12 完全一致（available/ready/mount/enter/leave/sync/
   setNetwork/returnOverview/getMode/getNetView/triggerEmergency/
   exitEmergency/setCampus/focus/dispose + __twinForceEmergency）
   依赖：window.Twin3D.kit（twin3d.js）、window.NetworkData（network-data.js）
   ============================================================ */
(function () {
  'use strict';
  if (typeof THREE === 'undefined' || !window.Twin3D || !window.Twin3D.kit) {
    window.TwinOverview = { available: function () { return false; } };
    return;
  }
  var K = window.Twin3D.kit;
  /* r147 颜色管线：hex 颜色按 sRGB 解析，光照在线性空间完成，输出再编码 */
  if (THREE.ColorManagement) THREE.ColorManagement.legacyMode = false;

  /* ================= 基础工具 ================= */
  var host = null, renderer = null, scene = null, camera = null, controls = null, hostResizeObserver = null;
  var rafId = null, mounted = false, active = false, disposed = false;
  var LOWEND = false, REDUCED = false;
  var campus = 'fenglin';
  var campusLoadSeq = 0, modelStatusEl = null;
  var modelInfo = { status: 'idle', error: null, meshCount: 0, triangleCount: 0, buildingIds: [], bytes: 0 };
  var mode = 'overview';            /* overview | flying | single */
  var netView = 'none';             /* none|life|edu|traffic|wifi|teachers|emergency|emergency-view|all */
  var netFilter = null;
  var focusB = null, camTween = null;
  var ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  var pressT0 = 0, pressB = null, pressed = false;
  var lifeData = null, eduData = null;
  var buildings = [];               /* { spotId,name,kind,def,group,x,z,topY,crowd,color,flag,label, windows:{mesh,count}, mats, dim,targetDim,phase } */
  var world = null;                 /* 校区基底根节点（地形/道路/水体/绿化，随校区重建） */
  var layerRoot = null, lifeLayer = null, wifiLayer = null, teacherLayer = null, pinLayer = null;
  var trafficObjs = null, wifiObjs = null, teacherObjs = null, emergencyObjs = null;
  var responseObjs = null;          /* E3 独立处置叠加层：不写 SOS、不改旧应急视图 */
  var flowObjs = null, trafficDotObjs = null;
  var warningLayer = null, warningSeq = 0, warningData = null, warningMinute = null;
  var warningObjs = { rings: [], pins: [], byId: {}, levels: [] };
  var netTransition = null, highlightRing = null, highlightUntil = 0;
  var fpsGuard = { start: 0, frames: 0, lastToast: 0 };
  var layerFlags = { flow: true, wifi: true, traffic: true, flag: true, pin: true };
  var key = {
    sun: new THREE.DirectionalLight(0xeafcff, 1.15),    /* 主光：冷白偏青，投阴影（V17 降亮，建筑不再过曝） */
    rim: new THREE.DirectionalLight(0x3a7bff, 1.2),     /* 轮廓光：电蓝，从背后勾边 */
    hemi: new THREE.HemisphereLight(0x9fe4ff, 0x0b2a5e, 0.55), /* 补光：青天蓝地 */
    pt: new THREE.PointLight(0x22d3ee, 0.75, 160),      /* 中心青色点光 */
    pt2: new THREE.PointLight(0xff3d9a, 0.45, 150)      /* 品红侧点光，制造戏剧色彩 */
  };
  var gmap5 = null;                 /* 保留 5 阶 toon 渐变：低配机降级材质共用 */

  function cssVar(n, fb) { var v = ''; try { v = getComputedStyle(document.documentElement).getPropertyValue(n).trim(); } catch (e) {} return v || fb; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function nowMinute() { var d = new Date(); return d.getHours() * 60 + d.getMinutes(); }
  /* 时间轴预览分钟优先（app.js tick 持续写入），保证 3D 数据与面板时钟一致 */
  function tickMinute() { return window.__twinMinute != null ? window.__twinMinute : nowMinute(); }

  /* ================= 调色板（V16.1 科技风 · 全息） =================
     主色冰蓝/电蓝，点缀青/品红/琥珀霓虹；语义色高饱和，绝不发灰压暗 */
  var PAL = {
    bg: '#0a2a6b',
    grass: '#0e3a72', grassDeep: '#0a2f60', patch: '#12468a',
    road: '#0b2350', roadEdge: '#2f6fd0', roadDash: '#7fe3ff',
    path: '#1c4f93', plaza: '#153f7d', plazaRing: '#37e6ff',
    water: '#0e7fa8', shore: '#2f6fd0',
    trim: '#6f96ba', plinth: '#54799c', roofTop: '#6b8cae',
    ink: '#dff3ff',
    flagGreen: '#22e07a', flagYellow: '#ffc233', flagRed: '#ff4d6d',
    winDark: '#0c2c50', winLit: '#bff3ff',
    accent: '#22d3ee', warn: '#ffc233', danger: '#ff4d6d', aqua: '#37e6ff',
    track: '#ff5470', field: '#22e07a',
    treeTrunk: '#2f6fd0', treeLeaf: ['#22d3ee', '#37e6ff', '#3a7bff', '#22e07a', '#ff3d9a'],
    night: { bg: '#061a3a' }
  };
  /* 建筑类型→霓虹点缀色（高饱和识别系统，发光色带 + 图钉共用） */
  var KIND_ACCENT = {
    teaching: '#38bdf8', academic: '#22d3ee', admin: '#a78bfa', dorm: '#fb923c',
    canteen: '#fbbf24', library: '#ff4d6d', gym: '#37e6ff', auditorium: '#ff3d9a',
    express: '#fbbf24', hospital: '#22e07a', gate: '#38bdf8'
  };
  function accentOf(kind) { return KIND_ACCENT[kind] || '#4a9de8'; }
  var CROWD_COLOR = { green: PAL.flagGreen, yellow: PAL.flagYellow, red: PAL.flagRed };

  /* ================= 坐标投影（等距，米制局部系） ================= */
  var S = 0.22;                       /* 世界单位/米：1u ≈ 4.55m */
  var M_PER_DEG_LNG = 97660, M_PER_DEG_LAT = 110574;
  var SX = M_PER_DEG_LNG * S, SZ = M_PER_DEG_LAT * S;
  /* 原点：麦庐=音乐广场中心；蛟桥南/北各自中心。同校区南北共享原点，切校区只换相机与建筑子集 */
  var ORIGINS = {
    ml: { lng: 115.8162, lat: 28.7280 },
    jq_south: { lng: 115.8547, lat: 28.7395 },
    jq_north: { lng: 115.8550, lat: 28.7462 },
    fenglin: { lng: 115.835701, lat: 28.732972 }
  };
  function originOf(campusKey) {
    if (campusKey === 'fenglin') return ORIGINS.fenglin;
    if (campusKey === 'ml_south' || campusKey === 'ml_north') return ORIGINS.ml;
    if (campusKey === 'jq_south') return ORIGINS.jq_south;
    return ORIGINS.jq_north;
  }
  var proj = { o: ORIGINS.ml };
  function toWorld(lng, lat) {
    /* 枫林严格沿用同源坐标文件的米制换算；其余校区保持原投影参数。 */
    var fd = campus === 'fenglin' && window.FenglinData;
    var mx = fd && fd.metresPerDegree ? fd.metresPerDegree.lng : M_PER_DEG_LNG;
    var mz = fd && fd.metresPerDegree ? fd.metresPerDegree.lat : M_PER_DEG_LAT;
    return { x: (lng - proj.o.lng) * mx * S, z: (proj.o.lat - lat) * mz * S };
  }

  /* ================= 麦庐南 实测足迹表 =================
     w/d: 长宽（世界单位，沿 x / 沿 z）；h: 总高（单位）；fl: 层数
     rot: 绕 y 旋转（弧度）；style: 建造器；body: 主体色
     数据来源：高德卫星影像足迹描摹 + 全景图立面，坐标锚点= data.js 实测 GCJ-02 */
  var MLX = {
    ml_tsg:   { w: 26, d: 9,  h: 10.5, fl: 5, towerH: 16, towerW: 7, style: 'library', body: '#f5f7fa' },
    ml_jsjxy: { w: 11, d: 6,  h: 8.2,  fl: 4, rot: -0.26, style: 'academic', body: '#e8ecef', dx: 4.5, dz: 6.0 },   /* dx/dz: 视觉微调，避让音乐广场 */
    ml_glxy:  { w: 9,  d: 5.6, h: 7.8,  fl: 4, rot: 0.1,  style: 'academic', body: '#d8ddca' },
    ml_tyxy:  { w: 8,  d: 5,   h: 5.6,  fl: 3, style: 'academic', body: '#d3d8c9' },
    ml_tyg:   { w: 8,  d: 16,  h: 9.2,  fl: 4, style: 'gym',      body: '#b8d2e8' },
    ml_ydc:   { w: 13, d: 17.5, h: 2.6, fl: 1, style: 'stadium' },
    ml_j1:    { w: 14, d: 5.4, h: 8.6,  fl: 4, style: 'teaching', body: '#d7e2d2' },
    ml_j2:    { w: 13, d: 5.4, h: 8.6,  fl: 4, rot: 0.06, style: 'teaching', body: '#dbe3d0' },
    ml_dlt:   { w: 11, d: 8,   h: 7.2,  fl: 3, style: 'auditorium', body: '#f2dde0' },
    ml_dshd:  { w: 9,  d: 6,   h: 7.8,  fl: 4, style: 'admin', body: '#e3d3c4' },
    ml_xgxy:  { w: 11, d: 6,   h: 7.8,  fl: 4, rot: 0.35, style: 'academic', body: '#cdd9d2' },
    ml_ysxy:  { w: 12, d: 7,   h: 7.6,  fl: 4, rot: -0.15, style: 'academic', body: '#e0d2c2' },
    ml_ysnl:  { w: 8,  d: 5,   h: 6.4,  fl: 3, rot: 0.2,  style: 'academic', body: '#e0d2c2' },
    ml_fxy:   { w: 9,  d: 6,   h: 7.8,  fl: 4, rot: -0.1, style: 'academic', body: '#cdd9d2' },
    ml_wgyxy: { w: 10, d: 6,   h: 7.8,  fl: 4, rot: 0.3,  style: 'academic', body: '#d3d8c9' },
    ml_yst:   { w: 11, d: 7,   h: 4.6,  fl: 2, style: 'canteen', body: '#ffe9b8' },
    ml_est:   { w: 12, d: 7,   h: 4.6,  fl: 2, style: 'canteen', body: '#ffe9b8' },
    ml_sf:    { w: 5,  d: 3.6, h: 1.9,  fl: 1, style: 'express', body: '#e2d3a7' },
    ml_cn:    { w: 5,  d: 3.6, h: 1.9,  fl: 1, style: 'express', body: '#e2d3a7' },
    ml_yz:    { w: 4.2, d: 3.2, h: 1.8, fl: 1, style: 'express', body: '#dfd0a4' },
    ml_kdyz:  { w: 4.2, d: 3.2, h: 1.8, fl: 1, style: 'express', body: '#dfd0a4' },
    ml_jla:   { w: 13, d: 4.6, h: 9.6,  fl: 6, style: 'dorm', body: '#d5d8bf' },
    ml_jlb:   { w: 13, d: 4.6, h: 9.6,  fl: 6, style: 'dorm', body: '#d9dcc4' },
    ml_jlc:   { w: 13, d: 4.6, h: 9.6,  fl: 6, style: 'dorm', body: '#d5d8bf' },
    ml_jld:   { w: 13, d: 4.6, h: 9.6,  fl: 6, style: 'dorm', body: '#d9dcc4' },
    ml_jle:   { w: 13, d: 4.6, h: 9.6,  fl: 6, style: 'dorm', body: '#d5d8bf' },
    ml_nanmen:{ w: 7,  d: 2.6, h: 4.4,  fl: 1, style: 'gate', main: true },
    ml_m6:    { w: 5.6, d: 2.2, h: 3.6, fl: 1, style: 'gate' },
    ml_xihu:  { style: 'scenic' }
  };
  /* 麦庐北 / 蛟桥各点：无独立描摹时按 kind 走通用工厂 */
  var KIND_DEFAULTS = {
    canteen:    { w: 10, d: 6.5, h: 4.6, fl: 2, style: 'canteen', body: '#e8c9a0' },
    library:    { w: 16, d: 8, h: 10, fl: 5, style: 'library', body: '#f0ead9' },
    express:    { w: 5, d: 3.6, h: 1.9, fl: 1, style: 'express', body: '#e2d3a7' },
    hospital:   { w: 9, d: 6, h: 7, fl: 4, style: 'academic', body: '#e8e6da' },
    stadium:    { w: 14, d: 10, h: 2.6, fl: 1, style: 'stadium' },
    gym:        { w: 12, d: 8, h: 7, fl: 2, style: 'gym', body: '#b6cbda' },
    dorm:       { w: 12, d: 4.6, h: 9.6, fl: 6, style: 'dorm', body: '#d5d8bf' },
    admin:      { w: 9, d: 6, h: 7.8, fl: 4, style: 'admin', body: '#e3d3c4' },
    academic:   { w: 10, d: 6, h: 7.8, fl: 4, style: 'academic', body: '#cdd9d2' },
    teaching:   { w: 12, d: 5.4, h: 8.6, fl: 4, style: 'teaching', body: '#d7e2d2' },
    auditorium: { w: 10, d: 7, h: 7, fl: 3, style: 'auditorium', body: '#dcc9cf' },
    gate:       { w: 5.6, d: 2.2, h: 3.6, fl: 1, style: 'gate' },
    scenic:     { style: 'scenic' }
  };

  function kindOf(sp) {
    var t = sp.type || '', n = sp.name || '', tags = (sp.tags || []).join('');
    if (t === '食堂') return 'canteen';
    if (/图书馆|图文/.test(n)) return 'library';
    if (/快递|驿站|邮政|顺丰/.test(n + tags)) return 'express';
    if (t === '医疗') return 'hospital';
    if (/运动场|操场|球场/.test(n) || t === '操场') return 'stadium';
    if (t === '体育' || /球馆|游泳|体育馆/.test(n)) return 'gym';
    if (/宿舍|公寓|寝|静庐|君来安/.test(n + tags)) return 'dorm';
    if (/校门|门$/.test(n) || t === '校门' || tags.indexOf('校门') >= 0) return 'gate';
    if (/礼堂/.test(n)) return 'auditorium';
    if (/行政|办公|团委|财务|资助|学工|教务|综合楼|大活|活动中心/.test(n)) return 'admin';
    if (t === '教学楼') return 'teaching';
    if (t === '其他' && /景|湖|广场/.test(n + tags)) return 'scenic';
    if (t === '学院' || /学院|中心/.test(n)) return 'academic';
    return 'academic';
  }
  /* V17：建筑主体色统一压向钢青灰（sRGB 字节空间混合，避免色彩管理二次转换），
     保留各楼色相差异，亮度降到不刺眼、阴影层次可见 */
  function toneBody(hex) {
    var n = parseInt(String(hex).slice(1), 16);
    if (isNaN(n)) n = 0xe8ecef;
    var r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255, t = 0.78;
    r = Math.round((r * (1 - t) + 84 * t) * 0.9);
    g = Math.round((g * (1 - t) + 112 * t) * 0.9);
    b = Math.round((b * (1 - t) + 148 * t) * 0.9);
    return '#' + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
  }
  function defOf(sp) {
    var id = sp.id, def = null;
    if (campusSpace(campus) === 'ml' && MLX[id]) def = MLX[id];
    if (!def) def = KIND_DEFAULTS[kindOf(sp)] || KIND_DEFAULTS.academic;
    var out = {};
    for (var k in def) out[k] = def[k];
    if (!out.w) out.w = 8; if (!out.d) out.d = 5; if (!out.h) out.h = 6;
    if (out.fl == null) out.fl = Math.max(1, Math.round(out.h / 2));
    out.body = toneBody(out.body || '#e8ecef');
    return out;
  }
  function campusSpace(c) { return (c === 'ml_south' || c === 'ml_north') ? 'ml' : c; }

  /* ================= 麦庐南 路网（世界坐标折线） =================
     与卫星影像逐段核对：主轴 / 环岛 / 北街 / 东西环路 / 支路 */
  var ROAD_W = 2.3, ROAD_W2 = 1.7, PATH_W = 0.85;
  var ROADS_ML = [
    { w: ROAD_W, pts: [[11, 92], [10.6, 82], [9.2, 70], [7.4, 56], [5.8, 42], [4.8, 28], [4.2, 14], [3.8, 3.4]] },   /* 南门主轴 */
    { w: ROAD_W, ring: { cx: 3.2, cz: -6.2, r: 8.8 } },                                                              /* 音乐广场环岛 */
    { w: ROAD_W, pts: [[3.4, -15.2], [5.2, -17.4], [7.5, -19]] },                                                    /* 环岛北出（图书馆前） */
    { w: ROAD_W2, pts: [[-6, -6], [-16, -7.5], [-27, -8.5], [-36, -11.5], [-42, -16]] },                             /* 西横路 */
    { w: ROAD_W2, pts: [[-36, -11.5], [-33, -2], [-29, 8], [-24, 14.5], [-19.5, 16.5]] },                            /* 大活支路 */
    { w: ROAD_W2, pts: [[-29, 8], [-31, 18], [-33, 28], [-35, 38]] },                                                /* 艺术学院支路 */
    { w: ROAD_W2, pts: [[-35, 38], [-42, 46], [-49, 53], [-51.5, 57.5]] },                                           /* 信息学院/西湖支路 */
    { w: ROAD_W2, pts: [[-42, -16], [-45, -26], [-46, -34], [-44, -40]] },                                           /* 西南环 */
    { w: ROAD_W, pts: [[-44, -40], [-30, -41.5], [-14, -42.5], [2, -43], [16, -43.5], [26, -44], [32, -46], [34.5, -52]] }, /* 北街 */
    { w: ROAD_W2, pts: [[-44, -40], [-44, -48], [-40.5, -54.5]] },                                                   /* 一食堂/静庐B */
    { w: ROAD_W2, pts: [[-40.5, -54.5], [-32, -60.5], [-22, -63.5], [-12, -64.5], [-4, -63], [1, -59], [3, -54], [3.5, -50]] }, /* 静庐街 */
    { w: ROAD_W2, pts: [[16, -43.5], [19, -49], [22.5, -54], [23.8, -56.5]] },                                       /* 6号门支路 */
    { w: ROAD_W, pts: [[12.6, -6.2], [24, -7.5], [33, -9.5], [43, -14.5], [50, -20.5], [53.5, -26]] },               /* 东环路 */
    { w: ROAD_W2, pts: [[33, -9.5], [35.5, -3], [36.5, 3], [36.7, 6.4]] },                                           /* 体育馆支路 */
    { w: ROAD_W2, pts: [[43, -14.5], [47, -2], [50, 12], [53, 24], [55, 32], [56.5, 39]] },                          /* 法学院支路 */
    { w: ROAD_W2, pts: [[56.5, 39], [50, 47], [44.5, 51.5], [42.5, 52.5]] },                                         /* 二教支路 */
    { w: ROAD_W2, pts: [[56.5, 39], [58.5, 48], [59.8, 57], [60.2, 64.5]] },                                         /* 外国语支路 */
    { w: ROAD_W2, pts: [[53.5, -26], [57, -27.2], [59, -27.8]] },                                                    /* 运动场西门 */
    { w: PATH_W, path: true, pts: [[11, 86], [10.8, 78], [10.2, 70], [9, 62], [7.6, 54], [6.4, 46], [5.4, 38], [4.8, 30], [4.5, 22], [4.3, 12]] }, /* 中央礼仪轴步道 */
    { w: PATH_W, path: true, pts: [[-24, 14.5], [-19, 24], [-16.8, 27]] },                                           /* 大礼堂步道 */
    { w: PATH_W, path: true, pts: [[7.5, -19], [7.5, -15.6]] },                                                      /* 图书馆前步道 */
    { w: PATH_W, path: true, pts: [[-5, -4.5], [-14, -22], [-20, -33]] },                                            /* 顺丰步道 */
    { w: PATH_W, path: true, pts: [[12.6, -6.2], [15.5, -14], [16, -21.5]] }                                         /* 邮政步道 */
  ];
  /* 南门弧形广场（半圆车道 + 门前广场） */
  var SOUTH_GATE = { x: 10.6, z: 82, r: 8.5 };
  /* 西湖（不规则湖岸，卫星描摹，顺时针） */
  var LAKE_XIHU = [[-46.5, 57], [-43.5, 62.5], [-38.5, 65.5], [-33, 64.5], [-30.5, 60.5], [-32, 56.5], [-36.5, 54.5], [-42, 54.2]];
  /* 东南水塘（二教/法学院之间洼地） */
  var POND_SE = { x: 49, z: 62, rx: 4.6, rz: 2.8, rot: 0.5 };
  /* 麦庐北（含在 ml 空间）：北区小型路网 */
  var ROADS_MLN = [
    { w: ROAD_W2, pts: [[3.5, -50], [8, -62], [11, -76], [11.2, -77.6]] },          /* 北区南门连接 */
    { w: ROAD_W, pts: [[11, -76], [16, -104], [22, -128], [23.5, -140], [23.5, -147.8]] }, /* 北区主轴 */
    { w: ROAD_W2, pts: [[16, -104], [28, -110], [40, -124], [47, -133], [48.5, -135.5]] }, /* 三食堂支路 */
    { w: ROAD_W2, pts: [[22, -128], [29.5, -136], [29.8, -141]] }                   /* 工商学院支路 */
  ];

  /* ================= 路网图论（交通与应急分别选图） ================= */
  var roadGraph = null, responseRoadGraph = null; /* { nodes:[{x,z,edges:[..]}] } */
  function nodeKey(x, z) { return Math.round(x * 4) + '_' + Math.round(z * 4); }
  function buildRoadGraph(polys) {
    var nodes = {}, list = [];
    function getNode(x, z) {
      var k = nodeKey(x, z);
      if (!nodes[k]) { nodes[k] = { x: x, z: z, edges: [], idx: list.length }; list.push(nodes[k]); }
      return nodes[k];
    }
    polys.forEach(function (poly) {
      var pts = poly.ring ? ringPts(poly.ring.cx, poly.ring.cz, poly.ring.r, 16) : poly.pts;
      if (!pts) return;
      for (var i = 0; i < pts.length - 1; i++) {
        var a = getNode(pts[i][0], pts[i][1]), b = getNode(pts[i + 1][0], pts[i + 1][1]);
        var d = Math.hypot(a.x - b.x, a.z - b.z);
        if (d < 0.05) continue;
        if (a.edges.indexOf(b.idx) < 0) a.edges.push(b.idx);
        if (b.edges.indexOf(a.idx) < 0) b.edges.push(a.idx);
      }
    });
    return { nodes: list };
  }
  function nearestNode(x, z, graph) {
    var g = graph || roadGraph;
    if (!g) return null;
    var best = null, bd = 1e9;
    for (var i = 0; i < g.nodes.length; i++) {
      var n = g.nodes[i], d = (n.x - x) * (n.x - x) + (n.z - z) * (n.z - z);
      if (d < bd) { bd = d; best = n; }
    }
    return best;
  }
  /* Dijkstra 最短路 → 折线（附加起终点直连段）；缺省图参数保持旧调用行为。 */
  function routePath(x1, z1, x2, z2, graph) {
    var g = graph || roadGraph;
    if (!g) return [[x1, z1], [x2, z2]];
    var s = nearestNode(x1, z1, g), t = nearestNode(x2, z2, g);
    if (!s || !t) return [[x1, z1], [x2, z2]];
    var dist = {}, prev = {}, visited = {}, pq = [[0, s.idx]];
    dist[s.idx] = 0;
    while (pq.length) {
      pq.sort(function (a, b) { return a[0] - b[0]; });
      var top = pq.shift(), ni = top[1];
      if (visited[ni]) continue;
      visited[ni] = true;
      if (ni === t.idx) break;
      var n = g.nodes[ni];
      for (var e = 0; e < n.edges.length; e++) {
        var m = g.nodes[n.edges[e]];
        var nd = dist[ni] + Math.hypot(n.x - m.x, n.z - m.z);
        if (dist[m.idx] == null || nd < dist[m.idx]) { dist[m.idx] = nd; prev[m.idx] = ni; pq.push([nd, m.idx]); }
      }
    }
    if (dist[t.idx] == null) return [[x1, z1], [x2, z2]];
    var chain = [], cur = t.idx;
    while (cur != null) { chain.unshift(g.nodes[cur]); cur = prev[cur]; }
    var pts = [[x1, z1]];
    for (var i = 0; i < chain.length; i++) pts.push([chain[i].x, chain[i].z]);
    pts.push([x2, z2]);
    /* 去重抖动：删除过近点 */
    var out = [pts[0]];
    for (var j = 1; j < pts.length; j++) {
      var last = out[out.length - 1];
      if (Math.hypot(pts[j][0] - last[0], pts[j][1] - last[1]) > 0.4) out.push(pts[j]);
    }
    return out;
  }
  function polyLength(pts) {
    var L = 0;
    for (var i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    return L;
  }

  /* ================= 材质与贴图工具 ================= */
  /* 科技材质工厂：玻璃金属质感 + 微发光；按 PAL 角色打标签，供主题换色 */
  function mat(color, extra) {
    var role = 'std';
    if (color === PAL.roofTop) role = 'roof';
    else if (color === PAL.plinth) role = 'plinth';
    else if (color === PAL.trim) role = 'trim';
    else if (color === PAL.winDark) role = 'window';
    var p = {
      color: color, roughness: 0.42, metalness: 0.3, flatShading: true,
      envMapIntensity: 0.65, emissive: new THREE.Color(theme.glow), emissiveIntensity: 0.03
    };
    if (extra) for (var k in extra) p[k] = extra[k];
    var m = new THREE.MeshStandardMaterial(p);
    m.userData.role = role;
    return m;
  }
  function makeGradient5() {
    var steps = 5, c = document.createElement('canvas'); c.width = 1; c.height = steps;
    var ctx = c.getContext('2d'), g = ctx.createLinearGradient(0, 0, 0, steps);
    g.addColorStop(0.0, '#ffffff'); g.addColorStop(0.30, '#fdfaf1'); g.addColorStop(0.55, '#f7f2e2');
    g.addColorStop(0.80, '#efe9d6'); g.addColorStop(1.0, '#e6dfc9');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 1, steps);
    var t = new THREE.CanvasTexture(c); t.minFilter = THREE.NearestFilter; t.magFilter = THREE.NearestFilter;
    return t;
  }

  /* ============================================================
     科技风 · 全息氛围层 + 辉光管线 + 常驻控制台
     ============================================================ */
  /* 实时特效参数（控制台直接驱动） */
  var fx = { bloom: 0.7, edge: 0.5, scan: 1.0, particles: 240, grid: 5.0, gridOn: true, wire: false, rotate: false, fog: true, exposure: 1.02, quality: 'high' };
  var FX_DEFAULT = JSON.parse(JSON.stringify(fx));

  /* 四套主题：V18 默认霓虹夜，另含冰蓝/翡翠/琥珀；仅控制台主动切换 */
  var THEMES = {
    ice: {
      label: '冰蓝全息', bg: '#0a2a6b',
      sky: [[0, '#0a2a6b'], [0.45, '#123f8f'], [0.75, '#1f6fd0'], [1, '#39c0f0']],
      skyNight: [[0, '#061a3a'], [0.5, '#0d3a7a'], [1, '#2f7fe0']],
      fog: '#1b57b0', fogNight: '#0d3a7a',
      grid: '#37e6ff', grid2: '#9bf6ff', edge: '#5ce9ff', glow: '#1b9fe0',
      window: '#bff3ff', particle: '#aef2ff', water: '#0e7fa8', bloomTint: '#bfefff', skyGlow: '#cdf3ff',
      key: '#eafcff', rim: '#3a7bff', hemiSky: '#9fe4ff', hemiGround: '#0b2a5e', pt: '#22d3ee', pt2: '#ff3d9a', exposure: 1.02
    },
    neon: {
      label: '霓虹夜', bg: '#0a0620',
      sky: [[0, '#120a33'], [0.45, '#2a1160'], [0.75, '#5b2a9e'], [1, '#ff5fae']],
      skyNight: [[0, '#060312'], [0.5, '#1a0b3a'], [1, '#4a1f7a']],
      fog: '#2a1160', fogNight: '#160a30',
      grid: '#ff3d9a', grid2: '#22d3ee', edge: '#ff5fb0', glow: '#a020f0',
      window: '#ffd1f0', particle: '#ff9be0', water: '#3a1f7a', bloomTint: '#ffc0ee', skyGlow: '#ff8ad0',
      key: '#ffe0f5', rim: '#22d3ee', hemiSky: '#ff8ad0', hemiGround: '#120a33', pt: '#ff3d9a', pt2: '#22d3ee', exposure: 1.0
    },
    emerald: {
      label: '翡翠数据', bg: '#04231f',
      sky: [[0, '#06302a'], [0.4, '#0d6b52'], [0.72, '#34d399'], [1, '#c8ffe9']],
      skyNight: [[0, '#02160f'], [0.5, '#063a2c'], [1, '#0d8a5f']],
      fog: '#0d6b52', fogNight: '#063a2c',
      grid: '#34ffb0', grid2: '#a7ffd9', edge: '#4dffc3', glow: '#0fae7a',
      window: '#c8ffe9', particle: '#9dffd4', water: '#0a7a5a', bloomTint: '#c0ffe6', skyGlow: '#c8ffe9',
      key: '#eafff6', rim: '#22d3ee', hemiSky: '#9dffd4', hemiGround: '#04231f', pt: '#34d399', pt2: '#fbbf24', exposure: 1.02
    },
    amber: {
      label: '琥珀指挥', bg: '#231405',
      sky: [[0, '#2a1a08'], [0.4, '#7a4a12'], [0.72, '#fbbf24'], [1, '#ffe9b8']],
      skyNight: [[0, '#160d03'], [0.5, '#4a2c0a'], [1, '#b06a12']],
      fog: '#7a4a12', fogNight: '#3a2408',
      grid: '#ffc24d', grid2: '#ffe9b8', edge: '#ffd166', glow: '#f08a20',
      window: '#ffe9b8', particle: '#ffd9a0', water: '#8a5a12', bloomTint: '#ffe0b0', skyGlow: '#ffe9b8',
      key: '#fff2dd', rim: '#ff5470', hemiSky: '#ffd9a0', hemiGround: '#231405', pt: '#fbbf24', pt2: '#ff3d9a', exposure: 1.02
    }
  };
  var themeName = 'neon', theme = THEMES.neon, nightMix = false, exposureScale = 1;

  /* ---- 天空穹顶 / 环境反射 / 水面 ---- */
  var skyDome = null, sunDisc = null, envRT = null;
  var skyTexDay = null, skyTexNight = null;
  var sunVec = new THREE.Vector3(0.5, 0.75, 0.42);
  var _lblV = new THREE.Vector3();
  var waterObjs = [], waterNormalTex = null;

  function skyCanvas(stops) {
    var c = document.createElement('canvas'); c.width = 64; c.height = 512;
    var ctx = c.getContext('2d'), g = ctx.createLinearGradient(0, 0, 0, 512);
    for (var i = 0; i < stops.length; i++) g.addColorStop(stops[i][0], stops[i][1]);
    ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 512);
    var t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; return t;
  }
  function sunGlowTex() {
    var c = document.createElement('canvas'); c.width = 128; c.height = 128;
    var ctx = c.getContext('2d');
    var g = ctx.createRadialGradient(64, 64, 2, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(.2, 'rgba(220,245,255,.8)');
    g.addColorStop(.55, 'rgba(150,220,255,.22)');
    g.addColorStop(1, 'rgba(150,220,255,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  }
  function buildSky() {
    skyTexDay = skyCanvas(theme.sky); skyTexNight = skyCanvas(theme.skyNight);
    skyDome = new THREE.Mesh(
      new THREE.SphereGeometry(820, 32, 20),
      new THREE.MeshBasicMaterial({ map: skyTexDay, side: THREE.BackSide, fog: false, toneMapped: false, depthWrite: false }));
    skyDome.renderOrder = -10; skyDome.frustumCulled = false;
    scene.add(skyDome);
    sunDisc = new THREE.Sprite(new THREE.SpriteMaterial({
      map: sunGlowTex(), color: new THREE.Color(theme.skyGlow), transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, toneMapped: false, opacity: .8 }));
    sunDisc.scale.set(240, 240, 1); sunDisc.renderOrder = -9;
    scene.add(sunDisc);
    updateEnv();
  }
  function syncSunDisc() {
    sunVec.copy(key.sun.position).normalize();
    if (sunDisc) sunDisc.position.copy(sunVec).multiplyScalar(640);
    for (var i = 0; i < waterObjs.length; i++) {
      if (waterObjs[i].material.uniforms && waterObjs[i].material.uniforms['sunDirection'])
        waterObjs[i].material.uniforms['sunDirection'].value.copy(sunVec);
    }
  }
  function updateEnv() {
    if (!renderer || !skyDome) return;
    var pmrem = new THREE.PMREMGenerator(renderer);
    var tmp = new THREE.Scene();
    tmp.add(new THREE.Mesh(new THREE.SphereGeometry(50, 16, 12),
      new THREE.MeshBasicMaterial({ map: skyDome.material.map, side: THREE.BackSide })));
    var rt = pmrem.fromScene(tmp, 0, .1, 200);
    if (envRT) envRT.dispose();
    envRT = rt; scene.environment = rt.texture; pmrem.dispose();
  }
  /* 昼夜只做轻微调制（窗户亮灯由 sync 驱动），整体始终保持明亮发光 */
  function applyNightSky(night) {
    if (!skyDome || nightMix === night) return;
    nightMix = night; exposureScale = night ? 0.94 : 1;
    skyDome.material.map = night ? skyTexNight : skyTexDay;
    skyDome.material.needsUpdate = true;
    if (scene.fog) scene.fog.color.set(night ? theme.fogNight : theme.fog);
    if (sunDisc) sunDisc.material.opacity = night ? 0.4 : 0.8;
    if (LOWEND && renderer) renderer.toneMappingExposure = fx.exposure * exposureScale;
    updateEnv();
  }
  function makeWater(geo) {
    if (LOWEND || typeof THREE.Water !== 'function') {
      return new THREE.Mesh(geo, mat(PAL.water, { roughness: 0.15, metalness: 0.5, transparent: true, opacity: 0.92, emissive: new THREE.Color(theme.water), emissiveIntensity: 0.25 }));
    }
    if (!waterNormalTex) {
      if (location.protocol === 'file:') {
        /* file:// 不发起受 CORS 限制的图片请求；在线模式仍使用原始法线贴图。 */
        var nc = document.createElement('canvas'); nc.width = nc.height = 128;
        var nctx = nc.getContext('2d'), img = nctx.createImageData(128, 128);
        for (var ny = 0; ny < 128; ny++) for (var nx = 0; nx < 128; nx++) {
          var ni = (ny * 128 + nx) * 4;
          img.data[ni] = 128 + 32 * (Math.sin(nx * 0.23 + ny * 0.07) + Math.sin(nx * 0.07 - ny * 0.19));
          img.data[ni + 1] = 128 + 32 * (Math.cos(ny * 0.21 - nx * 0.05) + Math.cos(nx * 0.11 + ny * 0.13));
          img.data[ni + 2] = 230; img.data[ni + 3] = 255;
        }
        nctx.putImageData(img, 0, 0); waterNormalTex = new THREE.CanvasTexture(nc);
      } else waterNormalTex = new THREE.TextureLoader().load('js/vendor/textures/waternormals.jpg');
      waterNormalTex.wrapS = waterNormalTex.wrapT = THREE.RepeatWrapping;
    }
    var w = new THREE.Water(geo, {
      textureWidth: 512, textureHeight: 512, waterNormals: waterNormalTex,
      sunDirection: sunVec.clone(), sunColor: 0xffffff, waterColor: new THREE.Color(theme.water),
      distortionScale: 2.0, alpha: 0.92, fog: false
    });
    waterObjs.push(w); return w;
  }

  /* ---- 手写 Bloom 辉光管线（HDR 靶 → 亮部 → 高斯 → ACES 合成） ---- */
  var bloom = { ok: false, iter: 2, threshold: 1.0, rtScene: null, rtA: null, rtB: null, brightMat: null, blurMat: null, compositeMat: null };
  var quadScene = null, quadCam = null, quadMesh = null;
  var VERT_QUAD = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.0,1.0); }';
  function initBloom() {
    if (LOWEND) { bloom.ok = false; return; }
    try {
      var dbs = renderer.getDrawingBufferSize(new THREE.Vector2());
      var w = Math.max(2, Math.floor(dbs.x)), h = Math.max(2, Math.floor(dbs.y));
      var gl2 = renderer.capabilities.isWebGL2;
      var canFloat = gl2 && (renderer.extensions.get('EXT_color_buffer_float') || renderer.extensions.get('EXT_color_buffer_half_float'));
      var hdr = canFloat ? THREE.HalfFloatType : THREE.UnsignedByteType;
      var opt = { type: hdr, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: true, stencilBuffer: false, generateMipmaps: false };
      bloom.rtScene = new THREE.WebGLRenderTarget(w, h, opt);
      bloom.rtScene.texture.encoding = THREE.LinearEncoding;
      if (gl2) bloom.rtScene.samples = 4;
      var hw = Math.max(2, w >> 1), hh = Math.max(2, h >> 1);
      var opt2 = { type: hdr, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, stencilBuffer: false, generateMipmaps: false };
      bloom.rtA = new THREE.WebGLRenderTarget(hw, hh, opt2);
      bloom.rtB = new THREE.WebGLRenderTarget(hw, hh, opt2);
      bloom.brightMat = new THREE.ShaderMaterial({
        depthTest: false, depthWrite: false, toneMapped: false,
        uniforms: { tDiffuse: { value: null }, uThreshold: { value: bloom.threshold }, uSoft: { value: 0.35 } },
        vertexShader: VERT_QUAD,
        fragmentShader: [
          'uniform sampler2D tDiffuse; uniform float uThreshold; uniform float uSoft; varying vec2 vUv;',
          'void main(){ vec3 c=texture2D(tDiffuse,vUv).rgb; float l=dot(c,vec3(0.2126,0.7152,0.0722));',
          '  float f=smoothstep(uThreshold,uThreshold+uSoft,l); gl_FragColor=vec4(c*f,1.0); }'
        ].join('\n')
      });
      bloom.blurMat = new THREE.ShaderMaterial({
        depthTest: false, depthWrite: false, toneMapped: false,
        uniforms: { tDiffuse: { value: null }, uDir: { value: new THREE.Vector2(1, 0) }, uTexel: { value: new THREE.Vector2(1 / hw, 1 / hh) } },
        vertexShader: VERT_QUAD,
        fragmentShader: [
          'uniform sampler2D tDiffuse; uniform vec2 uDir; uniform vec2 uTexel; varying vec2 vUv;',
          'void main(){ vec3 s=texture2D(tDiffuse,vUv).rgb*0.227027;',
          '  float w1=0.1945946,w2=0.1216216,w3=0.054054,w4=0.016216;',
          '  vec2 o1=uDir*uTexel*1.5,o2=uDir*uTexel*3.0,o3=uDir*uTexel*4.5,o4=uDir*uTexel*6.0;',
          '  s+=(texture2D(tDiffuse,vUv+o1).rgb+texture2D(tDiffuse,vUv-o1).rgb)*w1;',
          '  s+=(texture2D(tDiffuse,vUv+o2).rgb+texture2D(tDiffuse,vUv-o2).rgb)*w2;',
          '  s+=(texture2D(tDiffuse,vUv+o3).rgb+texture2D(tDiffuse,vUv-o3).rgb)*w3;',
          '  s+=(texture2D(tDiffuse,vUv+o4).rgb+texture2D(tDiffuse,vUv-o4).rgb)*w4;',
          '  gl_FragColor=vec4(s,1.0); }'
        ].join('\n')
      });
      bloom.compositeMat = new THREE.ShaderMaterial({
        depthTest: false, depthWrite: false, toneMapped: false,
        uniforms: {
          tScene: { value: null }, tBloom: { value: null }, uStrength: { value: fx.bloom },
          uExposure: { value: fx.exposure }, uTint: { value: new THREE.Color(theme.bloomTint) },
          uVignette: { value: 0.42 }, uTime: { value: 0 }
        },
        vertexShader: VERT_QUAD,
        fragmentShader: [
          'uniform sampler2D tScene; uniform sampler2D tBloom; uniform float uStrength; uniform float uExposure;',
          'uniform vec3 uTint; uniform float uVignette; uniform float uTime; varying vec2 vUv;',
          'vec3 aces(vec3 x){ return clamp((x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14),0.0,1.0); }',
          'void main(){ vec3 sc=texture2D(tScene,vUv).rgb; vec3 bl=texture2D(tBloom,vUv).rgb;',
          '  vec3 c=(sc+bl*uStrength*uTint)*uExposure; c=aces(c);',
          '  vec2 d=vUv-0.5; c*=1.0-dot(d,d)*uVignette;',
          '  float g=fract(sin(dot(vUv*vec2(1234.5,987.6)+uTime,vec2(12.9898,78.233)))*43758.5453);',
          '  c=pow(max(c,0.0),vec3(1.0/2.2)); c+=(g-0.5)*0.003; gl_FragColor=vec4(c,1.0); }'
        ].join('\n')
      });
      quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
      quadScene = new THREE.Scene();
      quadMesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), bloom.compositeMat);
      quadMesh.frustumCulled = false; quadScene.add(quadMesh);
      bloom.ok = true;
    } catch (e) {
      bloom.ok = false;
      if (renderer) { renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = fx.exposure; }
    }
  }
  function resizeBloom() {
    if (!bloom.ok || !host) return;
    var dbs = renderer.getDrawingBufferSize(new THREE.Vector2());
    var w = Math.max(2, Math.floor(dbs.x)), h = Math.max(2, Math.floor(dbs.y));
    bloom.rtScene.setSize(w, h);
    var hw = Math.max(2, w >> 1), hh = Math.max(2, h >> 1);
    bloom.rtA.setSize(hw, hh); bloom.rtB.setSize(hw, hh);
    bloom.blurMat.uniforms.uTexel.value.set(1 / hw, 1 / hh);
  }
  function renderFrame() {
    if (!bloom.ok) { renderer.render(scene, camera); return; }
    renderer.setRenderTarget(bloom.rtScene); renderer.render(scene, camera);
    var s = fx.bloom;
    if (s > 0.001) {
      bloom.brightMat.uniforms.tDiffuse.value = bloom.rtScene.texture;
      bloom.brightMat.uniforms.uThreshold.value = bloom.threshold;
      quadMesh.material = bloom.brightMat; renderer.setRenderTarget(bloom.rtA); renderer.render(quadScene, quadCam);
      for (var i = 0; i < bloom.iter; i++) {
        bloom.blurMat.uniforms.tDiffuse.value = bloom.rtA.texture;
        bloom.blurMat.uniforms.uDir.value.set(1, 0);
        quadMesh.material = bloom.blurMat; renderer.setRenderTarget(bloom.rtB); renderer.render(quadScene, quadCam);
        bloom.blurMat.uniforms.tDiffuse.value = bloom.rtB.texture;
        bloom.blurMat.uniforms.uDir.value.set(0, 1);
        renderer.setRenderTarget(bloom.rtA); renderer.render(quadScene, quadCam);
      }
    }
    var cu = bloom.compositeMat.uniforms;
    cu.tScene.value = bloom.rtScene.texture; cu.tBloom.value = bloom.rtA.texture;
    cu.uStrength.value = s; cu.uExposure.value = fx.exposure * exposureScale;
    cu.uTint.value.set(theme.bloomTint); cu.uTime.value = performance.now() * 0.001;
    quadMesh.material = bloom.compositeMat; renderer.setRenderTarget(null); renderer.render(quadScene, quadCam);
  }
  function disposeBloom() {
    ['rtScene', 'rtA', 'rtB'].forEach(function (k) { if (bloom[k]) { bloom[k].dispose(); bloom[k] = null; } });
    ['brightMat', 'blurMat', 'compositeMat'].forEach(function (k) { if (bloom[k]) { bloom[k].dispose(); bloom[k] = null; } });
    if (quadMesh) { quadMesh.geometry.dispose(); quadMesh = null; }
    quadScene = null; quadCam = null; bloom.ok = false;
  }

  /* ---- 全息网格地面 / 数据粒子 / 扫描扩散环 ---- */
  var gridMat = null, gridRimMat = null, groundMaterial = null, particles = null, particleData = null, scanRings = [], scanData = null;
  var fxBBox = null, fxRadius = 100;
  function makeGridMaterial() {
    return new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
      extensions: { derivatives: true },
      uniforms: {
        uColor: { value: new THREE.Color(theme.grid) }, uColor2: { value: new THREE.Color(theme.grid2) },
        uDensity: { value: fx.grid }, uTime: { value: 0 }, uOpacity: { value: fx.gridOn ? 1 : 0 },
        uCenter: { value: new THREE.Vector2() }, uRadius: { value: 100 }, uFade: { value: 0.35 }
      },
      vertexShader: 'varying vec2 vW; void main(){ vec4 wp=modelMatrix*vec4(position,1.0); vW=wp.xz; gl_Position=projectionMatrix*viewMatrix*wp; }',
      fragmentShader: [
        'uniform vec3 uColor; uniform vec3 uColor2; uniform float uDensity; uniform float uTime; uniform float uOpacity; uniform float uRadius; uniform float uFade; uniform vec2 uCenter; varying vec2 vW;',
        'float grid(vec2 p,float sp){ vec2 q=p/sp; vec2 f=abs(fract(q-0.5)-0.5); float d=min(f.x,f.y); float fw=max(fwidth(q.x),fwidth(q.y)); float aa=max(0.012,fw*1.15); float lod=1.0-smoothstep(0.18,0.75,fw); return (1.0-smoothstep(0.0,aa,d))*lod; }',
        'void main(){ vec2 p=vW; float minor=grid(p,uDensity); float major=grid(p,uDensity*5.0);',
        '  float dist=length(p-uCenter); float ring=sin(dist*0.3-uTime*1.6); ring=smoothstep(0.90,1.0,ring)*0.55;',
        '  float fade=1.0-smoothstep(uRadius*(1.0-uFade),uRadius,dist);',
        '  vec3 col=uColor*(minor*0.18+major*0.75)+uColor2*ring;',
        '  float a=(minor*0.16+major*0.70+ring)*fade*uOpacity; if(a<0.004) discard;',
        '  gl_FragColor=vec4(col,a); }'
      ].join('\n')
    });
  }
  function particleTex() {
    var c = document.createElement('canvas'); c.width = 64; c.height = 64;
    var ctx = c.getContext('2d'), g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(.35, 'rgba(255,255,255,.7)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  }
  var _particleTex = null;
  function buildParticles(bbox) {
    if (particles) { world.remove(particles); particles.geometry.dispose(); particles.material.dispose(); particles = null; }
    var q = fx.quality, scale = q === 'low' ? 0.4 : q === 'med' ? 0.7 : 1;
    var n = Math.max(0, Math.round(fx.particles * scale));
    particleData = null;
    if (!n || !bbox) return;
    if (!_particleTex) _particleTex = particleTex();
    var minX = bbox.minX - 6, maxX = bbox.maxX + 6, minZ = bbox.minZ - 6, maxZ = bbox.maxZ + 6;
    var maxY = 34, pos = new Float32Array(n * 3), vel = new Float32Array(n), ph = new Float32Array(n);
    var rnd = K.mulberry32(20260111);
    for (var i = 0; i < n; i++) {
      pos[i * 3] = minX + rnd() * (maxX - minX); pos[i * 3 + 1] = rnd() * maxY; pos[i * 3 + 2] = minZ + rnd() * (maxZ - minZ);
      vel[i] = 0.6 + rnd() * 1.8; ph[i] = rnd() * 6.28;
    }
    var geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    var mtl = new THREE.PointsMaterial({ size: 0.85, map: _particleTex, color: new THREE.Color(theme.particle), transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true, toneMapped: false });
    particles = new THREE.Points(geo, mtl); particles.frustumCulled = false; particles.renderOrder = 3;
    world.add(particles);
    particleData = { vel: vel, ph: ph, n: n, maxY: maxY, minX: minX, maxX: maxX, minZ: minZ, maxZ: maxZ };
  }
  function setParticleCount(n) { fx.particles = n; buildParticles(fxBBox); }
  function updateParticles(dt, now) {
    if (!particles || !particleData || REDUCED) return;
    var arr = particles.geometry.attributes.position.array, d = particleData, t = now * 0.001;
    for (var i = 0; i < d.n; i++) {
      var iy = i * 3 + 1;
      arr[iy] += d.vel[i] * dt;
      arr[i * 3] += Math.sin(t * 0.6 + d.ph[i]) * dt * 0.4;
      if (arr[iy] > d.maxY) { arr[iy] = 0; arr[i * 3] = d.minX + Math.random() * (d.maxX - d.minX); arr[i * 3 + 2] = d.minZ + Math.random() * (d.maxZ - d.minZ); }
    }
    particles.geometry.attributes.position.needsUpdate = true;
  }
  function buildScan(bbox) {
    scanRings.forEach(function (r) { world.remove(r); r.geometry.dispose(); r.material.dispose(); });
    scanRings = []; scanData = null;
    if (!bbox) return;
    var cx = (bbox.minX + bbox.maxX) / 2, cz = (bbox.minZ + bbox.maxZ) / 2;
    var maxR = Math.hypot(bbox.maxX - bbox.minX, bbox.maxZ - bbox.minZ) / 2 + 8;
    for (var k = 0; k < 2; k++) {
      var m = new THREE.Mesh(new THREE.RingGeometry(0.982, 1.0, 96),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(theme.edge), transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
      m.rotation.x = -Math.PI / 2; m.position.set(cx, 0.06 + k * 0.02, cz); m.renderOrder = 2;
      world.add(m); scanRings.push(m);
    }
    scanData = { cx: cx, cz: cz, maxR: maxR };
  }
  function updateScan(now) {
    if (!scanRings.length || !scanData) return;
    if (fx.scan <= 0.001 || REDUCED) { scanRings.forEach(function (r) { r.visible = false; }); return; }
    var period = 6 / fx.scan;
    for (var i = 0; i < scanRings.length; i++) {
      var r = scanRings[i], p = ((now * 0.001 / period) + i * 0.5) % 1;
      var s = 1 + p * scanData.maxR; r.scale.set(s, s, 1);
      r.material.opacity = 0.5 * (1 - p); r.visible = true;
    }
  }

  /* ---- 建筑科技化处理：发光描边 + 角色换色 ---- */
  /* 建筑科技化处理：把所有体块棱边合并成单条加色发光线（1 draw call/栋），吃辉光 */
  function addTechEdges(g, b) {
    var edgeMat = new THREE.LineBasicMaterial({ color: new THREE.Color(theme.edge), transparent: true, opacity: fx.edge, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
    edgeMat.userData.role = 'edge';
    var positions = [];
    try {
      g.updateWorldMatrix(true, true);
      var invG = new THREE.Matrix4().copy(g.matrixWorld).invert();
      var m4 = new THREE.Matrix4(), v = new THREE.Vector3();
      g.traverse(function (o) {
        if (!o.isMesh || o.isInstancedMesh || !o.geometry) return;
        var eg = new THREE.EdgesGeometry(o.geometry, 28);
        var pa = eg.attributes.position.array;
        m4.multiplyMatrices(invG, o.matrixWorld);
        for (var i = 0; i < pa.length; i += 3) {
          v.set(pa[i], pa[i + 1], pa[i + 2]).applyMatrix4(m4);
          positions.push(v.x, v.y, v.z);
        }
        eg.dispose();
      });
    } catch (e) {}
    if (positions.length) {
      var geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      var ls = new THREE.LineSegments(geo, edgeMat); ls.renderOrder = 2; ls.frustumCulled = false;
      g.add(ls);
    }
    b.edgeMats = [edgeMat];
    b.mats.push(edgeMat);
  }
  function techRecolor(b) {
    for (var i = 0; i < b.mats.length; i++) {
      var m = b.mats[i], role = m.userData && m.userData.role;
      if (role === 'gltf') continue; /* 保留 Blender 导出材质，不做主题二次染色。 */
      if (role === 'edge') { m.color.set(theme.edge); m.opacity = fx.edge; }
      else if (role === 'band') { if (m.emissive) { m.emissive.copy(m.color); m.emissiveIntensity = 1.5; } }
      else if (role === 'window') { if (m.emissive) m.emissive.set(theme.window); }
      else if (m.emissive) { m.emissive.set(theme.glow); }
    }
  }

  /* ---- 主题 / 特效参数应用 ---- */
  function applyTheme(name) {
    if (!THEMES[name]) name = 'neon';
    themeName = name; theme = THEMES[name];
    if (skyDome) {
      if (skyTexDay) skyTexDay.dispose();
      if (skyTexNight) skyTexNight.dispose();
      skyTexDay = skyCanvas(theme.sky); skyTexNight = skyCanvas(theme.skyNight);
      skyDome.material.map = nightMix ? skyTexNight : skyTexDay; skyDome.material.needsUpdate = true;
    }
    if (sunDisc) sunDisc.material.color.set(theme.skyGlow);
    if (scene && scene.fog) scene.fog.color.set(nightMix ? theme.fogNight : theme.fog);
    key.sun.color.set(theme.key); key.rim.color.set(theme.rim);
    key.hemi.color.set(theme.hemiSky); key.hemi.groundColor.set(theme.hemiGround);
    key.pt.color.set(theme.pt); key.pt2.color.set(theme.pt2);
    for (var i = 0; i < waterObjs.length; i++) {
      var u = waterObjs[i].material.uniforms;
      if (u && u.waterColor) u.waterColor.value.set(theme.water);
    }
    if (gridMat) { gridMat.uniforms.uColor.value.set(theme.grid); gridMat.uniforms.uColor2.value.set(theme.grid2); }
    if (gridRimMat) gridRimMat.color.set(theme.edge);
    if (world) world.traverse(function (o) {
      if (o.material && o.material.userData && o.material.userData.role === 'slab') {
        o.material.color.set(PAL.grassDeep).lerp(new THREE.Color(theme.bg), 0.68);
      }
    });
    if (particles) particles.material.color.set(theme.particle);
    scanRings.forEach(function (r) { r.material.color.set(theme.edge); });
    buildings.forEach(techRecolor);
    if (renderer) renderer.setClearColor(theme.bg);
    if (bloom.ok && bloom.compositeMat) bloom.compositeMat.uniforms.uTint.value.set(theme.bloomTint);
    updateEnv();
    var sel = document.getElementById('holoTheme'); if (sel) sel.value = name;
  }
  function applyFx() {
    buildings.forEach(function (b) { if (b.edgeMats) b.edgeMats.forEach(function (m) { m.opacity = fx.edge; }); });
    if (gridRimMat) gridRimMat.opacity = Math.min(0.85, fx.edge + 0.2);
    if (gridMat) { gridMat.uniforms.uDensity.value = fx.grid; gridMat.uniforms.uOpacity.value = fx.gridOn ? 1 : 0; }
    if (controls) { controls.autoRotate = fx.rotate; controls.autoRotateSpeed = 0.7; }
    if (scene) {
      if (fx.fog) { if (!scene.fog) scene.fog = new THREE.Fog(nightMix ? theme.fogNight : theme.fog, weatherFogNear, weatherFogFar); }
      else scene.fog = null;
    }
    if (LOWEND && renderer) renderer.toneMappingExposure = fx.exposure * exposureScale;
  }
  function setWireframe(on) {
    fx.wire = on;
    buildings.forEach(function (b) {
      b.mats.forEach(function (m) {
        var role = m.userData && m.userData.role;
        if (m.isMeshStandardMaterial && role !== 'window') { if (m.wireframe !== on) { m.wireframe = on; m.needsUpdate = true; } }
      });
    });
  }
  function applyQuality() {
    if (!renderer || !host) return;
    var q = fx.quality, dpr = window.devicePixelRatio || 1;
    if (q === 'ultra' && LOWEND) q = fx.quality = 'high';
    var pr = q === 'ultra' ? Math.min(dpr, 3) : q === 'high' ? Math.min(dpr, 2) : q === 'med' ? Math.min(dpr, 1.5) : 1;
    renderer.setPixelRatio(pr);
    bloom.iter = q === 'ultra' ? 3 : q === 'high' ? 2 : 1;
    fx.particles = q === 'ultra' ? 480 : q === 'high' ? 240 : q === 'med' ? 140 : 60;
    if (bloom.rtScene && renderer.capabilities.isWebGL2) {
      var maxSamples = renderer.capabilities.maxSamples || 4;
      var wanted = q === 'ultra' ? 8 : q === 'high' ? 4 : 0;
      var samples = wanted ? Math.min(wanted, maxSamples) : 0;
      if (bloom.rtScene.samples !== samples) { bloom.rtScene.samples = samples; bloom.rtScene.dispose(); }
    }
    if (!LOWEND && key.sun) {
      var shadowSize = q === 'ultra' ? 4096 : 2048;
      if (key.sun.shadow.mapSize.x !== shadowSize) {
        key.sun.shadow.mapSize.set(shadowSize, shadowSize);
        if (key.sun.shadow.map) { key.sun.shadow.map.dispose(); key.sun.shadow.map = null; }
      }
    }
    fpsGuard.start = 0; fpsGuard.frames = 0; fpsGuard.low = 0;
    var particleSlider = document.getElementById('holoParticles'); if (particleSlider) particleSlider.value = fx.particles;
    var particleLabel = document.getElementById('holoParticlesVal'); if (particleLabel) particleLabel.textContent = fx.particles;
    onResize();
    buildParticles(fxBBox);
  }
  function updateFpsGuard(rawDt) {
    if (fx.quality !== 'ultra' || document.hidden) { fpsGuard.start = 0; fpsGuard.frames = 0; fpsGuard.low = 0; return; }
    /* 忽略后台恢复造成的超长帧，其余按真实帧耗时统计。 */
    if (rawDt > 0.75) { fpsGuard.start = 0; fpsGuard.frames = 0; return; }
    fpsGuard.start += rawDt; fpsGuard.frames++;
    if (fpsGuard.start < 1) return;
    var elapsed = fpsGuard.start, fps = fpsGuard.frames / elapsed;
    fpsGuard.low = fps < 30 ? (fpsGuard.low || 0) + elapsed : 0;
    fpsGuard.start = 0; fpsGuard.frames = 0;
    if ((fpsGuard.low || 0) >= 3) {
      fx.quality = 'high';
      applyQuality();
      var sel = document.getElementById('holoQuality'); if (sel) sel.value = 'high';
      toast('极高画质持续低于 30 FPS，已自动降回高画质');
    }
  }
  function exportPNG() {
    if (!renderer) return;
    renderFrame();
    try {
      var url = renderer.domElement.toDataURL('image/png');
      var a = document.createElement('a');
      a.href = url; a.download = '智行江畔-全息孪生-' + themeName + '.png';
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      toast('已导出当前画面 PNG');
    } catch (e) { toast('导出失败：' + (e && e.message ? e.message : e)); }
  }
  function toast(msg) { try { if (window.__toast) window.__toast(msg); else if (window.toast) window.toast(msg); } catch (e) {} }

  /* ---- 常驻全息控制台 ---- */
  function injectTechCSS() {
    if (document.getElementById('holoTechCSS')) return;
    var st = document.createElement('style'); st.id = 'holoTechCSS';
    st.textContent = [
      '.holo-dock{position:absolute;top:12px;right:84px;width:236px;max-height:calc(100% - 24px);z-index:32;',
      '  display:flex;flex-direction:column;gap:9px;padding:13px 13px 15px;overflow-y:auto;overscroll-behavior:contain;',
      '  background:linear-gradient(160deg,rgba(8,22,48,.9),rgba(6,16,38,.86));backdrop-filter:blur(9px);-webkit-backdrop-filter:blur(9px);',
      '  border:1px solid rgba(86,220,255,.42);border-radius:14px;color:#dff3ff;',
      '  box-shadow:0 0 0 1px rgba(6,16,38,.6),0 10px 34px rgba(0,20,50,.5),inset 0 0 26px rgba(40,180,255,.1);',
      '  font-family:"Microsoft YaHei","Noto Sans SC",system-ui,sans-serif;pointer-events:auto}',
      '.holo-dock::before{content:"";position:absolute;inset:0;border-radius:14px;pointer-events:none;',
      '  background:linear-gradient(180deg,rgba(86,220,255,.1),transparent 30%)}',
      '.holo-dock[hidden]{display:none!important}',
      '.holo-dock *{box-sizing:border-box}',
      '.holo-head{display:flex;align-items:center;gap:8px;font-size:13px;font-weight:800;letter-spacing:.5px;color:#aef2ff}',
      '.holo-dot{width:9px;height:9px;border-radius:50%;background:#37e6ff;box-shadow:0 0 10px #37e6ff;animation:holoPulse 1.8s ease-in-out infinite}',
      '@keyframes holoPulse{0%,100%{opacity:1;transform:scale(1)}50%{opacity:.45;transform:scale(.78)}}',
      '.holo-sub{font-size:9.5px;letter-spacing:2px;color:rgba(160,220,255,.6);text-transform:uppercase;margin-top:-4px}',
      '.holo-row{display:flex;flex-direction:column;gap:4px}',
      '.holo-lab{display:flex;justify-content:space-between;align-items:center;font-size:11px;color:#9fd8f5}',
      '.holo-val{font-variant-numeric:tabular-nums;color:#eafcff;font-weight:700;font-size:10.5px}',
      '.holo-dock input[type=range]{-webkit-appearance:none;appearance:none;width:100%;height:5px;border-radius:4px;outline:none;cursor:pointer;',
      '  background:linear-gradient(90deg,#22d3ee,#3a7bff);box-shadow:inset 0 0 4px rgba(0,0,0,.4)}',
      '.holo-dock input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;width:15px;height:15px;border-radius:50%;',
      '  background:#eafcff;border:2px solid #22d3ee;box-shadow:0 0 9px rgba(55,230,255,.9);cursor:pointer;transition:transform .12s}',
      '.holo-dock input[type=range]::-webkit-slider-thumb:hover{transform:scale(1.18)}',
      '.holo-dock input[type=range]::-moz-range-thumb{width:14px;height:14px;border-radius:50%;background:#eafcff;border:2px solid #22d3ee;box-shadow:0 0 9px rgba(55,230,255,.9);cursor:pointer}',
      '.holo-dock select{width:100%;padding:6px 8px;font-size:11.5px;color:#eafcff;background:rgba(12,34,66,.9);',
      '  border:1px solid rgba(86,220,255,.4);border-radius:8px;outline:none;cursor:pointer}',
      '.holo-dock select:focus{border-color:#37e6ff;box-shadow:0 0 8px rgba(55,230,255,.4)}',
      '.holo-toggles{display:grid;grid-template-columns:1fr 1fr;gap:7px}',
      '.holo-tg{display:flex;align-items:center;gap:6px;font-size:11px;color:#9fd8f5;cursor:pointer;user-select:none;',
      '  padding:5px 7px;border-radius:8px;background:rgba(12,34,66,.55);border:1px solid rgba(86,220,255,.18);transition:.15s}',
      '.holo-tg:hover{border-color:rgba(86,220,255,.5)}',
      '.holo-tg input{display:none}',
      '.holo-sw{width:26px;height:15px;border-radius:9px;background:rgba(120,160,200,.3);position:relative;transition:.18s;flex:0 0 auto}',
      '.holo-sw::after{content:"";position:absolute;top:2px;left:2px;width:11px;height:11px;border-radius:50%;background:#cfe6f5;transition:.18s}',
      '.holo-tg input:checked+.holo-sw{background:linear-gradient(90deg,#22d3ee,#3a7bff);box-shadow:0 0 9px rgba(55,230,255,.6)}',
      '.holo-tg input:checked+.holo-sw::after{left:13px;background:#fff}',
      '.holo-btns{display:grid;grid-template-columns:1fr 1fr 1fr;gap:7px;margin-top:2px}',
      '.holo-btn{padding:8px 4px;font-size:11px;font-weight:700;color:#eafcff;cursor:pointer;border-radius:9px;',
      '  background:linear-gradient(160deg,rgba(34,211,238,.22),rgba(58,123,255,.22));border:1px solid rgba(86,220,255,.45);transition:.15s}',
      '.holo-btn:hover{background:linear-gradient(160deg,rgba(34,211,238,.42),rgba(58,123,255,.42));box-shadow:0 0 13px rgba(55,230,255,.45);transform:translateY(-1px)}',
      '.holo-btn:active{transform:translateY(0)}',
      '.holo-btn.wide{grid-column:1 / -1}',
      '.holo-sep{height:1px;background:linear-gradient(90deg,transparent,rgba(86,220,255,.4),transparent);margin:2px 0}',
      '.holo-dock::-webkit-scrollbar{width:8px}',
      '.holo-dock::-webkit-scrollbar-track{background:rgba(20,50,90,.4);border-radius:8px}',
      '.holo-dock::-webkit-scrollbar-thumb{background:linear-gradient(180deg,#22d3ee,#3a7bff);border-radius:8px;border:1px solid rgba(6,16,38,.5)}',
      '.holo-dock::-webkit-scrollbar-thumb:hover{background:linear-gradient(180deg,#5ce9ff,#5b9bff)}',
      '.holo-dock{scrollbar-width:thin;scrollbar-color:#22d3ee rgba(20,50,90,.4)}',
      '.twin-list::-webkit-scrollbar,.twin-network-panel::-webkit-scrollbar{width:8px}',
      '.twin-list::-webkit-scrollbar-track,.twin-network-panel::-webkit-scrollbar-track{background:rgba(20,50,90,.25);border-radius:8px}',
      '.twin-list::-webkit-scrollbar-thumb,.twin-network-panel::-webkit-scrollbar-thumb{background:linear-gradient(180deg,#22d3ee,#3a7bff);border-radius:8px}',
      '.twin-hover-card{background:linear-gradient(160deg,rgba(8,22,48,.96),rgba(6,16,38,.94))!important;color:#dff3ff!important;',
      '  border:1px solid rgba(86,220,255,.5)!important;border-radius:12px!important;box-shadow:0 8px 28px rgba(0,20,50,.55),inset 0 0 20px rgba(40,180,255,.1)!important}',
      '.twin-hover-card b{color:#aef2ff!important}.twin-hover-card .hc-row{color:#9fd8f5!important}',
      '@media (max-width:760px){.holo-dock{width:172px;top:auto;bottom:8px;right:60px;max-height:70%;padding:10px;gap:7px;font-size:10px}',
      '  .holo-toggles{grid-template-columns:1fr}.holo-btns{grid-template-columns:1fr 1fr}.holo-btn.wide{grid-column:1 / -1}}',
      /* 独立版不显示旧版地图导航样式。 */
    ].join('\n');
    document.head.appendChild(st);
  }
  function holoRow(id, label, min, max, step, val, unit) {
    return '<div class="holo-row"><div class="holo-lab"><span>' + label + '</span><span class="holo-val" id="' + id + 'V">' + val + (unit || '') + '</span></div>' +
      '<input type="range" id="' + id + '" min="' + min + '" max="' + max + '" step="' + step + '" value="' + val + '"></div>';
  }
  function holoToggle(id, label, on) {
    return '<label class="holo-tg"><input type="checkbox" id="' + id + '"' + (on ? ' checked' : '') + '><span class="holo-sw"></span>' + label + '</label>';
  }
  function buildDock() {
    if (!host || document.getElementById('holoDock')) return;
    var d = document.createElement('div'); d.className = 'holo-dock'; d.id = 'holoDock';
    d.hidden = true;
    var themeOpts = Object.keys(THEMES).map(function (k) { return '<option value="' + k + '"' + (k === themeName ? ' selected' : '') + '>' + THEMES[k].label + '</option>'; }).join('');
    var qualityOpts = '<option value="high">高 · 全特效</option>' + (LOWEND ? '' : '<option value="ultra">极高 · Ultra</option>') + '<option value="med">中 · 均衡</option><option value="low">低 · 流畅</option>';
    d.innerHTML =
      '<div class="holo-head"><span class="holo-dot"></span>全息控制台</div>' +
      '<div class="holo-sub">HOLO-DECK · LIVE</div>' +
      '<div class="holo-row"><div class="holo-lab"><span>配色主题</span></div><select id="holoTheme">' + themeOpts + '</select></div>' +
      '<div class="holo-sep"></div>' +
      holoRow('holoBloom', '辉光强度', 0, 2, 0.05, fx.bloom) +
      holoRow('holoEdge', '边缘光', 0, 1, 0.05, fx.edge) +
      holoRow('holoExposure', '曝光', 0.6, 2, 0.02, fx.exposure) +
      holoRow('holoScan', '扫描速度', 0, 3, 0.1, fx.scan) +
      holoRow('holoParticles', '粒子密度', 0, 600, 20, fx.particles) +
      holoRow('holoGrid', '网格密度', 2, 12, 0.5, fx.grid) +
      '<div class="holo-sep"></div>' +
      '<div class="holo-toggles">' +
      holoToggle('holoGridOn', '网格', fx.gridOn) + holoToggle('holoWire', '线框', fx.wire) +
      holoToggle('holoRotate', '旋转', fx.rotate) + holoToggle('holoFog', '雾', fx.fog) +
      '</div>' +
      '<div class="holo-row"><div class="holo-lab"><span>画质</span></div><select id="holoQuality">' +
      qualityOpts + '</select></div>' +
      '<div class="holo-btns">' +
      '<button class="holo-btn" id="holoReset">重置</button>' +
      '<button class="holo-btn" id="holoRandom">随机</button>' +
      '<button class="holo-btn" id="holoExport">导出</button>' +
      '</div>';
    host.appendChild(d);
    var $ = function (id) { return document.getElementById(id); };
    function bindRange(id, key, fmt, after) {
      var el = $(id), vv = $(id + 'V');
      el.addEventListener('input', function () {
        var v = parseFloat(el.value); fx[key] = v; if (vv) vv.textContent = fmt ? fmt(v) : v;
        if (after) after(v); else applyFx();
      });
    }
    bindRange('holoBloom', 'bloom', function (v) { return v.toFixed(2); });
    bindRange('holoEdge', 'edge', function (v) { return v.toFixed(2); });
    bindRange('holoExposure', 'exposure', function (v) { return v.toFixed(2); });
    bindRange('holoScan', 'scan', function (v) { return v.toFixed(1); });
    bindRange('holoParticles', 'particles', function (v) { return v | 0; }, function (v) { setParticleCount(v | 0); });
    bindRange('holoGrid', 'grid', function (v) { return v.toFixed(1); });
    $('holoTheme').addEventListener('change', function () { applyTheme(this.value); });
    $('holoQuality').addEventListener('change', function () { fx.quality = this.value; applyQuality(); });
    $('holoGridOn').addEventListener('change', function () { fx.gridOn = this.checked; applyFx(); });
    $('holoWire').addEventListener('change', function () { setWireframe(this.checked); });
    $('holoRotate').addEventListener('change', function () { fx.rotate = this.checked; applyFx(); });
    $('holoFog').addEventListener('change', function () { fx.fog = this.checked; applyFx(); });
    $('holoReset').addEventListener('click', function () {
      fx = JSON.parse(JSON.stringify(FX_DEFAULT));
      syncDock(); applyTheme('ice'); applyFx(); setWireframe(false); setParticleCount(fx.particles); applyQuality();
      try { fitOverview(true); } catch (e) {}
      toast('已重置为默认冰蓝全息');
    });
    $('holoRandom').addEventListener('click', function () {
      var keys = Object.keys(THEMES), rk = keys[Math.floor(Math.random() * keys.length)];
      fx.bloom = +(0.5 + Math.random() * 1.3).toFixed(2);
      fx.edge = +(0.3 + Math.random() * 0.6).toFixed(2);
      fx.scan = +(0.4 + Math.random() * 2.2).toFixed(1);
      fx.grid = +(3 + Math.random() * 7).toFixed(1);
      fx.exposure = +(0.95 + Math.random() * 0.5).toFixed(2);
      fx.particles = 120 + Math.floor(Math.random() * 400);
      fx.rotate = Math.random() < 0.4; fx.wire = Math.random() < 0.25;
      syncDock(); applyTheme(rk); applyFx(); setWireframe(fx.wire); setParticleCount(fx.particles);
      toast('随机风格：' + THEMES[rk].label);
    });
    $('holoExport').addEventListener('click', exportPNG);
    $('holoQuality').value = fx.quality;
    try { window.dispatchEvent(new CustomEvent('zxsj:holo-dock-ready')); } catch (e) {}
  }
  function syncDock() {
    var $ = function (id) { return document.getElementById(id); };
    if (!$('holoBloom')) return;
    $('holoBloom').value = fx.bloom; $('holoBloomV').textContent = fx.bloom.toFixed(2);
    $('holoEdge').value = fx.edge; $('holoEdgeV').textContent = fx.edge.toFixed(2);
    $('holoExposure').value = fx.exposure; $('holoExposureV').textContent = fx.exposure.toFixed(2);
    $('holoScan').value = fx.scan; $('holoScanV').textContent = fx.scan.toFixed(1);
    $('holoParticles').value = fx.particles; $('holoParticlesV').textContent = fx.particles | 0;
    $('holoGrid').value = fx.grid; $('holoGridV').textContent = fx.grid.toFixed(1);
    $('holoGridOn').checked = fx.gridOn; $('holoWire').checked = fx.wire;
    $('holoRotate').checked = fx.rotate; $('holoFog').checked = fx.fog;
    $('holoQuality').value = fx.quality; $('holoTheme').value = themeName;
  }
  function roundRectPath(ctx, x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function makeLabel(text, small) {
    /* V17：2 倍分辨率 + 约 2 倍世界尺寸，默认总览距离即可读；长名自动缩字号 */
    var c = document.createElement('canvas'); c.width = 1024; c.height = 256;
    var ctx = c.getContext('2d');
    ctx.clearRect(0, 0, 1024, 256);
    ctx.save();
    ctx.shadowColor = 'rgba(55,230,255,0.85)'; ctx.shadowBlur = 26;
    ctx.fillStyle = 'rgba(6,18,40,0.9)';
    roundRectPath(ctx, 24, 32, 976, 192, 40); ctx.fill();
    ctx.restore();
    ctx.strokeStyle = 'rgba(96,225,255,0.95)'; ctx.lineWidth = 7;
    roundRectPath(ctx, 24, 32, 976, 192, 40); ctx.stroke();
    ctx.fillStyle = '#37e6ff'; roundRectPath(ctx, 48, 80, 14, 96, 6); ctx.fill();
    ctx.fillStyle = '#eafcff';
    var font = function (fs) { return '700 ' + fs + 'px "Microsoft YaHei", "Noto Sans SC", sans-serif'; };
    var fs = small ? 84 : 96;
    ctx.font = font(fs);
    var tw = ctx.measureText(text).width;
    if (tw > 880) { fs = Math.max(48, Math.floor(fs * 880 / tw)); ctx.font = font(fs); }
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(55,230,255,0.6)'; ctx.shadowBlur = 14;
    ctx.fillText(text, 530, 130);
    var tex = new THREE.CanvasTexture(c);
    tex.encoding = THREE.sRGBEncoding;
    var sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, toneMapped: false }));
    var wScale = small ? 7.6 : 10.5;   /* 初始尺寸；渲染循环按恒定屏幕尺寸重设 */
    sp.scale.set(wScale, wScale / 4, 1);
    sp.renderOrder = 30;
    return sp;
  }
  /* POI 图钉：类型色发光锥钉 + 白芯 + 加色光晕（吃辉光） */
  function makePin(colorHex) {
    var g = new THREE.Group();
    var headM = new THREE.MeshBasicMaterial({ color: new THREE.Color(colorHex), toneMapped: false });
    var head = new THREE.Mesh(new THREE.SphereGeometry(0.55, 14, 12), headM);
    g.add(head);
    var dot = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }));
    dot.position.set(0, 0.06, 0.44); g.add(dot);
    var tip = new THREE.Mesh(new THREE.ConeGeometry(0.32, 1.25, 10), headM);
    tip.rotation.x = Math.PI; tip.position.y = -0.92; g.add(tip);
    if (!_particleTex) _particleTex = particleTex();
    var halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: _particleTex, color: new THREE.Color(colorHex), transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    halo.scale.set(2.6, 2.6, 1); g.add(halo);
    /* 预警只改图钉材质颜色，原始材质引用用于退出网络时无损恢复。 */
    g.userData.riskHeadMat = headM; g.userData.riskHalo = halo;
    g.userData.riskBaseColor = new THREE.Color(colorHex);
    return g;
  }
  /* 屋顶三角旗（拥挤度状态，取代旧版大数字牌，保持画面安静） */
  function makeFlag() {
    var g = new THREE.Group();
    var pole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 1.9, 7), mat('#f6f0dc', { roughness: 0.6 }));
    pole.position.y = 0.95; pole.castShadow = true; g.add(pole);
    var shape = new THREE.Shape();
    shape.moveTo(0, 0); shape.lineTo(1.05, -0.16); shape.lineTo(0, -0.68); shape.closePath();
    var flag = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshStandardMaterial({ color: PAL.flagGreen, roughness: 0.8, side: THREE.DoubleSide, flatShading: true }));
    flag.position.set(0.04, 1.72, 0); flag.rotation.y = -0.16; g.add(flag);
    g.userData.flagMesh = flag;
    return g;
  }
  function setFlagColor(flag, hex) {
    var m = flag.userData.flagMesh.material;
    m.color.set(hex);
  }
  /* 拥挤度→颜色 */
  function crowdHex(crowd) {
    if (!crowd && crowd !== 0) return CROWD_COLOR.green;
    return crowd < 60 ? CROWD_COLOR.green : crowd <= 85 ? CROWD_COLOR.yellow : CROWD_COLOR.red;
  }

  /* ================= 建筑工厂（总览低模 ≤ ~600 tri） ================= */
  function addBox(parent, size, pos, material, pickables, rotY) {
    var m = new THREE.Mesh(new THREE.BoxGeometry(size[0], size[1], size[2]), material);
    m.position.set(pos[0], pos[1], pos[2]);
    if (rotY) m.rotation.y = rotY;
    m.castShadow = true; m.receiveShadow = true;
    parent.add(m);
    if (pickables) pickables.push(m);
    return m;
  }
  /* 立面窗阵列：单 InstancedMesh，教育图层按开灯率改实例颜色 */
  function windowGrid(parent, def, pickables) {
    var fw = def.w, fd = def.d, fl = def.fl;
    var faceZ = fd / 2 + 0.05;
    var cols = Math.max(2, Math.floor(fw / 1.5));
    var winW = Math.min(0.72, fw / cols * 0.52), winH = Math.min(0.78, (def.h - 1.6) / fl * 0.42);
    var count = cols * fl;
    var geo = new THREE.BoxGeometry(winW, winH, 0.1);
    var mtl = mat(PAL.winDark, { roughness: 0.22, metalness: 0.35, emissive: new THREE.Color(theme.window), emissiveIntensity: 0.35 });
    var inst = new THREE.InstancedMesh(geo, mtl, count);
    var dummy = new THREE.Object3D(), color = new THREE.Color();
    var i = 0;
    for (var f = 0; f < fl; f++) {
      var y = 1.1 + (f + 0.5) * ((def.h - 1.5) / fl);
      for (var c = 0; c < cols; c++) {
        var x = -fw / 2 + (c + 0.5) * (fw / cols);
        dummy.position.set(x, y, faceZ); dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
        color.set(PAL.winDark); inst.setColorAt(i, color);
        i++;
      }
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.castShadow = false; inst.receiveShadow = false;
    parent.add(inst);
    if (pickables) pickables.push(inst);
    return { mesh: inst, count: count, cols: cols, rows: fl, geoW: winW, geoH: winH };
  }
  function setWindowLit(w, litCount, night) {
    if (!w) return;
    var color = new THREE.Color();
    for (var i = 0; i < w.count; i++) {
      color.set(i < litCount ? theme.window : (night ? '#0a2242' : PAL.winDark));
      w.mesh.setColorAt(i, color);
    }
    if (w.mesh.instanceColor) w.mesh.instanceColor.needsUpdate = true;
    w.mesh.material.emissiveIntensity = night ? 1.15 : 0.35;
  }

  /* 主体：基座 + 层身 + 顶板 + 飘窗 + 屋顶小楼梯间 + 旗帜 + 标签 */
  function buildSimple(g, def, v) {
    var body = mat(def.body || '#e8ecef');
    var plinth = mat(PAL.plinth);
    var roof = mat(PAL.roofTop);
    addBox(g, [def.w + 0.9, 0.5, def.d + 0.9], [0, 0.25, 0], plinth, v.pick);
    addBox(g, [def.w, def.h - 0.5, def.d], [0, 0.5 + (def.h - 0.5) / 2, 0], body, v.pick);
    addBox(g, [def.w + 0.55, 0.34, def.d + 0.55], [0, def.h + 0.08, 0], roof, v.pick);
    addBox(g, [def.w + 0.95, 0.16, def.d + 0.95], [0, 0.56, 0], mat(PAL.trim), v.pick);
    /* 顶层楼梯间/设备房 */
    addBox(g, [def.w * 0.22, 0.7, def.d * 0.3], [def.w * 0.26, def.h + 0.55, def.d * 0.12], mat(PAL.roofTop), v.pick);
    /* 入口雨棚（朝主立面 +z） */
    addBox(g, [Math.min(2.4, def.w * 0.4), 0.14, 1.1], [0, 2.1, def.d / 2 + 0.55], mat(PAL.trim), v.pick);
    if (def.fl >= 2) v.windows = windowGrid(g, def, v.pick);
    return { topY: def.h + 0.4 };
  }
  function buildLibrary(g, def, v) {
    /* H 形综合体：两翼 + 中央塔楼 + 玻璃横带 + 南向大台阶 */
    var wingH = def.h, bodyC = def.body || '#f0ead9';
    var body = mat(bodyC), glass = mat('#9fb8c8', { roughness: 0.25, metalness: 0.12 });
    var roof = mat('#a9b6c4');
    addBox(g, [def.w + 1.2, 0.55, def.d + 1.6], [0, 0.27, 0], mat(PAL.plinth), v.pick);
    /* 两翼（E-W 长板） */
    var wingW = def.w * 0.38;
    addBox(g, [wingW, wingH - 0.55, def.d], [-def.w / 2 + wingW / 2, 0.55 + (wingH - 0.55) / 2, 0], body, v.pick);
    addBox(g, [wingW, wingH - 0.55, def.d], [def.w / 2 - wingW / 2, 0.55 + (wingH - 0.55) / 2, 0], body, v.pick);
    /* 中央塔楼（更高，玻璃竖带） */
    var tw = def.towerW || 7, th = def.towerH || def.h + 5;
    addBox(g, [tw, th - 0.55, def.d * 0.94], [0, 0.55 + (th - 0.55) / 2, 0], body, v.pick);
    addBox(g, [tw * 0.4, th - 2.2, 0.18], [0, 1.9 + (th - 2.2) / 2, def.d * 0.47 + 0.03], glass, v.pick);
    /* 红色竖条（参考图地标识别特征） */
    addBox(g, [1.0, th - 3.4, 0.16], [tw * 0.3, 2.9 + (th - 3.4) / 2, def.d * 0.47 + 0.06], mat('#ff4757'), v.pick);
    /* 翼楼玻璃横带 */
    addBox(g, [wingW * 0.86, 0.85, 0.16], [-def.w / 2 + wingW / 2, wingH * 0.55, def.d / 2 + 0.05], glass, v.pick);
    addBox(g, [wingW * 0.86, 0.85, 0.16], [def.w / 2 - wingW / 2, wingH * 0.55, def.d / 2 + 0.05], glass, v.pick);
    /* 顶板 + 塔楼顶冠 */
    addBox(g, [wingW + 0.4, 0.3, def.d + 0.4], [-def.w / 2 + wingW / 2, wingH + 0.06, 0], roof, v.pick);
    addBox(g, [wingW + 0.4, 0.3, def.d + 0.4], [def.w / 2 - wingW / 2, wingH + 0.06, 0], roof, v.pick);
    addBox(g, [tw + 0.5, 0.36, def.d * 0.94 + 0.4], [0, th + 0.1, 0], roof, v.pick);
    addBox(g, [tw * 0.5, 0.8, tw * 0.5], [0, th + 0.65, 0], mat(bodyC), v.pick);
    /* 南向入口大台阶 + 雨棚 */
    addBox(g, [tw * 1.15, 0.22, 2.6], [0, 0.55, def.d / 2 + 1.1], mat(PAL.trim), v.pick);
    addBox(g, [tw * 0.85, 0.16, 2.0], [0, 2.9, def.d / 2 + 0.9], mat(PAL.trim), v.pick);
    v.windows = windowGrid(g, { w: def.w * 0.36, d: def.d, h: wingH, fl: def.fl }, v.pick);
    v.windows.mesh.position.x = def.w / 2 - wingW / 2;
    return { topY: th + 1.2 };
  }
  function buildGym(g, def, v) {
    /* 蓝玻璃长楼：筒拱屋顶 + 竖向玻璃带 */
    var body = mat(def.body || '#b6cbda', { roughness: 0.55 });
    var glass = mat('#8fb2cc', { roughness: 0.2, metalness: 0.15 });
    addBox(g, [def.w + 1, 0.5, def.d + 1], [0, 0.25, 0], mat(PAL.plinth), v.pick);
    addBox(g, [def.w, def.h - 0.5, def.d], [0, 0.5 + (def.h - 0.5) / 2, 0], body, v.pick);
    /* 筒拱屋顶（半圆柱，沿 z 长轴） */
    var arch = new THREE.Mesh(new THREE.CylinderGeometry(def.w / 2, def.w / 2, def.d + 0.6, 12, 1, false, 0, Math.PI), mat('#b7c0c7'));
    arch.rotation.x = Math.PI / 2; arch.rotation.z = Math.PI;
    arch.position.set(0, def.h, 0); arch.castShadow = true; arch.receiveShadow = true;
    g.add(arch); v.pick.push(arch);
    /* 两侧竖向玻璃带 */
    for (var i = 0; i < 5; i++) {
      var zz = -def.d / 2 + (i + 0.5) * (def.d / 5);
      addBox(g, [0.16, def.h * 0.62, 0.5], [def.w / 2 + 0.02, 1 + def.h * 0.31, zz], glass, v.pick);
      addBox(g, [0.16, def.h * 0.62, 0.5], [-def.w / 2 - 0.02, 1 + def.h * 0.31, zz], glass, v.pick);
    }
    /* 端部入口 */
    addBox(g, [def.w * 0.5, 1.8, 0.3], [0, 1.4, def.d / 2 + 0.2], glass, v.pick);
    return { topY: def.h + def.w / 2 * 0.55 };
  }
  function buildStadium(g, def, v) {
    /* 跑道（圆角矩形环）+ 草坪 + 西看台 + 灯杆 */
    var tx = def.w / 2 - 1.6, tz = def.d / 2 - 1.6, lane = 1.7;
    var shape = new THREE.Shape();
    shape.absellipse(0, 0, tx + lane, tz + lane, 0, Math.PI * 2, false, 0);
    var hole = new THREE.Path();
    hole.absellipse(0, 0, tx - lane + 0.4, tz - lane + 0.4, 0, Math.PI * 2, true, 0);
    shape.holes.push(hole);
    var track = new THREE.Mesh(new THREE.ShapeGeometry(shape, 24), mat(PAL.track, { roughness: 0.85 }));
    track.rotation.x = -Math.PI / 2; track.position.y = 0.14; track.receiveShadow = true;
    g.add(track); v.pick.push(track);
    var field = new THREE.Mesh(new THREE.PlaneGeometry((tx - lane + 0.4) * 2, (tz - lane + 0.4) * 2), mat(PAL.field));
    field.rotation.x = -Math.PI / 2; field.position.y = 0.1; field.receiveShadow = true;
    g.add(field); v.pick.push(field);
    /* 中圈 + 白点 */
    var ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.05, 20), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55 }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.12; g.add(ring);
    /* 西看台 */
    addBox(g, [1.6, 1.1, def.d * 0.7], [-def.w / 2 - 0.9, 0.75, 0], mat(PAL.trim), v.pick);
    /* 灯杆 ×2 */
    for (var li = 0; li < 2; li++) {
      var pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 4.4, 6), mat('#e8e2ce'));
      pole.position.set(li ? def.w / 2 : -def.w / 2, 2.2, li ? def.d / 2 : -def.d / 2);
      pole.castShadow = true; g.add(pole);
      var lamp = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 6), mat('#fdf6de', { emissive: new THREE.Color('#ffdf9e'), emissiveIntensity: 0.25 }));
      lamp.position.set(pole.position.x, 4.5, pole.position.z); g.add(lamp);
    }
    return { topY: 3 };
  }
  function buildAuditorium(g, def, v) {
    /* 大礼堂：展开的弧形鼓身 + 1/3 圆柱曲屋顶 + 竖向分缝 */
    var body = mat(def.body || '#dcc9cf');
    addBox(g, [def.w + 1, 0.5, def.d + 1], [0, 0.25, 0], mat(PAL.plinth), v.pick);
    addBox(g, [def.w, def.h - 1.4, def.d], [0, 0.5 + (def.h - 1.4) / 2, 0], body, v.pick);
    var roofLen = def.w * 0.9;
    var arch = new THREE.Mesh(new THREE.CylinderGeometry(def.d * 0.52, def.d * 0.52, roofLen, 14, 1, false, 0, Math.PI), mat('#ab9aa2'));
    arch.rotation.z = Math.PI / 2; arch.rotation.y = Math.PI / 2;
    arch.scale.y = 1; arch.position.set(0, def.h - 1.4, 0);
    arch.castShadow = true; arch.receiveShadow = true;
    g.add(arch); v.pick.push(arch);
    /* 正面竖缝装饰 + 高窗 */
    for (var i = -2; i <= 2; i++) {
      addBox(g, [0.14, def.h * 0.5, 0.12], [i * def.w * 0.17, def.h * 0.62, def.d / 2 + 0.05], mat(PAL.trim), v.pick);
    }
    addBox(g, [def.w * 0.4, 1.1, 0.14], [0, def.h * 0.68, def.d / 2 + 0.08], mat('#9fb8c8', { roughness: 0.3 }), v.pick);
    addBox(g, [2.2, 0.16, 1.2], [0, 2.2, def.d / 2 + 0.6], mat(PAL.trim), v.pick);
    return { topY: def.h - 1.4 + def.d * 0.52 };
  }
  function buildCanteen(g, def, v) {
    var body = mat(def.body || '#e8c9a0');
    addBox(g, [def.w + 0.9, 0.5, def.d + 0.9], [0, 0.25, 0], mat(PAL.plinth), v.pick);
    addBox(g, [def.w, def.h - 0.5, def.d], [0, 0.5 + (def.h - 0.5) / 2, 0], body, v.pick);
    /* 四坡屋顶（四棱锥压扁） */
    var roof = new THREE.Mesh(new THREE.ConeGeometry(Math.max(def.w, def.d) * 0.72, 1.6, 4), mat(new THREE.Color(def.body || '#e8c9a0').multiplyScalar(0.72)));
    roof.rotation.y = Math.PI / 4;
    roof.scale.set(def.w / Math.max(def.w, def.d), 1, def.d / Math.max(def.w, def.d));
    roof.position.y = def.h + 0.78; roof.castShadow = true; roof.receiveShadow = true;
    g.add(roof); v.pick.push(roof);
    /* 天窗 ×2 + 烟囱 */
    addBox(g, [1.1, 0.3, 1.1], [-def.w * 0.22, def.h + 0.28, 0], mat('#f2ead9'), v.pick);
    addBox(g, [1.1, 0.3, 1.1], [def.w * 0.2, def.h + 0.28, def.d * 0.12], mat('#f2ead9'), v.pick);
    var chim = addBox(g, [0.5, 1.1, 0.5], [def.w * 0.32, def.h + 0.7, -def.d * 0.2], mat('#d9c8a8'), v.pick);
    chim.rotation.z = 0.05;
    /* 入口条纹雨棚（低饱和） */
    var aw = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(3.6, def.w * 0.5), 1.3), mat('#f2ead9'));
    aw.position.set(0, 1.9, def.d / 2 + 0.62); aw.rotation.x = -Math.PI / 2 + 0.4;
    aw.castShadow = true; g.add(aw); v.pick.push(aw);
    if (def.fl >= 2) v.windows = windowGrid(g, def, v.pick);
    return { topY: def.h + 1.7 };
  }
  function buildDorm(g, def, v) {
    var body = mat(def.body || '#d5d8bf');
    addBox(g, [def.w + 0.8, 0.45, def.d + 0.8], [0, 0.22, 0], mat(PAL.plinth), v.pick);
    addBox(g, [def.w, def.h - 0.45, def.d], [0, 0.45 + (def.h - 0.45) / 2, 0], body, v.pick);
    addBox(g, [def.w + 0.4, 0.3, def.d + 0.4], [0, def.h + 0.06, 0], mat(new THREE.Color(def.body || '#d5d8bf').multiplyScalar(0.78)), v.pick);
    addBox(g, [def.w + 0.8, 0.14, def.d + 0.8], [0, 0.5, 0], mat(PAL.trim), v.pick);
    /* 阳台凸条（南北面错位，随机留空） */
    for (var f = 0; f < def.fl; f++) {
      if (v.r() < 0.25) continue;
      var y = 1.2 + f * ((def.h - 1.6) / def.fl);
      addBox(g, [def.w * 0.82, 0.12, 0.5], [0, y, def.d / 2 + 0.26], mat(PAL.trim), v.pick);
    }
    /* 楼梯间 */
    addBox(g, [1.6, 0.9, 1.8], [def.w * 0.3, def.h + 0.4, 0], mat(PAL.roofTop), v.pick);
    v.windows = windowGrid(g, { w: def.w, d: def.d, h: def.h, fl: def.fl }, v.pick);
    return { topY: def.h + 1.5 };
  }
  function buildExpress(g, def, v) {
    var body = mat(def.body || '#e2d3a7');
    addBox(g, [def.w + 0.6, 0.3, def.d + 0.6], [0, 0.15, 0], mat(PAL.plinth), v.pick);
    addBox(g, [def.w, def.h - 0.3, def.d], [0, 0.3 + (def.h - 0.3) / 2, 0], body, v.pick);
    addBox(g, [def.w + 0.5, 0.22, def.d + 0.5], [0, def.h + 0.02, 0], mat('#c9b98e'), v.pick);
    /* 翻板雨篷 + 门口包裹堆 */
    addBox(g, [def.w * 0.72, 0.1, 1.0], [0, def.h * 0.72, def.d / 2 + 0.45], mat(K.ACCENTS[Math.floor(v.r() * K.ACCENTS.length)], { transparent: true, opacity: 0.9 }), v.pick);
    var pc = 2 + Math.floor(v.r() * 2);
    for (var i = 0; i < pc; i++) {
      var s2 = 0.34 + v.r() * 0.14;
      var bx = addBox(g, [s2, s2 * 0.8, s2], [-def.w * 0.28 + i * 0.5, s2 * 0.4, def.d / 2 + 0.75 + (i % 2) * 0.3], mat(['#d98e73', '#8fb2a5', '#d2a95c'][i % 3]), v.pick);
      bx.rotation.y = v.r() * 0.8;
    }
    return { topY: def.h + 0.5 };
  }
  function buildGate(g, def, v) {
    /* 校门：双门柱 + 横梁 + 门牌（南门） */
    var pier = mat('#f0ead9'), cap = mat('#dfd8bd');
    var pw = 0.9, ph = def.h;
    addBox(g, [pw, ph, 1.1], [-def.w / 2 + pw / 2, ph / 2, 0], pier, v.pick);
    addBox(g, [pw, ph, 1.1], [def.w / 2 - pw / 2, ph / 2, 0], pier, v.pick);
    addBox(g, [pw + 0.3, 0.3, 1.4], [-def.w / 2 + pw / 2, ph + 0.15, 0], cap, v.pick);
    addBox(g, [pw + 0.3, 0.3, 1.4], [def.w / 2 - pw / 2, ph + 0.15, 0], cap, v.pick);
    addBox(g, [def.w, 0.75, 0.65], [0, ph - 0.5, 0], mat('#f6f1de'), v.pick);
    if (def.main) {
      /* 门牌字样贴图 */
      var c = document.createElement('canvas'); c.width = 256; c.height = 64;
      var ctx = c.getContext('2d');
      ctx.fillStyle = '#3f5a4c'; ctx.fillRect(0, 0, 256, 64);
      ctx.fillStyle = '#f6efdc'; ctx.font = '700 40px "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('江西财经大学', 128, 34);
      var tex = new THREE.CanvasTexture(c); tex.encoding = THREE.sRGBEncoding;
      var sign = new THREE.Mesh(new THREE.PlaneGeometry(def.w * 0.92, 0.62), new THREE.MeshBasicMaterial({ map: tex }));
      sign.position.set(0, ph - 0.5, 0.34); g.add(sign);
      var sign2 = sign.clone(); sign2.rotation.y = Math.PI; sign2.position.z = -0.34; g.add(sign2);
      /* 岗亭 */
      addBox(g, [1.1, 1.5, 1.1], [def.w / 2 + 1.3, 0.75, 0.4], mat('#e8e2ce'), v.pick);
      addBox(g, [1.3, 0.18, 1.3], [def.w / 2 + 1.3, 1.58, 0.4], mat('#cfc7ab'), v.pick);
    }
    return { topY: ph + 0.5 };
  }
  function buildScenic(g, def, v) {
    /* 景观点：木牌 + 小旗（湖岸锚点） */
    addBox(g, [0.16, 1.5, 0.16], [0, 0.75, 0], mat('#9a8168'), v.pick);
    addBox(g, [1.6, 0.8, 0.1], [0, 1.5, 0], mat('#e8ddc2'), v.pick);
    return { topY: 2 };
  }

  var OV_BUILDERS = {
    library: buildLibrary, gym: buildGym, stadium: buildStadium, auditorium: buildAuditorium,
    canteen: buildCanteen, dorm: buildDorm, express: buildExpress, gate: buildGate, scenic: buildScenic,
    academic: buildSimple, teaching: buildSimple, admin: buildSimple, hospital: buildSimple
  };

  /* ================= 校区基底（地形/路/水/广场/绿化） ================= */
  var roadGroup = null;
  function flattenTube(curve, radius, color, opts) {
    opts = opts || {};
    var segs = Math.max(12, Math.min(140, Math.round(curve.getLength() * 2.2)));
    var geo = new THREE.TubeGeometry(curve, segs, radius, 8, false);
    var m = new THREE.Mesh(geo, opts.basic ? new THREE.MeshBasicMaterial({ color: color, transparent: !!opts.opacity, opacity: opts.opacity == null ? 1 : opts.opacity }) : mat(color, opts.extra));
    m.scale.y = 0.018;
    m.position.y = opts.y == null ? 0.045 : opts.y;
    m.receiveShadow = true;
    return m;
  }
  function curveFromPts(rawPts, closed) {
    var pts = [];
    for (var i = 0; i < rawPts.length; i++) pts.push(new THREE.Vector3(rawPts[i][0], 0, rawPts[i][1]));
    return new THREE.CatmullRomCurve3(pts, !!closed, 'catmullrom', 0.18);
  }
  function ringPts(cx, cz, r, n) {
    var pts = [];
    for (var i = 0; i < n; i++) {
      var a = i / n * Math.PI * 2;
      pts.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]);
    }
    return pts;
  }
  function buildRoads(roadDefs) {
    roadGroup = new THREE.Group();
    /* 南门弧形广场盘面只属于麦庐园南区，其他校区不复制这一地标。 */
    if (campus === 'ml_south') {
      var gateDisc = new THREE.Mesh(new THREE.CircleGeometry(SOUTH_GATE.r, 36), mat(PAL.plaza));
      gateDisc.rotation.x = -Math.PI / 2; gateDisc.position.set(SOUTH_GATE.x, 0.035, SOUTH_GATE.z - 2.2);
      gateDisc.receiveShadow = true;
      roadGroup.add(gateDisc);
      var gateRing = new THREE.Mesh(new THREE.RingGeometry(SOUTH_GATE.r - 0.8, SOUTH_GATE.r - 0.2, 36), mat(PAL.plazaRing));
      gateRing.rotation.x = -Math.PI / 2; gateRing.position.set(SOUTH_GATE.x, 0.045, SOUTH_GATE.z - 2.2);
      roadGroup.add(gateRing);
    }
    roadDefs.forEach(function (rd) {
      var pts = rd.ring ? ringPts(rd.ring.cx, rd.ring.cz, rd.ring.r, 36) : rd.pts;
      var curve = curveFromPts(pts, !!rd.ring);
      var w = rd.w || ROAD_W2;
      /* 边缘奶油描边 + 路体 */
      roadGroup.add(flattenTube(curve, w + 0.28, rd.path ? PAL.path : PAL.roadEdge, { y: 0.038 }));
      roadGroup.add(flattenTube(curve, w, rd.path ? PAL.path : PAL.road, { y: 0.05 }));
      /* 主路虚线中线 */
      if (!rd.path && w >= ROAD_W) {
        var dash = flattenTube(curve, 0.1, PAL.roadDash, { y: 0.062, basic: true, opacity: 0.85 });
        dash.scale.y = 0.008;
        roadGroup.add(dash);
      }
    });
    world.add(roadGroup);
  }
  function buildPlazas() {
    /* 音乐广场环岛：盘面 + 同心环 + 中心喷泉水景 + 8 向放射步道 */
    var cx = 3.2, cz = -6.2;
    var disc = new THREE.Mesh(new THREE.CircleGeometry(10.4, 42), mat(PAL.plaza));
    disc.rotation.x = -Math.PI / 2; disc.position.set(cx, 0.055, cz); disc.receiveShadow = true;
    world.add(disc);
    var ring1 = new THREE.Mesh(new THREE.RingGeometry(7.5, 8.2, 42), mat(PAL.plazaRing));
    ring1.rotation.x = -Math.PI / 2; ring1.position.set(cx, 0.065, cz); world.add(ring1);
    var ring2 = new THREE.Mesh(new THREE.RingGeometry(4.9, 5.3, 36), mat(PAL.plazaRing));
    ring2.rotation.x = -Math.PI / 2; ring2.position.set(cx, 0.065, cz); world.add(ring2);
    /* 中心喷泉 */
    var f1 = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.8, 0.5, 18), mat(PAL.shore));
    f1.position.set(cx, 0.28, cz); f1.castShadow = true; f1.receiveShadow = true; world.add(f1);
    var f2 = new THREE.Mesh(new THREE.CylinderGeometry(1.9, 1.9, 0.18, 18), mat(PAL.water, { roughness: 0.25, metalness: 0.05 }));
    f2.position.set(cx, 0.56, cz); world.add(f2);
    var core = new THREE.Mesh(new THREE.DodecahedronGeometry(0.5, 0), mat(PAL.accent));
    core.position.set(cx, 0.95, cz); core.castShadow = true; world.add(core);
    /* 放射步道 */
    for (var i = 0; i < 8; i++) {
      var a = i / 8 * Math.PI * 2 + Math.PI / 8;
      var spok = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 5.6), mat(PAL.path));
      spok.rotation.x = -Math.PI / 2; spok.rotation.z = -a;
      spok.position.set(cx + Math.cos(a) * 6.4, 0.068, cz + Math.sin(a) * 6.4);
      world.add(spok);
    }
    /* 图书馆前广场：横盘 + 树池 + 灯柱 */
    var px = 7.5, pz = -17.5;
    var plaza = new THREE.Mesh(new THREE.PlaneGeometry(17, 5.2), mat(PAL.plaza));
    plaza.rotation.x = -Math.PI / 2; plaza.position.set(px, 0.06, pz); plaza.receiveShadow = true;
    world.add(plaza);
    for (var li = 0; li < 4; li++) {
      var lx = px - 7 + li * 4.6;
      var pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 2.4, 6), mat('#e8e2ce'));
      pole.position.set(lx, 1.2, pz - 1.9); pole.castShadow = true; world.add(pole);
      var bulb = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 6), mat('#fdf6de', { emissive: new THREE.Color('#ffdf9e'), emissiveIntensity: 0.3 }));
      bulb.position.set(lx, 2.5, pz - 1.9); world.add(bulb);
      var tr = makeTree(lx, pz + 1.6, 0.8);
      world.add(tr);
    }
  }
  function buildWaterShapes() {
    /* 西湖：不规则多边形湖面 + 奶油岸线 */
    var shape = new THREE.Shape();
    LAKE_XIHU.forEach(function (p, i) { if (i === 0) shape.moveTo(p[0], -p[1]); else shape.lineTo(p[0], -p[1]); });
    shape.closePath();
    var lake = makeWater(new THREE.ShapeGeometry(shape, 6));
    lake.rotation.x = -Math.PI / 2; lake.position.y = 0.07;
    world.add(lake);
    var eps = 0.55;
    var shorePts = [];
    LAKE_XIHU.forEach(function (p) { shorePts.push([p[0], p[1]]); });
    shorePts.push(LAKE_XIHU[0]);
    var shore = flattenTube(curveFromPts(shorePts, false), 0.34, PAL.shore, { y: 0.05 });
    world.add(shore);
    /* 湖心小岛（玩具感点睛） */
    var isle = new THREE.Mesh(new THREE.CircleGeometry(1.7, 9), mat(PAL.grassDeep));
    isle.rotation.x = -Math.PI / 2; isle.position.set(-38.5, 0.09, 59.5); world.add(isle);
    world.add(makeTree(-38.5, 59.5, 0.75));
    /* 东南水塘 */
    var pond = new THREE.Mesh(new THREE.CircleGeometry(1, 22), mat(PAL.water, { roughness: 0.25, transparent: true, opacity: 0.94 }));
    pond.rotation.x = -Math.PI / 2; pond.scale.set(POND_SE.rx, POND_SE.rz, 1);
    pond.position.set(POND_SE.x, 0.07, POND_SE.z); pond.receiveShadow = true;
    world.add(pond);
    var pshore = new THREE.Mesh(new THREE.TorusGeometry(1, 0.16, 6, 26), mat(PAL.shore));
    pshore.rotation.x = Math.PI / 2; pshore.scale.set(POND_SE.rx, POND_SE.rz, 1);
    pshore.position.set(POND_SE.x, 0.05, POND_SE.z); world.add(pshore);
  }
  function makeTree(x, z, scale) {
    var g = new THREE.Group();
    var trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.2, 1.1, 6), mat(PAL.treeTrunk));
    trunk.position.y = 0.55; trunk.castShadow = true; g.add(trunk);
    var ci = Math.floor(Math.random() * 4);
    var crown = new THREE.Mesh(new THREE.DodecahedronGeometry(0.95 + Math.random() * 0.4, 0), mat(PAL.treeLeaf[ci]));
    crown.position.y = 1.7; crown.rotation.y = Math.random() * 3; crown.castShadow = true; g.add(crown);
    g.position.set(x, 0, z);
    if (scale) g.scale.setScalar(scale);
    return g;
  }
  function buildTrees(bbox, count) {
    var rnd = K.mulberry32(K.hashSeed(campus + ':tree'));
    var spots = [], guard = 0;
    while (spots.length < count && guard++ < count * 8) {
      var x = bbox.minX + rnd() * (bbox.maxX - bbox.minX);
      var z = bbox.minZ + rnd() * (bbox.maxZ - bbox.minZ);
      /* 避开建筑 */
      var bad = false;
      for (var i = 0; i < buildings.length; i++) {
        var b = buildings[i], def = b.def, footprints = b.treeFootprints || b.footprints;
        if (footprints && footprints.length) {
          if (footprints.some(function (poly) { return pointNearResponsePolygon(x, z, poly, 1.6); })) { bad = true; break; }
        } else if (Math.abs(x - b.x) < def.w / 2 + 1.6 && Math.abs(z - b.z) < def.d / 2 + 1.6) { bad = true; break; }
      }
      /* 避开道路/水面/广场/跑道 */
      if (!bad) for (var r2 = 0; r2 < activeRoads.length; r2++) {
        var rd = activeRoads[r2];
        var pts = rd.ring ? ringPts(rd.ring.cx, rd.ring.cz, rd.ring.r, 12) : rd.pts;
        if (!pts) continue;
        for (var p2 = 0; p2 < pts.length - 1; p2++) {
          if (distToSeg(x, z, pts[p2][0], pts[p2][1], pts[p2 + 1][0], pts[p2 + 1][1]) < (rd.w || ROAD_W2) / 2 + 1.2) { bad = true; break; }
        }
        if (bad) break;
      }
      if (!bad && campus === 'ml_south') {
        if (Math.hypot(x - 3.2, z + 6.2) < 11.6) bad = true;
        if (!bad && Math.hypot(x - SOUTH_GATE.x, z - SOUTH_GATE.z + 2.2) < SOUTH_GATE.r + 1.5) bad = true;
        if (!bad && pointInPoly(x, z, LAKE_XIHU)) bad = true;
        if (!bad && Math.abs(x - POND_SE.x) < POND_SE.rx + 1 && Math.abs(z - POND_SE.z) < POND_SE.rz + 1) bad = true;
        if (!bad && Math.abs(x - 59) < 10 && Math.abs(z + 28.2) < 8) bad = true;
      }
      if (bad) continue;
      spots.push({ x: x, z: z, s: 0.85 + rnd() * 0.5, ci: Math.floor(rnd() * PAL.treeLeaf.length), cr: rnd() * 3 });
    }
    /* 两个 InstancedMesh 承载全部树木（2 次 draw call） */
    var n = spots.length;
    if (!n) return 0;
    var trunkGeo = new THREE.CylinderGeometry(0.14, 0.2, 1.1, 6);
    var crownGeo = new THREE.DodecahedronGeometry(1, 0);
    var trunks = new THREE.InstancedMesh(trunkGeo, mat(PAL.treeTrunk), n);
    var crowns = new THREE.InstancedMesh(crownGeo, mat('#4caf6d'), n);
    var dummy = new THREE.Object3D(), col = new THREE.Color();
    for (var k = 0; k < n; k++) {
      var sp = spots[k];
      dummy.position.set(sp.x, 0.55 * sp.s, sp.z);
      dummy.rotation.set(0, sp.cr, 0);
      dummy.scale.setScalar(sp.s);
      dummy.updateMatrix(); trunks.setMatrixAt(k, dummy.matrix);
      dummy.position.set(sp.x, 1.7 * sp.s, sp.z);
      dummy.scale.setScalar(sp.s * (0.95 + (sp.ci % 3) * 0.12));
      dummy.updateMatrix(); crowns.setMatrixAt(k, dummy.matrix);
      col.set(PAL.treeLeaf[sp.ci]); crowns.setColorAt(k, col);
    }
    trunks.instanceMatrix.needsUpdate = true;
    crowns.instanceMatrix.needsUpdate = true;
    if (crowns.instanceColor) crowns.instanceColor.needsUpdate = true;
    crowns.castShadow = !LOWEND; crowns.receiveShadow = !LOWEND;
    world.add(trunks); world.add(crowns);
    return n;
  }
  function distToSeg(px, pz, ax, az, bx, bz) {
    var dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
    if (L2 < 1e-6) return Math.hypot(px - ax, pz - az);
    var t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / L2));
    return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
  }
  function pointInPoly(x, z, poly) {
    var inside = false;
    for (var i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      var xi = poly[i][0], zi = poly[i][1], xj = poly[j][0], zj = poly[j][1];
      if (((zi > z) !== (zj > z)) && (x < (xj - xi) * (z - zi) / (zj - zi) + xi)) inside = !inside;
    }
    return inside;
  }
  function buildGround(bbox) {
    var pad = 14;
    var w = bbox.maxX - bbox.minX + pad * 2, d = bbox.maxZ - bbox.minZ + pad * 2;
    var cx = (bbox.minX + bbox.maxX) / 2, cz = (bbox.minZ + bbox.maxZ) / 2;
    fxBBox = bbox; fxRadius = Math.max(w, d) / 2;
    /* V18 方案 A：侧壁向背景色靠拢，取消硬棱边。 */
    var slabColor = new THREE.Color(PAL.grassDeep).lerp(new THREE.Color(theme.bg), 0.68);
    var slabMat = mat(slabColor, { metalness: 0.58, roughness: 0.48 }); slabMat.userData.role = 'slab';
    var slab = new THREE.Mesh(new THREE.BoxGeometry(w, 1.0, d), slabMat);
    slab.position.set(cx, -0.5, cz); slab.receiveShadow = true; slab.castShadow = true;
    world.add(slab);
    var base = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat(PAL.grass, { metalness: 0.55, roughness: 0.45 }));
    base.rotation.x = -Math.PI / 2; base.position.set(cx, 0.0, cz); base.receiveShadow = true;
    groundMaterial = base.material; groundMaterial.userData.weatherKind = 'ground';
    world.add(base);
    /* 全息网格 overlay：35% 边缘羽化。 */
    gridMat = makeGridMaterial();
    gridMat.uniforms.uCenter.value.set(cx, cz); gridMat.uniforms.uRadius.value = fxRadius;
    var grid = new THREE.Mesh(new THREE.PlaneGeometry(w, d), gridMat);
    grid.rotation.x = -Math.PI / 2; grid.position.set(cx, 0.04, cz); grid.renderOrder = 1;
    world.add(grid);
    /* 四条竖放 additive 渐变光带替代 LineSegments 硬棱边。 */
    var glowCanvas = document.createElement('canvas'); glowCanvas.width = 16; glowCanvas.height = 128;
    var gx = glowCanvas.getContext('2d'), grad = gx.createLinearGradient(0, 0, 0, 128);
    grad.addColorStop(0, 'rgba(255,255,255,0)'); grad.addColorStop(0.42, 'rgba(255,255,255,0.72)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
    gx.fillStyle = grad; gx.fillRect(0, 0, 16, 128);
    var glowTex = new THREE.CanvasTexture(glowCanvas);
    gridRimMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(theme.edge), map: glowTex, transparent: true, opacity: 0.58, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, toneMapped: false });
    var sides = [
      { pw: w, x: cx, z: cz - d / 2, ry: 0 }, { pw: w, x: cx, z: cz + d / 2, ry: Math.PI },
      { pw: d, x: cx - w / 2, z: cz, ry: Math.PI / 2 }, { pw: d, x: cx + w / 2, z: cz, ry: -Math.PI / 2 }
    ];
    sides.forEach(function (s) {
      var band = new THREE.Mesh(new THREE.PlaneGeometry(s.pw, 1.8), gridRimMat);
      band.position.set(s.x, -0.52, s.z); band.rotation.y = s.ry; band.renderOrder = 2; world.add(band);
    });
    buildParticles(bbox);
    buildScan(bbox);
  }

  /* ================= 图层根节点 ================= */
  var activeRoads = [];   /* 当前校区路网（树木避让 / 交通视图共用） */
  var bikeGeo = null, sunTarget = null;

  /* ================= 挂载 ================= */
  function mount(el) {
    if (mounted) return true;
    if (!el) return false;
    host = el; mounted = true;
    LOWEND = (navigator.hardwareConcurrency || 8) <= 4 || (navigator.deviceMemory || 8) <= 4;
    try { REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}
    gmap5 = makeGradient5();
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(host.clientWidth || 640, host.clientHeight || 480);
      if (!LOWEND) { renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; }
      renderer.outputEncoding = THREE.sRGBEncoding;
      /* 非低配走 HDR 辉光管线：场景线性渲染到靶，ACES 在合成 pass 完成 */
      renderer.toneMapping = LOWEND ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping;
      renderer.toneMappingExposure = fx.exposure;
      renderer.setClearColor(theme.bg);
      host.appendChild(renderer.domElement);
    } catch (e) {
      mounted = false;
      host.innerHTML = '<div class="map-placeholder"><h3>3D 初始化失败</h3><p>' + esc(e && e.message ? e.message : String(e)) + '</p><p>列表与网络数据不受影响</p></div>';
      return false;
    }
    scene = new THREE.Scene();
    scene.fog = new THREE.Fog(theme.fog, 160, 470);
    buildSky();
    world = new THREE.Group();
    layerRoot = new THREE.Group();
    lifeLayer = new THREE.Group(); wifiLayer = new THREE.Group(); teacherLayer = new THREE.Group(); pinLayer = new THREE.Group();
    warningLayer = new THREE.Group(); warningLayer.visible = false;
    layerRoot.add(lifeLayer); layerRoot.add(wifiLayer); layerRoot.add(teacherLayer); layerRoot.add(pinLayer); layerRoot.add(warningLayer);
    scene.add(world); scene.add(layerRoot);

    camera = new THREE.PerspectiveCamera(38, (host.clientWidth || 640) / (host.clientHeight || 480), 0.5, 2400);
    camera.position.set(58, 78, 108);
    controls = new THREE.OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true; controls.dampingFactor = 0.07;
    controls.minPolarAngle = THREE.MathUtils.degToRad(18);
    controls.maxPolarAngle = THREE.MathUtils.degToRad(72);
    controls.minDistance = 16; controls.maxDistance = 380;
    controls.target.set(0, 0, 0);

    /* 灯光：冷白主光 + 电蓝轮廓光 + 青天补光 + 青/品红点光（戏剧色彩） */
    key.hemi.position.set(0, 60, 0);
    scene.add(key.hemi);
    key.sun.position.set(-55, 95, 55);
    key.sun.castShadow = !LOWEND;
    if (!LOWEND) {
      key.sun.shadow.mapSize.set(2048, 2048);
      key.sun.shadow.bias = -0.0004;
      key.sun.shadow.camera.near = 20; key.sun.shadow.camera.far = 380;
    }
    sunTarget = new THREE.Object3D();
    scene.add(sunTarget);
    key.sun.target = sunTarget;
    scene.add(key.sun);
    key.rim.position.set(70, 48, -80); scene.add(key.rim);
    syncSunDisc();
    key.pt.position.set(0, 30, 0); scene.add(key.pt);
    key.pt2.position.set(-46, 22, 40); scene.add(key.pt2);

    /* 悬停信息卡样式（一次性注入，样式跟随应用卡片语言） */
    if (!document.getElementById('twinHoverCardStyle')) {
      var st = document.createElement('style');
      st.id = 'twinHoverCardStyle';
      st.textContent = '.twin-hover-card{position:absolute;z-index:31;pointer-events:none;background:var(--card-solid,#fff);' +
        'border:2px solid #2B2B2B;border-radius:12px;box-shadow:3px 4px 0 rgba(43,43,43,.18);padding:8px 12px;font-size:12.5px;' +
        'min-width:160px;display:none;color:#2B2B2B}' +
        '.twin-hover-card b{font-size:13.5px}' +
        '.twin-hover-card .hc-row{display:flex;justify-content:space-between;gap:12px;color:#4a4a4a;margin-top:3px;font-variant-numeric:tabular-nums}' +
        '.twin-hover-card .hc-dot{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:4px;vertical-align:middle}';
      document.head.appendChild(st);
    }
    hoverCard = document.createElement('div');
    hoverCard.className = 'twin-hover-card';
    host.appendChild(hoverCard);

    initBloom();
    injectTechCSS();
    buildCampus();
    applyTheme(themeName);
    applyFx();
    buildDock();
    window.addEventListener('resize', onResize);
    if (window.ResizeObserver) {
      hostResizeObserver = new ResizeObserver(function () { if (mounted && !disposed) onResize(); });
      hostResizeObserver.observe(host);
    }
    bindInput();
    updateStats();
    return true;
  }
  /* 悬停信息卡：类型/层数/人数/状态 */
  var KIND_NAME = { canteen: '食堂', express: '快递驿站', dorm: '宿舍', teaching: '教学楼', academic: '学院', admin: '行政办公', library: '图书馆', gym: '体育场馆', stadium: '运动场', auditorium: '礼堂', gate: '校门', scenic: '景观', hospital: '医疗' };
  function showHoverCard(b, ev) {
    if (!hoverCard) return;
    hoverCard.style.display = 'block';
    var r = host.getBoundingClientRect();
    var x = ev.clientX - r.left + 16, y = ev.clientY - r.top + 14;
    x = Math.max(6, Math.min(x, r.width - 195));
    y = Math.max(6, Math.min(y, r.height - 96));
    hoverCard.style.left = x + 'px';
    hoverCard.style.top = y + 'px';
    if (hoverCard._b !== b) {
      hoverCard._b = b;
      var lv = b.color === 'green' ? ['#31c964', '畅通'] : b.color === 'yellow' ? ['#ffb020', '较拥挤'] : ['#ff4757', '拥挤'];
      var typeName = (b.sp && b.sp.type) || KIND_NAME[b.kind] || '点位';
      hoverCard.innerHTML = '<b>' + esc(b.name) + '</b>' +
        '<div class="hc-row"><span>' + esc(typeName) + ' · ' + (b.def.fl || 1) + ' 层</span><span><i class="hc-dot" style="background:' + lv[0] + '"></i>' + lv[1] + '</span></div>' +
        '<div class="hc-row"><span>🔥 当前约 ' + (b.crowd || 0) + ' 人</span><span>单击飞入 · 长按详情</span></div>';
    }
  }
  function hideHoverCard() {
    if (hoverCard) { hoverCard.style.display = 'none'; hoverCard._b = null; }
  }

  /* ================= 校区装配 ================= */
  function spotList(c) {
    var list = (window.NetworkData.spotsOf(c) || []).slice();
    /* 图书馆：麦庐园地标（720 全景确认），数据层暂未收录，孪生侧合成点位 */
    if (c === 'ml_south') {
      list.push({ id: 'ml_tsg', name: '图书馆', type: '教学楼', tags: ['图书馆', '自习'], lng: 115.81655, lat: 28.72883, virtual: true });
    }
    return list;
  }
  /* ================= 枫林 V08：Blender GLB 加载与装配 ================= */
  function setModelStatus(status, message) {
    modelInfo.status = status;
    modelInfo.error = status === 'error' ? String(message || '未知错误') : null;
    if (!host) return;
    if (status === 'loaded' || status === 'procedural' || status === 'idle') {
      if (modelStatusEl) { modelStatusEl.hidden = true; modelStatusEl.style.display = 'none'; }
      return;
    }
    if (!modelStatusEl) {
      modelStatusEl = document.createElement('div');
      modelStatusEl.className = 'twin-model-status';
      modelStatusEl.setAttribute('role', 'status');
      modelStatusEl.setAttribute('aria-live', 'polite');
      modelStatusEl.style.cssText = 'position:absolute;inset:0;z-index:29;display:flex;align-items:center;justify-content:center;pointer-events:none;background:rgba(4,15,38,.28);backdrop-filter:blur(2px);';
      host.appendChild(modelStatusEl);
    }
    modelStatusEl.hidden = false;
    modelStatusEl.style.display = 'flex';
    modelStatusEl.textContent = '';
    var card = document.createElement('div');
    card.style.cssText = 'max-width:82%;padding:18px 22px;border:1px solid rgba(86,220,255,.55);border-radius:14px;background:rgba(6,22,48,.94);color:#dff3ff;text-align:center;box-shadow:0 12px 36px rgba(0,0,0,.35);font-size:14px;line-height:1.8;pointer-events:auto;';
    var text = document.createElement('div');
    text.textContent = status === 'error' ? '枫林模型加载失败：' + modelInfo.error : (message || '正在加载枫林精细模型…');
    card.appendChild(text);
    if (status === 'error') {
      var retry = document.createElement('button');
      retry.type = 'button'; retry.textContent = '重试加载';
      retry.style.cssText = 'margin-top:10px;padding:7px 18px;border:1px solid #37e6ff;border-radius:8px;background:#123f70;color:#eafcff;cursor:pointer;';
      retry.addEventListener('click', function () {
        if (campus === 'fenglin' && modelInfo.status === 'error' && mounted && !disposed) buildCampus();
      });
      card.appendChild(document.createElement('br')); card.appendChild(retry);
    }
    modelStatusEl.appendChild(card);
  }
  function disposeModelTree(root) {
    if (!root) return;
    var geometries = {}, materials = {}, textures = {};
    root.traverse(function (o) {
      if (o.geometry && o.geometry.uuid) geometries[o.geometry.uuid] = o.geometry;
      var ms = Array.isArray(o.material) ? o.material : [o.material];
      ms.forEach(function (m) {
        if (!m) return;
        if (m.uuid) materials[m.uuid] = m;
        ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap', 'alphaMap'].forEach(function (slot) {
          var t = m[slot]; if (t && t.uuid) textures[t.uuid] = t;
        });
      });
    });
    Object.keys(textures).forEach(function (k) { textures[k].dispose(); });
    Object.keys(materials).forEach(function (k) { materials[k].dispose(); });
    Object.keys(geometries).forEach(function (k) { geometries[k].dispose(); });
    if (root.parent) root.parent.remove(root);
  }
  function modelError(error) {
    if (error && error.message) return error.message;
    if (error && error.target && error.target.status) return 'HTTP ' + error.target.status;
    return String(error || '未知错误');
  }
  function buildFenglinCampus() {
    var seq = campusLoadSeq, c = campus, fd = window.FenglinData;
    activeRoads = fd && fd.roads ? fd.roads : [];
    roadGraph = buildRoadGraph(activeRoads.filter(function (r) { return !r.path; }));
    responseRoadGraph = buildRoadGraph(activeRoads);
    modelInfo = { status: 'loading', error: null, meshCount: 0, triangleCount: 0, buildingIds: [], bytes: fd ? fd.modelBytes || 0 : 0 };
    setModelStatus('loading', '正在加载枫林 Blender 精细模型…');
    if (!fd || !fd.modelUrl || !THREE.GLTFLoader) {
      setModelStatus('error', !fd ? '缺少 js/fenglin-data.js 校区数据' : '缺少本地 GLTFLoader');
      return;
    }
    var loader = new THREE.GLTFLoader();
    loader.load(fd.modelUrl, function (gltf) {
      if (seq !== campusLoadSeq || c !== campus || !mounted || disposed) {
        disposeModelTree(gltf && gltf.scene);
        return;
      }
      try {
        assembleFenglinModel(gltf.scene);
        finishCampusBuild();
        applyTheme(themeName); applyFx();
        setModelStatus('loaded', '');
        sync(tickMinute());
      } catch (error) {
        try { console.error('[fenglin] model assembly failed:', error); } catch (e) {}
        if (gltf.scene && !gltf.scene.parent) disposeModelTree(gltf.scene);
        clearWorld();
        setModelStatus('error', modelError(error));
      }
    }, function (progress) {
      if (seq !== campusLoadSeq || c !== campus || disposed) return;
      if (progress && progress.total) {
        modelInfo.bytes = progress.total;
        setModelStatus('loading', '正在加载枫林 Blender 精细模型 · ' + Math.min(100, Math.round(progress.loaded / progress.total * 100)) + '%');
      }
    }, function (error) {
      if (seq !== campusLoadSeq || c !== campus || disposed) return;
      try { console.error('[fenglin] model load failed:', error); } catch (e) {}
      setModelStatus('error', modelError(error));
    });
  }
  function assembleFenglinModel(gltfScene) {
    var fd = window.FenglinData, root = gltfScene;
    if (!fd || !root) throw new Error('模型或校区数据为空');
    var meshes = [], groups = {}, validIds = {};
    fd.spots.forEach(function (sp) { validIds[sp.modelId] = true; });
    root.traverse(function (o) {
      if (!o.isMesh || !o.geometry) return;
      meshes.push(o);
      var id = o.userData && o.userData.building_id;
      if (id && !validIds[id]) throw new Error('模型包含未登记的建筑 ID：' + id);
      var ms = Array.isArray(o.material) ? o.material : [o.material];
      ms.forEach(function (m) { if (m) { m.userData = m.userData || {}; m.userData.role = 'gltf'; } });
    });
    if (!meshes.length) throw new Error('GLB 中没有可渲染网格');
    fd.spots.forEach(function (sp) {
      var group = new THREE.Group();
      group.name = sp.id; group.userData.spotId = sp.id; group.userData.building_id = sp.modelId;
      groups[sp.modelId] = group; root.add(group);
    });
    root.name = 'FenglinV08'; root.scale.setScalar(S); world.add(root);
    root.updateMatrixWorld(true);
    var triangles = 0;
    meshes.forEach(function (o) {
      var g = o.geometry;
      triangles += Math.floor((g.index ? g.index.count : (g.attributes.position ? g.attributes.position.count : 0)) / 3);
      var id = o.userData && o.userData.building_id;
      if (!id) { o.receiveShadow = !LOWEND; return; }
      groups[id].attach(o); /* 保持 GLTF 转换后的世界变换，不用 Three.js 重建楼体。 */
      o.castShadow = !LOWEND; o.receiveShadow = !LOWEND;
      var cache = groups[id].userData.materialCache || (groups[id].userData.materialCache = {});
      function cloned(m) {
        if (!m) return m;
        if (!cache[m.uuid]) {
          var copy = m.clone(); copy.userData = copy.userData || {}; copy.userData.role = 'gltf';
          cache[m.uuid] = copy;
        }
        return cache[m.uuid];
      }
      o.material = Array.isArray(o.material) ? o.material.map(cloned) : cloned(o.material);
    });
    scene.updateMatrixWorld(true);
    fd.spots.forEach(function (sp) {
      var group = groups[sp.modelId], box = new THREE.Box3().setFromObject(group);
      if (box.isEmpty()) throw new Error('建筑没有有效几何：' + sp.modelId);
      var center = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
      var kind = kindOf(sp), def = { w: size.x, d: size.z, h: size.y, fl: sp.floors || 1, rot: 0, style: 'gltf' };
      var pick = [];
      group.traverse(function (o) { if (o.isMesh) pick.push(o); });
      var b = {
        spotId: sp.id, sp: sp, name: sp.name, kind: kind, def: def, v: { pick: pick },
        footprints: sp.geometryKind === 'building' ? (sp.footprints || []) : [],
        treeFootprints: sp.footprints || [],
        group: group, x: center.x, z: center.z, topY: box.max.y,
        crowd: 0, color: 'green', windows: null, mats: [], dim: 1, targetDim: 1,
        phase: (K.hashSeed(sp.id) % 628) / 100, pick: pick, inWorld: true
      };
      var cache = group.userData.materialCache || {};
      Object.keys(cache).forEach(function (k) { b.mats.push(cache[k]); });
      var major = def.w >= 6;
      b.flag = makeFlag(); b.flag.position.set(b.x + def.w * 0.22, b.topY - 0.3, b.z - def.d * 0.15); scene.add(b.flag);
      b.label = makeLabel(sp.name, !major); b.label.position.set(b.x, b.topY + (kind === 'scenic' ? 2.6 : 2.8), b.z); scene.add(b.label);
      if (kind !== 'scenic') {
        var pin = makePin(accentOf(kind)); pin.position.set(b.x, b.topY + 5.4, b.z);
        pin.userData.baseY = b.topY + 5.4; pin.userData.phase = (K.hashSeed(sp.id) % 628) / 100;
        pinLayer.add(pin); b.pin = pin;
      }
      buildings.push(b);
    });
    modelInfo.meshCount = meshes.length; modelInfo.triangleCount = triangles;
    modelInfo.buildingIds = fd.spots.map(function (sp) { return sp.modelId; });
    modelInfo.bytes = fd.modelBytes || modelInfo.bytes;
    /* 与原四校区共用全息底盘；GLB仅承载Blender建筑及场地，避免双重地面。 */
    var bbox = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
    function includeEnvironmentPoint(x, z) {
      bbox.minX = Math.min(bbox.minX, x); bbox.maxX = Math.max(bbox.maxX, x);
      bbox.minZ = Math.min(bbox.minZ, z); bbox.maxZ = Math.max(bbox.maxZ, z);
    }
    buildings.forEach(function (b) {
      includeEnvironmentPoint(b.x - b.def.w / 2, b.z - b.def.d / 2);
      includeEnvironmentPoint(b.x + b.def.w / 2, b.z + b.def.d / 2);
    });
    activeRoads.forEach(function (rd) {
      (rd.pts || []).forEach(function (p) { includeEnvironmentPoint(p[0], p[1]); });
    });
    if (!isFinite(bbox.minX) || bbox.maxX <= bbox.minX || bbox.maxZ <= bbox.minZ) throw new Error('枫林环境范围无效');
    buildGround(bbox);
    buildRoads(activeRoads);
    modelInfo.treeInstances = buildTrees(bbox, LOWEND ? 40 : 120) || 0;
    modelInfo.groundStyle = 'shared-holographic-grid';
    modelInfo.groundBounds = bbox;
    world.traverse(function (o) {
      if (o.isInstancedMesh && o.geometry && o.geometry.type === 'DodecahedronGeometry' && o.material) o.material.userData.weatherKind = 'tree';
    });
  }

  function clearWorld() {
    clearResponse(true);
    clearWarnings();
    clearWifiHeatmap();
    clearHighlightRing();
    disposeWeather();
    netTransition = null; wifiCameraRestore = null;
    var disposeRec = function (root) {
      root.traverse(function (o) {
        if (o.geometry) o.geometry.dispose();
        var ms = Array.isArray(o.material) ? o.material : [o.material];
        ms.forEach(function (m) {
          if (!m) return;
          if (m.map && m.map !== _particleTex) m.map.dispose();
          if (m.gradientMap && m.gradientMap !== gmap5) m.gradientMap.dispose();
          m.dispose();
        });
      });
      scene.remove(root);
    };
    buildings.forEach(function (b) {
      /* GLB 建筑组是 world 的子级，统一随 world 释放，避免几何/材质重复 dispose。 */
      if (!b.inWorld) disposeRec(b.group);
      if (b.flag) disposeRec(b.flag);
      if (b.label) { if (b.label.material.map) b.label.material.map.dispose(); b.label.material.dispose(); scene.remove(b.label); }
    });
    buildings = [];
    waterObjs.forEach(function (w) { if (w.dispose) w.dispose(); });
    waterObjs.length = 0;
    if (world) disposeRec(world);
    gridMat = null; gridRimMat = null; groundMaterial = null; particles = null; particleData = null; scanRings = []; scanData = null;
    if (lifeLayer) disposeRec(lifeLayer);
    if (wifiLayer) disposeRec(wifiLayer);
    if (teacherLayer) disposeRec(teacherLayer);
    world = new THREE.Group();
    lifeLayer = new THREE.Group(); wifiLayer = new THREE.Group(); teacherLayer = new THREE.Group(); pinLayer = new THREE.Group();
    scene.add(world);
    layerRoot.add(lifeLayer); layerRoot.add(wifiLayer); layerRoot.add(teacherLayer); layerRoot.add(pinLayer);
    if (trafficObjs) { disposeRec(trafficObjs.group); trafficObjs = null; }
    if (wifiObjs) { wifiObjs = null; }
    if (teacherObjs) { teacherObjs = null; }
    if (emergencyObjs) { emergencyObjs = null; }
    if (flowObjs) { disposeRec(flowObjs.group); flowObjs = null; }
    if (trafficDotObjs) { disposeRec(trafficDotObjs); trafficDotObjs = null; }
  }
  function buildCampus() {
    clearWorld();
    ++campusLoadSeq; /* 使上一校区尚未完成的 GLB 回调立即失效。 */
    proj.o = originOf(campus);
    if (campus === 'fenglin') { buildFenglinCampus(); return; }
    modelInfo = { status: 'procedural', error: null, meshCount: 0, triangleCount: 0, buildingIds: [], bytes: 0 };
    setModelStatus('procedural', '');
    buildProceduralCampus();
  }
  function buildProceduralCampus() {
    var space = campusSpace(campus);
    /* 路网与校区严格对应：南区画板只画南路网，北区只画北路网（修复道路超出画板） */
    activeRoads = space === 'ml' ? (campus === 'ml_south' ? ROADS_ML : ROADS_MLN) : null;
    /* 1) 建筑落位（真实坐标） */
    var list = spotList(campus);
    var bbox = { minX: 1e9, maxX: -1e9, minZ: 1e9, maxZ: -1e9 };
    list.forEach(function (sp) {
      var w = toWorld(sp.lng, sp.lat);
      var def = defOf(sp);
      if (def.dx) w.x += def.dx;   /* 手工足迹微调（锚点不变，避免压广场/道路） */
      if (def.dz) w.z += def.dz;
      var kind = kindOf(sp);
      var v = { r: K.mulberry32(K.hashSeed(sp.id)), pick: [] };
      var g = new THREE.Group();
      def._kind = kind;
      var builder = OV_BUILDERS[def.style] || buildSimple;
      var res = builder(g, def, v);
      /* 类型点缀色带（体育/景观/门/快递除外）：高饱和识别条 */
      if (['stadium', 'scenic', 'gate', 'express'].indexOf(def.style) < 0) {
        var bandY = (kind === 'library') ? (def.h - 0.1) : (def.h - 0.15);
        var bandMat = mat(accentOf(kind), { emissive: new THREE.Color(accentOf(kind)), emissiveIntensity: 0.9, roughness: 0.3, metalness: 0.2 });
        bandMat.userData.role = 'band';
        var band = new THREE.Mesh(new THREE.BoxGeometry(def.w + 0.52, 0.42, def.d + 0.52), bandMat);
        band.position.set(0, bandY, 0);
        band.castShadow = true; band.receiveShadow = true;
        g.add(band);
        v.pick.push(band);
      }
      g.position.set(w.x, 0, w.z);
      if (def.rot) g.rotation.y = def.rot;
      g.traverse(function (o) { if (o.isMesh) { o.castShadow = !LOWEND; o.receiveShadow = !LOWEND; } });
      world.add(g);
      var b = {
        spotId: sp.id, sp: sp, name: sp.name, kind: kind, def: def, v: v,
        group: g, x: w.x, z: w.z, topY: (res && res.topY) || def.h,
        crowd: 0, color: 'green', windows: v.windows || null, mats: [],
        dim: 1, targetDim: 1, phase: (K.hashSeed(sp.id) % 628) / 100, pick: v.pick
      };
      g.traverse(function (o) { if (o.isMesh && o.material && b.mats.indexOf(o.material) === -1) b.mats.push(o.material); });
      addTechEdges(g, b);   /* 科技风发光描边（加色混合，吃辉光） */
      /* 状态旗帜 + 标签（小体量建筑用小标签） */
      var major = def.w >= 6;
      b.flag = makeFlag();
      b.flag.position.set(b.x + def.w * 0.22, b.topY - 0.3, b.z - def.d * 0.15);
      scene.add(b.flag);
      b.label = makeLabel(sp.name, !major);
      b.label.position.set(b.x, b.topY + (kind === 'scenic' ? 2.6 : 2.8), b.z);
      scene.add(b.label);
      /* POI 图钉 */
      if (kind !== 'scenic') {
        var pin = makePin(accentOf(kind));
        pin.position.set(b.x, b.topY + 5.4, b.z);
        pin.userData.baseY = b.topY + 5.4;
        pin.userData.phase = (K.hashSeed(sp.id) % 628) / 100;
        pinLayer.add(pin);
        b.pin = pin;
      }
      buildings.push(b);
      bbox.minX = Math.min(bbox.minX, w.x - def.w / 2); bbox.maxX = Math.max(bbox.maxX, w.x + def.w / 2);
      bbox.minZ = Math.min(bbox.minZ, w.z - def.d / 2); bbox.maxZ = Math.max(bbox.maxZ, w.z + def.d / 2);
    });
    /* 1.5) 通用校区（蛟桥等）：按建筑 bbox 生成环路+十字路，保证全部落在画板内 */
    if (!activeRoads) {
      var ix = bbox.minX + 6, ax = bbox.maxX - 6, iz = bbox.minZ + 6, az = bbox.maxZ - 6;
      var mx2 = (bbox.minX + bbox.maxX) / 2, mz2 = (bbox.minZ + bbox.maxZ) / 2;
      activeRoads = [
        { w: ROAD_W, pts: [[ix, iz], [ax, iz], [ax, az], [ix, az], [ix, iz]] },
        { w: ROAD_W2, pts: [[mx2, iz], [mx2, az]] },
        { w: ROAD_W2, pts: [[ix, mz2], [ax, mz2]] }
      ];
    }
    /* 1.6) 画板 bbox 纳入道路 / 水体 / 广场，杜绝任何元素出界 */
    function bbPush(x, z) {
      bbox.minX = Math.min(bbox.minX, x); bbox.maxX = Math.max(bbox.maxX, x);
      bbox.minZ = Math.min(bbox.minZ, z); bbox.maxZ = Math.max(bbox.maxZ, z);
    }
    activeRoads.forEach(function (rd) {
      var pts = rd.ring ? ringPts(rd.ring.cx, rd.ring.cz, rd.ring.r, 12) : rd.pts;
      pts.forEach(function (q) { bbPush(q[0], q[1]); });
    });
    if (campus === 'ml_south') {
      LAKE_XIHU.forEach(function (q) { bbPush(q[0], q[1]); });
      bbPush(POND_SE.x + POND_SE.rx, POND_SE.z + POND_SE.rz);
      bbPush(POND_SE.x - POND_SE.rx, POND_SE.z - POND_SE.rz);
      bbPush(3.2 - 10.4, -6.2 - 10.4); bbPush(3.2 + 10.4, -6.2 + 10.4);
      bbPush(SOUTH_GATE.x + SOUTH_GATE.r, SOUTH_GATE.z - 2.2 + SOUTH_GATE.r);
      bbPush(SOUTH_GATE.x - SOUTH_GATE.r, SOUTH_GATE.z - 2.2 - SOUTH_GATE.r);
    }
    /* 2) 基底：地形 / 路网 / 广场 / 水体 / 绿化 */
    roadGraph = buildRoadGraph(activeRoads.filter(function (r) { return !r.path; }));
    responseRoadGraph = buildRoadGraph(activeRoads);
    buildGround(bbox);
    buildRoads(activeRoads);
    if (campus === 'ml_south') { buildPlazas(); buildWaterShapes(); }
    buildTrees(bbox, LOWEND ? 40 : 120);
    world.traverse(function (o) {
      if (o.isInstancedMesh && o.geometry && o.geometry.type === 'DodecahedronGeometry' && o.material) o.material.userData.weatherKind = 'tree';
    });
    finishCampusBuild();
  }
  /* 五校区共用业务图层、相机、天气及全息底盘；枫林楼体仍只来自Blender。 */
  function finishCampusBuild() {
    /* 3) 生活图层：拥挤度光环（食堂/快递） */
    buildings.forEach(function (b) {
      if (b.kind !== 'canteen' && b.kind !== 'express') return;
      var ring = new THREE.Mesh(new THREE.TorusGeometry(Math.max(b.def.w, b.def.d) * 0.62, 0.1, 6, 40), mat(PAL.warn, { transparent: true, opacity: 0.55, emissive: new THREE.Color(PAL.warn), emissiveIntensity: 0.12 }));
      ring.rotation.x = Math.PI / 2; ring.position.set(b.x, 0.12, b.z);
      ring.userData.buildingId = b.spotId;
      lifeLayer.add(ring);
    });
    /* 4) 教师图层：学院/行政楼门口光点 */
    var dotG = new THREE.SphereGeometry(0.16, 8, 6);
    var dotOn = mat('#83ba86', { emissive: new THREE.Color('#477e58'), emissiveIntensity: 0.3 });
    var dotOff = mat('#aab5ab');
    buildings.forEach(function (b) {
      if (['teaching', 'academic', 'admin', 'library'].indexOf(b.kind) < 0) return;
      for (var i = 0; i < 4; i++) {
        var d2 = new THREE.Mesh(dotG, i % 3 === 0 ? dotOff : dotOn);
        d2.position.set(b.x - 1.6 + i * 1.05, 0.35 + (i % 2) * 0.14, b.z + b.def.d / 2 + 1.1 + (i % 2) * 0.5);
        d2.userData.buildingId = b.spotId;
        teacherLayer.add(d2);
      }
    });
    /* 5) 校园网图层：楼顶柔光云团（Shader billboard，低端机为静态色环） */
    buildings.forEach(function (b) {
      if (LOWEND) {
        var ring2 = new THREE.Mesh(new THREE.RingGeometry(1.6, 2.6, 24), new THREE.MeshBasicMaterial({ color: 0x8fd0d4, transparent: true, opacity: 0.5, side: THREE.DoubleSide }));
        ring2.rotation.x = -Math.PI / 2; ring2.position.set(b.x, b.topY + 0.6, b.z);
        ring2.userData.buildingId = b.spotId;
        wifiLayer.add(ring2);
        return;
      }
      var sm = makeWifiShader();
      var sz = Math.max(4.5, Math.max(b.def.w, b.def.d) * 1.25);
      var cloud = new THREE.Mesh(new THREE.PlaneGeometry(sz, sz), sm);
      cloud.position.set(b.x, b.topY + 3.2, b.z);
      cloud.userData.buildingId = b.spotId;
      cloud.userData.mat = sm;
      wifiLayer.add(cloud);
    });
    /* 6) 相机适配校区范围 */
    fitOverview(true);
    applyMode(netView === 'none' ? 'none' : netView, true);
    buildWeather();
    updateWeather(0, performance.now());
    updateStats();
  }
  function makeWifiShader() {
    return new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      uniforms: { uTime: { value: 0 }, uIntensity: { value: 0.5 }, uAlphaScale: { value: 1 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader: [
        'varying vec2 vUv; uniform float uTime; uniform float uIntensity; uniform float uAlphaScale;',
        'void main(){',
        '  vec2 p=(vUv-0.5)*2.0; float r=length(p);',
        '  float noise=0.84+0.16*sin((p.x*7.0+p.y*5.0)+uTime*1.1);',
        '  float edge=smoothstep(1.0,0.06,r);',
        '  float core=smoothstep(0.85,0.0,r);',
        '  float alpha=edge*noise*(0.08+0.24*uIntensity);',
        '  vec3 low=vec3(0.05,0.48,1.0); vec3 high=vec3(1.0,0.20,0.08);',
        '  vec3 color=mix(low,high,clamp(uIntensity*0.8+core*0.12,0.0,1.0));',
        '  gl_FragColor=vec4(color,alpha*uAlphaScale);',
        '}'
      ].join('\n')
    });
  }

  /* ================= 相机导演 ================= */
  function fitOverview(instant, onDone) {
    var bb = currentBBox();
    var cx = (bb.minX + bb.maxX) / 2, cz = (bb.minZ + bb.maxZ) / 2;
    var spanX = bb.maxX - bb.minX, spanZ = bb.maxZ - bb.minZ;
    var span = Math.max(spanX, spanZ);
    var dist = Math.max(52, span * 1.14);
    var pos = new THREE.Vector3(cx + dist * 0.42, dist * 0.78, cz + dist * 0.92);
    var tgt = new THREE.Vector3(cx, 0, cz);
    weatherFogNear = dist * 1.05; weatherFogFar = dist * 2.9;
    if (scene.fog) { scene.fog.near = weatherFogNear / (1 + weather.rain * 0.4); scene.fog.far = weatherFogFar / (1 + weather.rain * 0.4); }
    if (instant) { camera.position.copy(pos); controls.target.copy(tgt); controls.update(); return; }
    flyTo(pos, tgt, REDUCED ? 1 : 900, onDone || null);
    /* 阴影相机跟随校区 */
    if (!LOWEND) {
      var sc = key.sun.shadow.camera;
      sc.left = -span * 0.85; sc.right = span * 0.85; sc.top = span * 0.85; sc.bottom = -span * 0.85;
      sc.updateProjectionMatrix();
    }
    key.sun.position.set(cx - 55, 95, cz + 55);
    sunTarget.position.set(cx, 0, cz);
    key.rim.position.set(cx + 70, 48, cz - 80);
    key.pt.position.set(cx, 30, cz);
    key.pt2.position.set(cx - 46, 22, cz + 40);
    syncSunDisc();
  }
  function currentBBox() {
    var bb = { minX: 1e9, maxX: -1e9, minZ: 1e9, maxZ: -1e9 };
    buildings.forEach(function (b) {
      bb.minX = Math.min(bb.minX, b.x - b.def.w / 2); bb.maxX = Math.max(bb.maxX, b.x + b.def.w / 2);
      bb.minZ = Math.min(bb.minZ, b.z - b.def.d / 2); bb.maxZ = Math.max(bb.maxZ, b.z + b.def.d / 2);
    });
    activeRoads.forEach(function (rd) {
      var pts = rd.ring ? ringPts(rd.ring.cx, rd.ring.cz, rd.ring.r, 12) : rd.pts;
      if (!pts) return;
      pts.forEach(function (q) {
        bb.minX = Math.min(bb.minX, q[0]); bb.maxX = Math.max(bb.maxX, q[0]);
        bb.minZ = Math.min(bb.minZ, q[1]); bb.maxZ = Math.max(bb.maxZ, q[1]);
      });
    });
    if (bb.minX > bb.maxX) { bb.minX = -60; bb.maxX = 60; bb.minZ = -60; bb.maxZ = 60; }
    return bb;
  }
  function flyTo(pos, tgt, dur, onDone) {
    controls.enabled = false;
    camTween = { fromPos: camera.position.clone(), fromTgt: controls.target.clone(), toPos: pos, toTgt: tgt, t0: performance.now(), dur: dur || 900, onDone: onDone || null };
  }

  /* ================= 网络视图切换 ================= */
  var wifiCameraRestore = null;
  function applyMode(net, silent) {
    netView = net || 'none';
    var show = function (grp, on) { if (grp) grp.visible = !!on; };
    show(lifeLayer, netView === 'life' || netView === 'all');
    show(wifiLayer, netView === 'wifi' || netView === 'all');
    show(teacherLayer, netView === 'teachers');
    show(warningLayer, netView === 'emergency');
    if (netView === 'emergency') syncWarnings(tickMinute());
    else clearWarnings();
    if (wifiObjs && wifiObjs.mesh) wifiObjs.mesh.visible = netView === 'wifi';
    /* 建筑压暗：生活/教育聚焦自身类型 */
    buildings.forEach(function (b) {
      var inNet = true;
      if (netView === 'life') inNet = b.kind === 'canteen' || b.kind === 'express';
      else if (netView === 'edu') inNet = b.kind === 'teaching' || b.kind === 'academic' || b.kind === 'library';
      b.targetDim = ((netView === 'life' || netView === 'edu') && !inNet) ? 0.35 : 1;
    });
    if (netView === 'traffic') enterTraffic();
    else if (trafficObjs) { clearTraffic(); }
    /* 人流色带只属于全网叠加，交通视图绝不残留。 */
    if (netView === 'all') enterAllOverlay();
    else if (flowObjs) { clearAllOverlay(); }
    if (netView === 'emergency-view') { /* 由 triggerEmergency 控制 */ }
    else if (emergencyObjs) clearEmergency();
    if (netView !== 'wifi' && netView !== 'all') clearWifiHeatmap();
    if (netView !== 'teachers' && teacherObjs) { teacherObjs = null; }
  }
  function wifiTopPose() {
    var bb = currentBBox();
    var cx = (bb.minX + bb.maxX) / 2, cz = (bb.minZ + bb.maxZ) / 2;
    var spanX = bb.maxX - bb.minX + 18, spanZ = bb.maxZ - bb.minZ + 18;
    var aspect = Math.max(0.45, camera.aspect || 1);
    var fitSpan = Math.max(spanZ, spanX / aspect);
    var dist = Math.max(64, fitSpan / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5))) * 1.14);
    return { pos: new THREE.Vector3(cx, dist, cz + 0.015), tgt: new THREE.Vector3(cx, 0, cz), dist: dist };
  }
  function finishNetTransition() {
    /* 左栏开合会改变容器宽高；转场结束按最新 aspect 再精确适配一次。 */
    if (netView === 'wifi' && mode === 'overview' && camera && controls) {
      var top = wifiTopPose();
      camera.position.copy(top.pos); controls.target.copy(top.tgt);
      controls.maxDistance = Math.max(380, top.dist * 1.35);
      controls.update();
    }
    netTransition = null;
    if (controls) controls.enabled = true;
  }
  function setNetwork(net) {
    /* 俯瞰入/出场的 1.2s 内拒绝任何网络切换，避免相机与图层竞态。 */
    if (netTransition || (netView === 'wifi' && camTween)) return false;
    var previous = netView, next = net || 'none';
    if (previous === next && next === 'wifi') return true;
    hideNetworkPanel();
    clearHighlightRing();
    if (netView === 'emergency-view') {
      if (!window.confirm('确认退出应急视图并切换网络？')) return false;
      exitEmergency();
      previous = 'none';
    }
    /* 单栋模式下切网络：先退单栋，再进入目标网络。 */
    if (mode !== 'overview') {
      disposeSingle();
      buildings.forEach(function (x) { x.targetDim = 1; x.group.visible = true; x.flag.visible = true; });
      mode = 'overview';
      controls.minDistance = 16; controls.maxDistance = 380;
      setBackBtn(false);
      controls.enabled = true;
    }
    netFilter = net;
    var leavingWifi = previous === 'wifi' && next !== 'wifi';
    if (leavingWifi && wifiCameraRestore) {
      var restore = wifiCameraRestore;
      netTransition = { from: previous, to: next };
      applyMode(next, true);
      controls.minPolarAngle = 0.005;
      controls.maxDistance = Math.max(380, restore.pos.length() * 1.3);
      flyTo(restore.pos, restore.tgt, REDUCED ? 1 : 1200, function () {
        controls.minPolarAngle = restore.minPolar; controls.maxPolarAngle = restore.maxPolar;
        controls.minDistance = restore.minDistance; controls.maxDistance = restore.maxDistance;
        wifiCameraRestore = null;
        finishNetTransition();
      });
    } else if (next === 'wifi') {
      wifiCameraRestore = {
        pos: camera.position.clone(), tgt: controls.target.clone(),
        minPolar: controls.minPolarAngle, maxPolar: controls.maxPolarAngle,
        minDistance: controls.minDistance, maxDistance: controls.maxDistance
      };
      var top = wifiTopPose();
      netTransition = { from: previous, to: next };
      applyMode('wifi', true);
      controls.minPolarAngle = 0.005;
      controls.maxDistance = Math.max(380, top.dist * 1.35);
      flyTo(top.pos, top.tgt, REDUCED ? 1 : 1200, finishNetTransition);
      syncWifiClouds();
    } else {
      wifiCameraRestore = null;
      applyMode(next);
      if (next === 'traffic') fitOverview(false);
    }
    if (next === 'teachers') syncTeachers();
    /* emergency 的预警数据与三维叠加统一由 applyMode → syncWarnings 拉取。 */
    return true;
  }

  /* ---------- 交通视图：少量在途精模 + 停车点实例停放 ---------- */
  var bikeTailGeo = null;
  function enterTraffic() {
    if (trafficObjs) return;
    var c = campus, mins = tickMinute();
    window.NetworkData.getTraffic(c, mins).then(function (data) {
      if (!mounted || disposed || c !== campus || netView !== 'traffic') return;
      buildTraffic(data);
    });
  }
  function clearTraffic() {
    if (!trafficObjs) return;
    trafficObjs.group.traverse(function (o) {
      if (o.geometry && o.geometry !== bikeGeo && o.geometry !== bikeTailGeo) o.geometry.dispose();
      var ms = Array.isArray(o.material) ? o.material : [o.material];
      ms.forEach(function (m) { if (m) { if (m.map) m.map.dispose(); m.dispose(); } });
    });
    scene.remove(trafficObjs.group);
    trafficObjs = null;
  }
  function bikeRod(a, b, r, sides) {
    var av = new THREE.Vector3(a[0], a[1], a[2]), bv = new THREE.Vector3(b[0], b[1], b[2]);
    var dir = bv.clone().sub(av), len = dir.length();
    var geo = new THREE.CylinderGeometry(r, r, len, sides || 5, 1, true);
    var q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    geo.applyQuaternion(q);
    geo.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
    return geo;
  }
  function mergeBikeParts(parts) {
    var total = 0;
    parts.forEach(function (p) { total += p.geo.attributes.position.count; });
    var pos = new Float32Array(total * 3), norm = new Float32Array(total * 3), colors = new Float32Array(total * 3);
    var idx = [], off = 0;
    parts.forEach(function (part) {
      var g = part.geo, p = g.attributes.position, n = g.attributes.normal;
      var col = new THREE.Color(part.color);
      for (var i = 0; i < p.count; i++) {
        pos[(off + i) * 3] = p.getX(i); pos[(off + i) * 3 + 1] = p.getY(i); pos[(off + i) * 3 + 2] = p.getZ(i);
        if (n) { norm[(off + i) * 3] = n.getX(i); norm[(off + i) * 3 + 1] = n.getY(i); norm[(off + i) * 3 + 2] = n.getZ(i); }
        colors[(off + i) * 3] = col.r; colors[(off + i) * 3 + 1] = col.g; colors[(off + i) * 3 + 2] = col.b;
      }
      var gi = g.index ? g.index.array : null;
      if (gi) for (var k = 0; k < gi.length; k++) idx.push(gi[k] + off);
      else for (var k2 = 0; k2 < p.count; k2++) idx.push(k2 + off);
      off += p.count;
      g.dispose();
    });
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setIndex(idx);
    return geo;
  }
  function makeBikeGeo() {
    /* 合并后 472 tri；独立尾灯再加 12 tri，总计 484 tri/辆。 */
    var parts = [], frame = '#45e6e6', dark = '#172b3c', metal = '#b8e7ee';
    function add(geo, color) { parts.push({ geo: geo, color: color }); }
    [-0.92, 0.92].forEach(function (z) {
      var tire = new THREE.TorusGeometry(0.5, 0.055, 4, 10); tire.rotateY(Math.PI / 2); tire.translate(0, 0.53, z); add(tire, dark);
      var fender = new THREE.TorusGeometry(0.55, 0.035, 4, 8, Math.PI); fender.rotateY(Math.PI / 2); fender.translate(0, 0.53, z); add(fender, frame);
      /* 四轮辐（每轮 4 根、三棱截面），兼顾辨识度和三角面预算。 */
      for (var s = 0; s < 4; s++) {
        var a = s * Math.PI / 2 + Math.PI / 4;
        add(bikeRod([0, 0.53, z], [0, 0.53 + Math.cos(a) * 0.43, z + Math.sin(a) * 0.43], 0.011, 3), metal);
      }
    });
    var rear = [0, 0.53, -0.92], front = [0, 0.53, 0.92], bb = [0, 0.62, -0.12], seat = [0, 1.18, -0.38], head = [0, 1.12, 0.62];
    add(bikeRod(rear, bb, 0.035, 5), frame); add(bikeRod(head, front, 0.035, 5), frame);
    add(bikeRod(head, bb, 0.04, 5), frame); add(bikeRod(rear, seat, 0.032, 5), frame);
    add(bikeRod(seat, bb, 0.035, 5), frame); add(bikeRod(seat, head, 0.034, 5), frame);
    add(bikeRod([0, 1.12, 0.62], [0, 1.43, 0.67], 0.03, 5), metal);
    add(bikeRod([0, 1.43, 0.67], [0, 1.12, 0.86], 0.025, 5), metal);
    var saddle = new THREE.BoxGeometry(0.34, 0.09, 0.43); saddle.translate(0, 1.25, -0.4); add(saddle, dark);
    var handle = new THREE.CylinderGeometry(0.025, 0.025, 0.58, 5); handle.rotateZ(Math.PI / 2); handle.translate(0, 1.44, 0.67); add(handle, dark);
    var basket = new THREE.BoxGeometry(0.48, 0.31, 0.38); basket.translate(0, 1.18, 1.03); add(basket, '#d6a86c');
    add(bikeRod([0.04, 0.58, -0.18], [0.32, 0.08, -0.35], 0.022, 5), dark);
    /* 假 AO：与车架合并，始终贴地，不新增实时阴影开销。 */
    var ao = new THREE.PlaneGeometry(1.05, 2.35); ao.rotateX(-Math.PI / 2); ao.translate(0, -0.105, 0); add(ao, '#07111f');
    return mergeBikeParts(parts);
  }
  function bikeMaterials() {
    return {
      body: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.48, metalness: 0.28 }),
      tail: new THREE.MeshStandardMaterial({ color: 0xff304d, emissive: 0xff1638, emissiveIntensity: 2.2, roughness: 0.3 })
    };
  }
  function bikeRouteLength(pts) {
    var cum = [0], total = 0;
    for (var i = 1; i < pts.length; i++) { total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); cum.push(total); }
    return { cum: cum, total: Math.max(0.001, total) };
  }
  function addMovingBike(b, pWorld) {
    if (!trafficObjs || !b || (b.status !== 'riding' && b.status !== 'lowbat')) return;
    var a = pWorld[b.originParkingId], z = pWorld[b.destinationParkingId];
    if (!a || !z) return;
    var pts = routePath(a.x, a.z, z.x, z.z);
    if (pts.length < 2) return;
    var len = bikeRouteLength(pts), seed = K.hashSeed(b.id);
    var group = new THREE.Group(), materials = bikeMaterials();
    var body = new THREE.Mesh(bikeGeo, materials.body); body.castShadow = !LOWEND; group.add(body);
    var tail = new THREE.Mesh(bikeTailGeo, materials.tail); tail.position.set(0, 1.03, -1.12); group.add(tail);
    group.scale.setScalar(0.82);
    trafficObjs.group.add(group);
    trafficObjs.movers.push({
      id: b.id, mesh: group, pts: pts, cum: len.cum, length: len.total,
      distance: (seed % 1000) / 1000 * len.total, direction: seed % 2 ? 1 : -1,
      speed: 2.5 + (seed % 11) * 0.09, wait: Math.max(3, Math.min(6, (b.waitMs || 3000) / 1000)), waitLeft: 0
    });
  }
  function removeMovingBike(m) {
    if (!trafficObjs || !m) return;
    trafficObjs.group.remove(m.mesh);
    m.mesh.traverse(function (o) { var ms = Array.isArray(o.material) ? o.material : [o.material]; ms.forEach(function (x) { if (x) x.dispose(); }); });
  }
  function updateTraffic(dt) {
    if (!trafficObjs || !trafficObjs.movers.length || netView !== 'traffic') return;
    trafficObjs.movers.forEach(function (m) {
      if (m.waitLeft > 0) { m.waitLeft -= dt; return; }
      m.distance += m.direction * m.speed * dt;
      if (m.distance >= m.length || m.distance <= 0) {
        m.distance = Math.max(0, Math.min(m.length, m.distance));
        m.direction *= -1; m.waitLeft = m.wait;
      }
      var seg = 1;
      while (seg < m.cum.length - 1 && m.cum[seg] < m.distance) seg++;
      var a = m.pts[seg - 1], b = m.pts[seg], d0 = m.cum[seg - 1], d1 = m.cum[seg];
      var t = (m.distance - d0) / Math.max(0.001, d1 - d0);
      var x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t;
      m.mesh.position.set(x, 0.14, z);
      m.mesh.rotation.y = Math.atan2((b[0] - a[0]) * m.direction, (b[1] - a[1]) * m.direction);
    });
  }
  function buildTraffic(data) {
    clearTraffic();
    var g = new THREE.Group(), pWorld = {}, chips = [];
    if (!bikeGeo) bikeGeo = makeBikeGeo();
    if (!bikeTailGeo) bikeTailGeo = new THREE.BoxGeometry(0.18, 0.12, 0.08);
    data.parkings.forEach(function (pk) { pWorld[pk.id] = toWorld(pk.lng, pk.lat); });
    var discG = new THREE.CircleGeometry(1.9, 18);
    data.parkings.forEach(function (pk) {
      var w = pWorld[pk.id];
      var disc = new THREE.Mesh(discG, mat(PAL.aqua, { transparent: true, opacity: 0.25, emissive: new THREE.Color(PAL.aqua), emissiveIntensity: 0.35 }));
      disc.rotation.x = -Math.PI / 2; disc.position.set(w.x, 0.085, w.z); g.add(disc);
      var tex = chipTexture(String(pk.bikes), '#175a70');
      var sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
      sp.scale.set(3.2, 1.6, 1); sp.position.set(w.x, 3.6, w.z); sp.renderOrder = 40; g.add(sp);
      chips.push({ sp: sp, pkId: pk.id });
    });
    scene.add(g);
    trafficObjs = { group: g, chips: chips, data: data, pWorld: pWorld, movers: [], parkedMeshes: [] };
    rebuildParkedBikes(data);
    (data.bikes || []).forEach(function (b) { if (b.status === 'riding' || b.status === 'lowbat') addMovingBike(b, pWorld); });
    updateTraffic(0);
    updateStats();
  }
  function rebuildParkedBikes(data) {
    if (!trafficObjs) return;
    trafficObjs.parkedMeshes.forEach(function (m) {
      trafficObjs.group.remove(m);
      if (m.material) m.material.dispose();
    });
    trafficObjs.parkedMeshes = [];
    var parked = [];
    data.parkings.forEach(function (pk, pi) {
      var w = trafficObjs.pWorld[pk.id];
      for (var i = 0; i < Math.max(0, pk.bikes | 0); i++) {
        var col = i % 4, row = Math.floor(i / 4);
        parked.push({ x: w.x - 0.72 + col * 0.48, z: w.z - 0.6 + row * 0.58, rot: Math.PI / 2 + (pi % 3 - 1) * 0.12 });
      }
    });
    if (!parked.length) return;
    var materials = bikeMaterials();
    var bodies = new THREE.InstancedMesh(bikeGeo, materials.body, parked.length);
    var tails = new THREE.InstancedMesh(bikeTailGeo, materials.tail, parked.length);
    var pd = new THREE.Object3D(), td = new THREE.Object3D(), offset = new THREE.Vector3();
    parked.forEach(function (p, i) {
      pd.position.set(p.x, 0.12, p.z); pd.rotation.set(0, p.rot, 0); pd.scale.setScalar(0.82); pd.updateMatrix(); bodies.setMatrixAt(i, pd.matrix);
      offset.set(0, 1.03, -1.12).multiplyScalar(0.82).applyAxisAngle(new THREE.Vector3(0, 1, 0), p.rot);
      td.position.set(p.x + offset.x, 0.12 + offset.y, p.z + offset.z); td.rotation.set(0, p.rot, 0); td.scale.setScalar(0.82); td.updateMatrix(); tails.setMatrixAt(i, td.matrix);
    });
    bodies.instanceMatrix.needsUpdate = true; tails.instanceMatrix.needsUpdate = true;
    bodies.castShadow = !LOWEND;
    trafficObjs.group.add(bodies); trafficObjs.group.add(tails);
    trafficObjs.parkedMeshes.push(bodies, tails);
  }
  function refreshTraffic(data) {
    if (!trafficObjs || !data) return;
    var byId = {};
    data.parkings.forEach(function (pk) { byId[pk.id] = pk.bikes; });
    trafficObjs.chips.forEach(function (c) {
      var n = byId[c.pkId]; if (n == null) return;
      var tex = chipTexture(String(n), '#175a70');
      if (c.sp.material.map) c.sp.material.map.dispose();
      c.sp.material.map = tex; c.sp.material.needsUpdate = true;
    });
    rebuildParkedBikes(data);
    var riding = {};
    (data.bikes || []).forEach(function (b) { if (b.status === 'riding' || b.status === 'lowbat') riding[b.id] = b; });
    trafficObjs.movers.slice().forEach(function (m) {
      if (riding[m.id]) return;
      removeMovingBike(m);
      trafficObjs.movers.splice(trafficObjs.movers.indexOf(m), 1);
    });
    Object.keys(riding).forEach(function (id) {
      for (var i = 0; i < trafficObjs.movers.length; i++) if (trafficObjs.movers[i].id === id) return;
      addMovingBike(riding[id], trafficObjs.pWorld);
    });
    trafficObjs.data = data;
    updateStats();
  }
  function chipTexture(text, color) {
    var c = document.createElement('canvas'); c.width = 128; c.height = 64;
    var ctx = c.getContext('2d');
    ctx.fillStyle = 'rgba(250,250,243,0.92)';
    roundRectPath(ctx, 6, 6, 116, 52, 16); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.95)'; ctx.lineWidth = 4; ctx.stroke();
    ctx.fillStyle = color; ctx.font = '700 34px "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, 64, 34);
    var t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding;
    return t;
  }
  /* ---------- 校园网视图：云团 + bbox 反距离加权热图 ---------- */
  var wifiSeq = 0;
  function clearWifiHeatmap() {
    ++wifiSeq;
    if (!wifiObjs || !wifiObjs.mesh) { wifiObjs = null; return; }
    scene.remove(wifiObjs.mesh);
    wifiObjs.mesh.geometry.dispose(); wifiObjs.mesh.material.dispose();
    wifiObjs = null;
  }
  function makeWifiHeatMaterial() {
    var sources = [];
    for (var i = 0; i < 40; i++) sources.push(new THREE.Vector4(0, 0, 0, 0));
    return new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
      uniforms: {
        uSources: { value: sources }, uCount: { value: 0 },
        uCenter: { value: new THREE.Vector2() }, uHalf: { value: new THREE.Vector2(1, 1) },
        uOpacity: { value: 1 },
        /* Color 负责 sRGB→线性转换，避免 HDR 合成后的热图被洗成浅色。 */
        uBlue: { value: new THREE.Color(0x1747ff) }, uCyan: { value: new THREE.Color(0x00d9e8) },
        uYellow: { value: new THREE.Color(0xffd12e) }, uRed: { value: new THREE.Color(0xff2848) }
      },
      vertexShader: 'varying vec2 vW; void main(){ vec4 wp=modelMatrix*vec4(position,1.0); vW=wp.xz; gl_Position=projectionMatrix*viewMatrix*wp; }',
      fragmentShader: [
        'uniform vec4 uSources[40]; uniform int uCount; uniform vec2 uCenter; uniform vec2 uHalf; uniform float uOpacity; varying vec2 vW;',
        'uniform vec3 uBlue; uniform vec3 uCyan; uniform vec3 uYellow; uniform vec3 uRed;',
        'vec3 heatColor(float t){',
        '  if(t<0.35) return mix(uBlue,uCyan,smoothstep(0.0,0.35,t));',
        '  if(t<0.68) return mix(uCyan,uYellow,smoothstep(0.35,0.68,t));',
        '  return mix(uYellow,uRed,smoothstep(0.68,1.0,t)); }',
        'void main(){ float sum=0.0, weights=0.0;',
        '  for(int i=0;i<40;i++){ if(i>=uCount) break; vec4 s=uSources[i];',
        '    float d2=dot(vW-s.xy,vW-s.xy); float w=1.0/(d2+16.0);',
        '    float h=mix(s.z,s.w,0.35); sum+=h*w; weights+=w; }',
        '  float heat=clamp(sum/max(weights,0.0001),0.0,1.0);',
        '  vec2 q=abs(vW-uCenter); float edgeDist=min(uHalf.x-q.x,uHalf.y-q.y);',
        '  float feather=smoothstep(0.0,min(uHalf.x,uHalf.y)*0.18,edgeDist);',
        '  float alpha=(0.25+0.15*smoothstep(0.12,0.92,heat))*feather*uOpacity;',
        '  gl_FragColor=vec4(heatColor(heat),alpha); }'
      ].join('\n')
    });
  }
  function buildWifiHeatmap(data) {
    clearWifiHeatmap();
    if (netView !== 'wifi') return;
    var bb = currentBBox(), w = bb.maxX - bb.minX, d = bb.maxZ - bb.minZ;
    var mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d), makeWifiHeatMaterial());
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set((bb.minX + bb.maxX) / 2, 0.095, (bb.minZ + bb.maxZ) / 2);
    mesh.renderOrder = 4;
    var u = mesh.material.uniforms, list = data.buildings || [], n = Math.min(40, list.length);
    u.uCenter.value.set(mesh.position.x, mesh.position.z); u.uHalf.value.set(w / 2, d / 2); u.uCount.value = n;
    for (var i = 0; i < n; i++) {
      var item = list[i], b = null;
      for (var j = 0; j < buildings.length; j++) if (buildings[j].spotId === item.spotId) { b = buildings[j]; break; }
      var p = b ? { x: b.x, z: b.z } : toWorld(item.lng, item.lat);
      u.uSources.value[i].set(p.x, p.z, Math.max(0, Math.min(1, (item.density || 0) / 100)), Math.max(0, Math.min(1, (item.occupancy || 0) / 100)));
    }
    scene.add(mesh);
    wifiObjs = { mesh: mesh, campus: campus, minute: data.minute };
  }
  function syncWifiClouds(mins) {
    var c = campus, t = mins == null ? tickMinute() : mins, seq = ++wifiSeq;
    window.NetworkData.getWifi(c, t).then(function (data) {
      if (!mounted || disposed || c !== campus || seq !== wifiSeq || (netView !== 'wifi' && netView !== 'all')) return;
      var byId = {};
      data.buildings.forEach(function (d) { byId[d.spotId] = d; });
      wifiLayer.children.forEach(function (c2) {
        var item = byId[c2.userData.buildingId], den = item && item.density;
        /* 信号表只覆盖真实楼栋；景观、运动场和校门不保留无数据的云团。 */
        c2.visible = den != null;
        if (den == null) return;
        if (c2.userData.mat) c2.userData.mat.uniforms.uIntensity.value = den / 100;
        else c2.material.color.set(den <= 40 ? 0x8fd0d4 : den <= 75 ? 0xb9a6d8 : 0xe0a49b);
      });
      if (netView === 'wifi') buildWifiHeatmap(data);
    });
  }

  /* ---------- 教师视图 ---------- */
  function syncTeachers(mins) {
    window.NetworkData.getTeachers(campus, mins == null ? tickMinute() : mins).then(function (data) {
      if (!mounted || disposed || netView !== 'teachers') return;
      teacherObjs = { data: data };
      /* 光点已随建筑建好：空闲率驱动开关（按 spotId 分组闪烁节流） */
      var bySpot = {};
      (data.teachers || []).forEach(function (t) { bySpot[t.spotId] = bySpot[t.spotId] || { free: 0, total: 0 }; bySpot[t.spotId].total++; if (t.status === 'free') bySpot[t.spotId].free++; });
      teacherLayer.children.forEach(function (d2) {
        var agg = bySpot[d2.userData.buildingId];
        if (!agg) return;
        d2.visible = (d2.material === undefined) ? true : true;
      });
      /* 课程色块写窗（复用亮窗通道） */
      var bySpot2 = {};
      (data.courses || []).forEach(function (c2) { (bySpot2[c2.spotId] = bySpot2[c2.spotId] || []).push(c2); });
      buildings.forEach(function (b) {
        if (!b.windows) return;
        var cs = bySpot2[b.spotId];
        if (!cs || !cs.length) return;
        var litN = Math.round(b.windows.count * Math.min(1, 0.35 + cs.length * 0.12));
        setWindowLit(b.windows, litN, !!window.__twinNight);
      });
    });
  }

  /* ---------- 全网叠加 ---------- */
  function enterAllOverlay() {
    clearAllOverlay();
    window.NetworkData.getFlow(campus, tickMinute()).then(function (data) {
      if (!mounted || disposed || netView !== 'all') return;
      var g = new THREE.Group();
      var roads = data.roads || [];
      roads.forEach(function (r2) {
        var a = toWorld(r2.lngA, r2.latA), b2 = toWorld(r2.lngB, r2.latB);
        var pts = routePath(a.x, a.z, b2.x, b2.z);
        if (pts.length < 2) return;
        var curve = curveFromPts(pts, false);
        var col = r2.density <= 40 ? 0x8fb88a : r2.density <= 75 ? 0xe0b65c : 0xd97267;
        var ribbon = flattenTube(curve, 0.28 + (r2.density / 100) * 0.75, col, { y: 0.07, basic: true, opacity: 0.4 });
        g.add(ribbon);
      });
      scene.add(g);
      flowObjs = { group: g };
    });
    renderLayerPanel();
    syncWifiClouds();
  }
  function clearAllOverlay() {
    if (flowObjs) {
      flowObjs.group.traverse(function (o) { if (o.geometry) o.geometry.dispose(); var ms = Array.isArray(o.material) ? o.material : [o.material]; ms.forEach(function (m) { if (m) m.dispose(); }); });
      scene.remove(flowObjs.group);
      flowObjs = null;
    }
    var lp = document.getElementById('twinLayerPanel'); if (lp) { lp.hidden = true; lp.innerHTML = ''; }
  }

  /* ---------- 应急视图 ---------- */
  function triggerEmergency(scenario, spotId) {
    if (netView === 'emergency-view') return;
    var b = null;
    if (spotId) { for (var i = 0; i < buildings.length; i++) if (buildings[i].spotId === spotId) b = buildings[i]; }
    if (!b && buildings.length) {
      var best = -1;
      buildings.forEach(function (x) { var s2 = (x.crowd || 0) + (x.kind === 'canteen' ? 20 : 0); if (s2 > best) { best = s2; b = x; } });
    }
    if (!b) return;
    netView = 'emergency-view';
    buildEmergencyScene(b, scenario);
    buildings.forEach(function (x) { x.targetDim = x === b ? 1 : 0.3; });
    var bb = currentBBox();
    var d = Math.max(30, (bb.maxX - bb.minX) * 0.24);
    flyTo(new THREE.Vector3(b.x + d * 0.8, d * 1.1, b.z + d * 1.2), new THREE.Vector3(b.x, 2, b.z), REDUCED ? 1 : 900, null);
    setBackBtn(true);
  }
  function buildEmergencyScene(b, scenario) {
    clearEmergency();
    var g = new THREE.Group();
    var color = scenario === 'fire' ? PAL.danger : PAL.aqua;
    /* 脉冲环 ×2 */
    var rings = [];
    for (var k = 0; k < 2; k++) {
      var ring = new THREE.Mesh(new THREE.RingGeometry(2.2, 2.9, 40), new THREE.MeshBasicMaterial({ color: color, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false }));
      ring.rotation.x = -Math.PI / 2; ring.position.set(b.x, 0.16, b.z); ring.renderOrder = 45;
      g.add(ring); rings.push(ring);
    }
    /* 疏散路线：沿路网到最近校门 */
    var gates = buildings.filter(function (x) { return x.kind === 'gate'; });
    var target = null, bd = 1e9;
    gates.forEach(function (gt) { var d2 = Math.hypot(gt.x - b.x, gt.z - b.z); if (d2 < bd) { bd = d2; target = gt; } });
    var ribbons = [];
    if (target) {
      var pts = routePath(b.x, b.z, target.x, target.z);
      if (pts.length >= 2) {
        var curve = curveFromPts(pts, false);
        var rib = flattenTube(curve, 0.34, PAL.danger, { y: 0.09, basic: true, opacity: 0.85 });
        rib.renderOrder = 44;
        g.add(rib); ribbons.push(rib);
        /* 出口箭头 */
        var cone = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.5, 6), mat(PAL.danger, { emissive: new THREE.Color(PAL.danger), emissiveIntensity: 0.25 }));
        var end = pts[pts.length - 2], end2 = pts[pts.length - 1];
        cone.position.set((end[0] + end2[0]) / 2, 0.9, (end[1] + end2[1]) / 2);
        cone.rotation.x = Math.PI / 2;
        cone.rotation.z = -Math.atan2(end2[0] - end[0], end2[1] - end[1]);
        g.add(cone);
      }
    }
    scene.add(g);
    emergencyObjs = { group: g, rings: rings, ribbons: ribbons, t0: performance.now(), b: b };
  }
  function clearEmergency() {
    if (!emergencyObjs) return;
    emergencyObjs.group.traverse(function (o) { if (o.geometry) o.geometry.dispose(); var ms = Array.isArray(o.material) ? o.material : [o.material]; ms.forEach(function (m) { if (m) m.dispose(); }); });
    scene.remove(emergencyObjs.group);
    emergencyObjs = null;
  }
  function exitEmergency() {
    if (netView !== 'emergency-view') return;
    netView = 'none';
    clearEmergency();
    setBackBtn(false);
    hideNetworkPanel();
    buildings.forEach(function (x) { x.targetDim = 1; });
    fitOverview(false);
  }

  /* ================= 事前预警三维叠加层（不改建筑本体） ================= */
  function restoreWarningPins() {
    buildings.forEach(function (b) {
      b.warningLevel = null;
      if (!b.pin || !b.pin.userData.riskHeadMat) return;
      var u = b.pin.userData;
      u.riskHeadMat.color.copy(u.riskBaseColor);
      if (u.riskHalo) { u.riskHalo.material.color.copy(u.riskBaseColor); u.riskHalo.material.opacity = 0.55; }
    });
  }
  function disposeWarnings() {
    restoreWarningPins();
    warningObjs.rings.forEach(function (m) {
      if (warningLayer) warningLayer.remove(m);
      if (m.geometry) m.geometry.dispose();
      if (m.material) m.material.dispose();
    });
    warningObjs.pins.forEach(function (p) {
      if (warningLayer) warningLayer.remove(p);
      p.traverse(function (o) {
        if (o.geometry) o.geometry.dispose();
        var ms = Array.isArray(o.material) ? o.material : [o.material];
        ms.forEach(function (m) { if (m) m.dispose(); });
      });
    });
    warningObjs = { rings: [], pins: [], byId: {}, levels: [] };
  }
  function clearWarnings() {
    warningSeq++; warningData = null; warningMinute = null;
    disposeWarnings();
    if (warningLayer) warningLayer.visible = false;
  }
  function warningRank(level) { return level === 'high' ? 2 : level === 'medium' ? 1 : 0; }
  function warningHex(rank) { return rank === 2 ? PAL.danger : rank === 1 ? PAL.warn : PAL.flagGreen; }
  function colorWarningPin(pin, rank) {
    if (!pin || !pin.userData.riskHeadMat) return;
    var u = pin.userData, color = warningHex(rank);
    u.riskHeadMat.color.set(color);
    if (u.riskHalo) {
      u.riskHalo.material.color.set(color);
      u.riskHalo.material.opacity = rank === 2 ? 0.88 : rank === 1 ? 0.7 : 0.45;
    }
  }
  function makeWarningRing(b, rank) {
    var radius = Math.max(2.8, Math.max(b.def.w, b.def.d) * 0.72), mesh;
    if (rank === 2) {
      var sm = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, depthTest: true, side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending, toneMapped: false,
        uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(PAL.danger) } },
        vertexShader: [
          'uniform float uTime; varying vec2 vUv; varying float vPulse;',
          'void main(){ vUv=uv; float phase=fract(uTime*0.5);',
          '  vPulse=0.5-0.5*cos(phase*6.28318530718);',
          '  vec3 p=position; p.xy*=0.92+0.30*vPulse;',
          '  gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.0); }'
        ].join('\n'),
        fragmentShader: [
          'uniform vec3 uColor; varying vec2 vUv; varying float vPulse;',
          'void main(){ vec2 p=(vUv-0.5)*2.0; float r=length(p);',
          '  float outer=1.0-smoothstep(0.74,0.90,r); float inner=smoothstep(0.52,0.66,r);',
          '  float ring=outer*inner; float alpha=ring*(0.64-0.24*vPulse);',
          '  if(alpha<0.008) discard; gl_FragColor=vec4(uColor,alpha); }'
        ].join('\n')
      });
      mesh = new THREE.Mesh(new THREE.PlaneGeometry(radius * 2.8, radius * 2.8), sm);
      mesh.userData.warningShader = sm;
    } else {
      mesh = new THREE.Mesh(new THREE.RingGeometry(radius * 0.72, radius, 48),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(PAL.warn), transparent: true, opacity: 0.58, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    }
    mesh.rotation.x = -Math.PI / 2; mesh.position.set(b.x, 0.2, b.z);
    mesh.renderOrder = 42; mesh.userData.warningLevel = rank === 2 ? 'high' : 'medium';
    return mesh;
  }
  function renderWarnings(risk) {
    disposeWarnings(); warningData = risk; warningMinute = risk.minute;
    var merged = {};
    ['stampede', 'fire'].forEach(function (type) {
      var list = risk.warnings && risk.warnings[type] ? risk.warnings[type] : [];
      list.forEach(function (x) {
        var rec = merged[x.spotId];
        if (!rec) rec = merged[x.spotId] = { spotId: x.spotId, name: x.name, level: 'low', rank: 0, p: 0, stampede: null, fire: null };
        rec[type] = x;
        var rank = warningRank(x.level);
        if (rank > rec.rank || (rank === rec.rank && x.p > rec.p)) { rec.rank = rank; rec.level = x.level; rec.p = x.p; }
      });
    });
    var records = Object.keys(merged).map(function (id) { return merged[id]; });
    records.sort(function (a, b) { return b.rank - a.rank || b.p - a.p || String(a.spotId).localeCompare(String(b.spotId)); });
    warningObjs.levels = records.map(function (r) {
      return { spotId: r.spotId, name: r.name, level: r.level,
        stampedeP: r.stampede ? Math.round(r.stampede.p * 100) : null,
        fireP: r.fire ? Math.round(r.fire.p * 100) : null };
    });
    records.forEach(function (r) {
      var b = null;
      for (var i = 0; i < buildings.length; i++) if (buildings[i].spotId === r.spotId) { b = buildings[i]; break; }
      if (!b) return;
      b.warningLevel = r.level; colorWarningPin(b.pin, r.rank);
      if (!b.pin && r.rank > 0) {
        var extraPin = makePin(warningHex(r.rank));
        extraPin.position.set(b.x, b.topY + 5.4, b.z); extraPin.userData.warningExtra = true;
        warningLayer.add(extraPin); warningObjs.pins.push(extraPin);
      }
      var ring = null;
      /* 低端机：不创建光圈，仅图钉变色；减少动态效果：高风险光圈静止。 */
      if (!LOWEND && r.rank > 0) {
        ring = makeWarningRing(b, r.rank); warningLayer.add(ring); warningObjs.rings.push(ring);
      }
      warningObjs.byId[b.spotId] = {
        level: r.level, pin: !!(b.pin || r.rank > 0), ring: ring ? r.level : 'none',
        stampedeP: r.stampede ? Math.round(r.stampede.p * 100) : null,
        fireP: r.fire ? Math.round(r.fire.p * 100) : null
      };
    });
    if (warningLayer) warningLayer.visible = netView === 'emergency';
    renderRiskPanel(risk); updateStats();
  }
  function syncWarnings(mins) {
    if (!mounted || disposed || netView !== 'emergency' || !window.NetworkData) return;
    var c = campus, seq = ++warningSeq, minute = mins == null ? tickMinute() : (mins | 0), request;
    try { request = window.NetworkData.getRisk(c, minute); } catch (e) { return; }
    Promise.resolve(request).then(function (risk) {
      if (!mounted || disposed || seq !== warningSeq || c !== campus || netView !== 'emergency' || !risk || risk.campus !== c) return;
      renderWarnings(risk);
    }).catch(function () {
      if (seq !== warningSeq || c !== campus || netView !== 'emergency') return;
      disposeWarnings(); warningData = null; warningMinute = minute; updateStats();
    });
  }

  /* ================= 数据同步（30s 心跳 + 时间轴 tick） ================= */
  function sync(minute) {
    if (!mounted || disposed) return;
    var mins = (minute == null) ? nowMinute() : (minute | 0), c = campus;
    window.NetworkData.getLife(c, mins).then(function (data) {
      if (!mounted || disposed || c !== campus) return;
      lifeData = data;
      var byId = {};
      (data.buildings || []).forEach(function (b) { byId[b.spotId] = b; });
      buildings.forEach(function (b) {
        var d = byId[b.spotId];
        b.crowd = d ? d.crowd : 0;
        b.color = d ? d.color : 'green';
        setFlagColor(b.flag, crowdHex(d ? d.crowd : null));
        if (b.kind === 'canteen' || b.kind === 'express') {
          lifeLayer.children.forEach(function (ring) {
            if (ring.userData.buildingId !== b.spotId) return;
            var hot = d && d.crowd > 85;
            ring.material.color.set(hot ? PAL.danger : PAL.warn);
            ring.material.emissive.set(hot ? PAL.danger : PAL.warn);
            ring.scale.setScalar(0.92 + (d ? d.crowd : 50) / 420);
          });
        }
      });
      if (mode === 'single' && focusB) renderNetworkPanel(focusB);
    });
    window.NetworkData.getEdu(c, mins).then(function (edu) {
      if (!mounted || disposed || c !== campus) return;
      eduData = edu;
      applyLightRate(edu);
    });
    if (netView === 'traffic' && trafficObjs) {
      var trafficCampus = campus;
      window.NetworkData.getTraffic(trafficCampus, mins).then(function (data) {
        if (!mounted || disposed || trafficCampus !== campus || netView !== 'traffic' || !trafficObjs) return;
        /* 心跳只更新出勤/回库与停车计数，既有车辆路径和插值时钟不重置。 */
        refreshTraffic(data);
      });
    }
    if (netView === 'wifi' || netView === 'all') syncWifiClouds(mins);
    if (netView === 'teachers') syncTeachers(mins);
    if (netView === 'emergency') syncWarnings(mins);
  }
  function applyLightRate(edu) {
    if (!edu || !edu.buildings) return;
    var byId = {};
    edu.buildings.forEach(function (x) { byId[x.spotId] = x.openRate; });
    buildings.forEach(function (b) {
      if (!b.windows) return;
      if (['teaching', 'academic', 'library'].indexOf(b.kind) < 0) return;
      var frac = byId[b.spotId] != null ? byId[b.spotId] / 100 : (b.kind === 'library' ? 0.7 : 0.3);
      /* 雨夜仅提高三维亮灯表现，教育业务数据不变。 */
      frac += (0.75 - frac) * weather.targetRain;
      setWindowLit(b.windows, Math.round(frac * b.windows.count), false);
    });
  }

  /* ================= 拾取与输入 ================= */
  function pick(ev) {
    var r = renderer.domElement.getBoundingClientRect();
    ndc.x = ((ev.clientX - r.left) / r.width) * 2 - 1;
    ndc.y = -((ev.clientY - r.top) / r.height) * 2 + 1;
    ray.setFromCamera(ndc, camera);
    var meshes = [];
    buildings.forEach(function (b) {
      if (b.group.visible === false) return;
      for (var i = 0; i < b.pick.length; i++) meshes.push(b.pick[i]);
    });
    var hits = ray.intersectObjects(meshes, false);
    if (!hits.length) return null;
    var obj = hits[0].object;
    for (var i = 0; i < buildings.length; i++) {
      var b = buildings[i];
      if (b.pick.indexOf(obj) >= 0 || b.group === obj) return b;
    }
    return null;
  }
  var hoverB = null, hoverThrottle = 0, hoverCard = null;
  function bindInput() {
    renderer.domElement.addEventListener('pointermove', function (ev) {
      var now = performance.now();
      if (now - hoverThrottle < 60 || camTween) return;
      hoverThrottle = now;
      var b = pick(ev);
      if (b !== hoverB) {
        hoverB = b;
        renderer.domElement.style.cursor = b ? 'pointer' : '';
        if (b && b.label) { b.label.visible = true; }
      }
      if (b && mode === 'overview' && netView !== 'emergency-view') showHoverCard(b, ev);
      else hideHoverCard();
    });
    renderer.domElement.addEventListener('pointerleave', function () { hoverB = null; hideHoverCard(); });
    renderer.domElement.addEventListener('pointerdown', function (ev) { pressT0 = performance.now(); pressB = pick(ev); pressed = true; });
    renderer.domElement.addEventListener('pointerup', function (ev) {
      if (!pressed) return; pressed = false;
      if (!pressB || pressB !== pick(ev)) return;
      var dt = performance.now() - pressT0;
      if (dt >= 500) { showDetailCard(pressB); }
      else if (mode === 'overview' && netView !== 'emergency-view' && !camTween) { enterSingle(pressB); }
    });
    window.addEventListener('keydown', function (ev) {
      if (ev.key !== 'Escape') return;
      /* 推演弹层打开时，Escape 只关闭弹层，不同时退出应急网络。 */
      var riskDetail = document.getElementById('riskDetailModal');
      if (riskDetail && !riskDetail.hidden) return;
      if (netView !== 'none' && netView !== 'emergency-view') {
        setNetwork(null);
        var bar = document.getElementById('twinNetbar');
        if (bar) bar.querySelectorAll('.net-btn').forEach(function (x) { x.classList.remove('active'); });
        return;
      }
      if (netView === 'emergency-view') { if (window.confirm('确认退出应急视图？退出后将回到总览。')) exitEmergency(); return; }
      if (mode === 'single') returnOverview();
    });
    var backBtn = document.getElementById('overviewBackBtn');
    if (backBtn) backBtn.addEventListener('click', function () {
      if (netView === 'emergency-view') { if (window.confirm('确认退出应急视图？退出后将回到总览。')) exitEmergency(); return; }
      returnOverview();
    });
  }
  function setBackBtn(on) { var b = document.getElementById('overviewBackBtn'); if (b) b.hidden = !on; }

  /* ================= 单栋视图（LOD 1，平滑淡入） ================= */
  function enterSingle(b) {
    if (mode !== 'overview' || camTween || !b) return;
    focusB = b; mode = 'flying';
    controls.enabled = false;
    hideHoverCard();   /* 相机转移，悬停卡不再对位 */
    if (hoverB) { hoverB = null; renderer.domElement.style.cursor = ''; }
    var d = Math.max(b.def.w, b.def.d);
    var pos = new THREE.Vector3(b.x + d * 1.5, b.topY * 0.85 + d * 0.85, b.z + d * 1.95);
    var tgt = new THREE.Vector3(b.x, b.topY * 0.36, b.z);
    flyTo(pos, tgt, REDUCED ? 1 : 1050, function () { onSingleReady(b); });
    setBackBtn(true);
  }
  /* V17：点选 = 纯相机放大。不换精模、不改材质、不压暗/隐藏其它建筑，画面所见即所得 */
  function onSingleReady(b) {
    mode = 'single';
    controls.minDistance = Math.max(6, Math.max(b.def.w, b.def.d) * 0.8);
    controls.maxDistance = Math.max(60, Math.max(b.def.w, b.def.d) * 14);
    renderNetworkPanel(b);
    controls.target.set(b.x, b.topY * 0.36, b.z);
    controls.enabled = true;
    updateStats();
  }
  /* 清理单栋焦点状态（切换/返回共用）；V17 无精模装配，仅复位引用 */
  function disposeSingle() {
    focusB = null;
  }
  function returnOverview() {
    if (camTween) return false;
    if (mode === 'overview') {
      if (netView === 'wifi') {
        var top0 = wifiTopPose(); netTransition = { from: 'wifi', to: 'wifi' };
        controls.maxDistance = Math.max(380, top0.dist * 1.35);
        flyTo(top0.pos, top0.tgt, REDUCED ? 1 : 1200, finishNetTransition);
      } else fitOverview(false);
      return true;
    }
    mode = 'flying';
    controls.enabled = false;
    disposeSingle();
    controls.minDistance = 16; controls.maxDistance = 380;
    buildings.forEach(function (x) {
      x.targetDim = 1;
      x.label.visible = true;
    });
    hideNetworkPanel();
    if (netView === 'wifi') {
      var top = wifiTopPose(); netTransition = { from: 'wifi', to: 'wifi' };
      controls.minPolarAngle = 0.005; controls.maxDistance = Math.max(380, top.dist * 1.35);
      flyTo(top.pos, top.tgt, REDUCED ? 1 : 1200, function () { mode = 'overview'; finishNetTransition(); updateStats(); });
    } else fitOverview(false, function () { mode = 'overview'; updateStats(); });
    setBackBtn(false);
  }
  function showDetailCard(b) {
    var card = document.getElementById('twinOverviewCard');
    if (!card) { card = document.createElement('div'); card.id = 'twinOverviewCard'; card.className = 'twin-overview-card'; host.appendChild(card); }
    var status = b.color === 'green' ? '畅通' : b.color === 'yellow' ? '较拥挤' : '拥挤';
    card.innerHTML = '<b>' + esc(b.name) + '</b><span>🔥 ' + (b.crowd || 0) + ' 人 · ' + status + '</span><i class="card-x" id="ovCardX">✕</i>';
    card.hidden = false;
    document.getElementById('ovCardX').addEventListener('click', function () { card.hidden = true; });
    setTimeout(function () { if (document.getElementById('ovCardX')) card.hidden = true; }, 2600);
  }

  /* ================= 网络面板（DOM 复用 V12 类名） ================= */
  function renderNetworkPanel(b) {
    var el = document.getElementById('twinNetworkPanel');
    if (!el) { el = document.createElement('div'); el.id = 'twinNetworkPanel'; el.className = 'twin-network-panel'; host.appendChild(el); }
    var html = '';
    if (b.kind === 'canteen' && lifeData) {
      var c = null; (lifeData.canteens || []).forEach(function (x) { if (x.spotId === b.spotId) c = x; });
      if (c) {
        el.innerHTML = '<b>🍚 ' + esc(b.name) + '</b><div class="net-floors" id="netFloors"></div><div class="net-win-grid" id="netWinGrid"></div>';
        el.hidden = false;
        function drawWin(f) {
          var fl = null; c.floors.forEach(function (x) { if (x.floor === f) fl = x; });
          if (!fl) return;
          document.getElementById('netWinGrid').innerHTML = fl.windows.map(function (w) {
            var tier = w.crowd <= 60 ? 'g' : (w.crowd <= 85 ? 'y' : 'r');
            return '<span class="net-window ' + tier + '" title="' + esc(w.name) + '">' + w.crowd + '</span>';
          }).join('');
          document.getElementById('netFloors').innerHTML = c.floors.map(function (fl2) {
            return '<button class="net-floor' + (fl2.floor === f ? ' on' : '') + '" data-floor="' + fl2.floor + '">' + fl2.floor + 'F</button>';
          }).join('');
          document.getElementById('netFloors').querySelectorAll('.net-floor').forEach(function (fb) { fb.addEventListener('click', function () { drawWin(+fb.getAttribute('data-floor')); }); });
        }
        drawWin(1);
        return;
      }
    } else if (b.kind === 'express' && lifeData) {
      var ex = null; (lifeData.expresses || []).forEach(function (x) { if (x.spotId === b.spotId) ex = x; });
      if (ex) { html = '<b>📦 ' + esc(b.name) + '</b><div class="net-exp"><span>取件 <b>' + ex.pickup + '%</b></span><span>寄件 <b>' + ex.delivery + '%</b></span></div>'; }
    } else if (b.kind === 'academic' && eduData) {
      var t = null; (eduData.teachings || []).forEach(function (x) { if (x.spotId === b.spotId) t = x; });
      if (t) {
        el.innerHTML = '<b>🏫 ' + esc(b.name) + '</b><div class="net-floors" id="netFloors"></div><div class="net-zones" id="netZones"></div>';
        el.hidden = false;
        function drawZone(f) {
          var fl = null; t.floors.forEach(function (x) { if (x.floor === f) fl = x; });
          if (!fl) return;
          document.getElementById('netZones').innerHTML = fl.zones.map(function (z) {
            return '<div class="net-zone"><span>' + esc(z.name) + '</span><b>' + z.open + '/' + z.total + '</b><i style="width:' + Math.round(z.open / z.total * 100) + '%"></i></div>';
          }).join('');
          document.getElementById('netFloors').innerHTML = t.floors.map(function (fl2) {
            return '<button class="net-floor' + (fl2.floor === f ? ' on' : '') + '" data-floor="' + fl2.floor + '">' + fl2.floor + 'F</button>';
          }).join('');
          document.getElementById('netFloors').querySelectorAll('.net-floor').forEach(function (fb) { fb.addEventListener('click', function () { drawZone(+fb.getAttribute('data-floor')); }); });
        }
        drawZone(1);
        return;
      }
    } else if (b.kind === 'library' && eduData && eduData.library) {
      var lib = eduData.library;
      html = '<b>📚 ' + esc(b.name) + (lib.exam ? '<i class="net-exam">考试周</i>' : '') + '</b>' + lib.studyRooms.map(function (r) {
        var tier = r.crowd <= 60 ? 'g' : (r.crowd <= 85 ? 'y' : 'r');
        return '<div class="net-room"><span>' + esc(r.name) + '</span><b class="' + tier + '">' + r.crowd + '%</b><i>余 ' + r.openSeats + ' 座</i></div>';
      }).join('');
    } else { el.hidden = true; return; }
    el.innerHTML = html; el.hidden = false;
  }
  function hideNetworkPanel() { var el = document.getElementById('twinNetworkPanel'); if (el) el.hidden = true; }
  function renderRiskPanel(risk) {
    var el = document.getElementById('twinNetworkPanel');
    if (!el) { el = document.createElement('div'); el.id = 'twinNetworkPanel'; host.appendChild(el); }
    el.className = 'twin-network-panel twin-warning-3d-panel';
    var counts = { high: 0, medium: 0, low: 0 };
    warningObjs.levels.forEach(function (x) { counts[x.level]++; });
    el.innerHTML = '<b>🛡 预警监控 <span class="risk-model-tag">模型推演</span></b>' +
      '<div class="twin-warning-counts"><span class="high">高 ' + counts.high + '</span><span class="medium">中 ' + counts.medium + '</span><span class="low">低 ' + counts.low + '</span></div>' +
      '<p>图钉按踩踏 / 火灾最高风险等级着色</p><p>' + (LOWEND ? '低端机：仅图钉变色' : REDUCED ? '减少动态：静态风险光圈' : '高风险光圈 2 秒呼吸 · 中风险静态') + '</p>' +
      '<small>事前数学模型推演，非真实监测，不构成报警</small>';
    el.hidden = false;
  }
  function renderLayerPanel() {
    var el = document.getElementById('twinLayerPanel');
    if (!el) { el = document.createElement('div'); el.id = 'twinLayerPanel'; el.className = 'twin-layer-panel'; host.appendChild(el); }
    var defs = [['flow', '人流'], ['wifi', '云团'], ['traffic', '交通'], ['flag', '旗帜'], ['pin', '图钉']];
    el.innerHTML = '<b>🗺 全网叠加</b>' + defs.map(function (d) {
      return '<button type="button" class="layer-chip' + (layerFlags[d[0]] ? ' on' : '') + '" data-layer="' + d[0] + '">' + d[1] + '</button>';
    }).join('');
    el.hidden = false;
    el.querySelectorAll('[data-layer]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var key2 = btn.getAttribute('data-layer');
        layerFlags[key2] = !layerFlags[key2];
        btn.classList.toggle('on', layerFlags[key2]);
        applyLayerFlags();
      });
    });
  }
  function applyLayerFlags() {
    if (flowObjs) flowObjs.group.visible = !!layerFlags.flow;
    if (pinLayer) pinLayer.visible = !!layerFlags.pin;
    if (wifiLayer) wifiLayer.visible = !!layerFlags.wifi && (netView === 'wifi' || netView === 'all');
    if (trafficObjs) trafficObjs.group.visible = !!layerFlags.traffic;
    buildings.forEach(function (b) { if (b.flag) b.flag.visible = !!layerFlags.flag; });
  }

  /* ================= 用户主动天气：晴 / 雨夜 / 雪（不随时间轴自动昼夜） ================= */
  var weather = { condition: 'sunny', rain: 0, snow: 0, targetRain: 0, targetSnow: 0,
    group: null, rainLines: null, snowPoints: null, rainSpeed: null, snowSpeed: null, snowPhase: null,
    bounds: null, lastSnow: -1 };
  var weatherFogNear = 160, weatherFogFar = 470;
  var _weatherFog = new THREE.Color(), _weatherTmp = new THREE.Color(), _weatherWhite = new THREE.Color('#edf6ff');
  function disposeWeather() {
    if (!weather.group) return;
    if (scene) scene.remove(weather.group);
    weather.group.traverse(function (o) { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
    weather.group = null; weather.rainLines = null; weather.snowPoints = null;
  }
  function buildWeather() {
    disposeWeather();
    weather.lastSnow = -1;
    if (!scene) return;
    var bb = currentBBox(), minX = bb.minX - 8, maxX = bb.maxX + 8, minZ = bb.minZ - 8, maxZ = bb.maxZ + 8;
    weather.bounds = { minX: minX, maxX: maxX, minZ: minZ, maxZ: maxZ };
    weather.group = new THREE.Group(); scene.add(weather.group);
    var rnd = K.mulberry32(K.hashSeed(campus + ':v18-weather'));
    var rainPos = new Float32Array(80 * 6); weather.rainSpeed = new Float32Array(80);
    for (var i = 0; i < 80; i++) {
      var x = minX + rnd() * (maxX - minX), y = 2 + rnd() * 32, z = minZ + rnd() * (maxZ - minZ), k = i * 6;
      rainPos[k] = x; rainPos[k + 1] = y; rainPos[k + 2] = z;
      rainPos[k + 3] = x + 0.12; rainPos[k + 4] = y - 1.35; rainPos[k + 5] = z;
      weather.rainSpeed[i] = 12 + rnd() * 7;
    }
    var rainGeo = new THREE.BufferGeometry(); rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
    weather.rainLines = new THREE.LineSegments(rainGeo, new THREE.LineBasicMaterial({ color: 0xa8d9ff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    weather.rainLines.frustumCulled = false; weather.rainLines.visible = false; weather.group.add(weather.rainLines);
    var snowPos = new Float32Array(60 * 3); weather.snowSpeed = new Float32Array(60); weather.snowPhase = new Float32Array(60);
    for (var j = 0; j < 60; j++) {
      snowPos[j * 3] = minX + rnd() * (maxX - minX); snowPos[j * 3 + 1] = 2 + rnd() * 30; snowPos[j * 3 + 2] = minZ + rnd() * (maxZ - minZ);
      weather.snowSpeed[j] = 0.8 + rnd() * 1.2; weather.snowPhase[j] = rnd() * 6.28;
    }
    var snowGeo = new THREE.BufferGeometry(); snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
    if (!_particleTex) _particleTex = particleTex();
    weather.snowPoints = new THREE.Points(snowGeo, new THREE.PointsMaterial({ color: 0xf3f8ff, size: 0.7, map: _particleTex, transparent: true, opacity: 0, depthWrite: false, sizeAttenuation: true, toneMapped: false }));
    weather.snowPoints.frustumCulled = false; weather.snowPoints.visible = false; weather.group.add(weather.snowPoints);
  }
  function setWeather(condition) {
    var c = String(condition || 'sunny').toLowerCase();
    if (c === 'rain' || c === 'rainy' || c === '雨' || c === '雨夜') c = 'rain';
    else if (c === 'snow' || c === 'snowy' || c === '雪' || c === '雪天') c = 'snow';
    else c = 'sunny';
    if (weather.condition === c && mounted) return true;
    weather.condition = c;
    weather.targetRain = c === 'rain' ? 1 : 0;
    weather.targetSnow = c === 'snow' ? 1 : 0;
    if (mounted && !weather.group) buildWeather();
    if (eduData) applyLightRate(eduData);
    return true;
  }
  function mixSnowMaterial(m, amount) {
    if (!m || !m.color) return;
    if (!m.userData.weatherBaseColor) m.userData.weatherBaseColor = m.color.clone();
    m.color.copy(m.userData.weatherBaseColor).lerp(_weatherWhite, amount * 0.2);
  }
  function updateWeatherMaterials() {
    if (Math.abs(weather.lastSnow - weather.snow) > 0.005) {
      buildings.forEach(function (b) {
        b.mats.forEach(function (m) { if (m.userData && m.userData.role === 'roof') mixSnowMaterial(m, weather.snow); });
      });
      if (world) world.traverse(function (o) {
        if (o.material && o.material.userData && o.material.userData.weatherKind === 'tree') mixSnowMaterial(o.material, weather.snow);
      });
      weather.lastSnow = weather.snow;
    }
    if (groundMaterial) groundMaterial.roughness = 0.45 - weather.rain * 0.25;
  }
  function updateWeather(dt, now) {
    var step = dt / 0.8, dr = weather.targetRain - weather.rain, ds = weather.targetSnow - weather.snow;
    weather.rain += Math.sign(dr) * Math.min(Math.abs(dr), step);
    weather.snow += Math.sign(ds) * Math.min(Math.abs(ds), step);
    var wantNight = weather.rain > 0.45;
    if (nightMix !== wantNight) applyNightSky(wantNight);
    exposureScale = 1 - weather.rain * 0.15 - weather.snow * 0.05;
    if (LOWEND && renderer) renderer.toneMappingExposure = fx.exposure * exposureScale;
    if (scene.fog) {
      scene.fog.near = weatherFogNear / (1 + weather.rain * 0.4);
      scene.fog.far = weatherFogFar / (1 + weather.rain * 0.4);
      _weatherFog.set(theme.fog);
      if (weather.rain > 0) { _weatherTmp.set(theme.fogNight); _weatherFog.lerp(_weatherTmp, weather.rain); _weatherTmp.set('#7898bb'); _weatherFog.lerp(_weatherTmp, weather.rain * 0.24); }
      if (weather.snow > 0) { _weatherTmp.set('#dce8f2'); _weatherFog.lerp(_weatherTmp, weather.snow * 0.85); }
      scene.fog.color.copy(_weatherFog);
    }
    updateWeatherMaterials();
    if (!weather.group || !weather.bounds) return;
    var b = weather.bounds;
    weather.rainLines.visible = weather.rain > 0.01;
    weather.rainLines.material.opacity = weather.rain * 0.58;
    if (weather.rainLines.visible && !REDUCED) {
      var rp = weather.rainLines.geometry.attributes.position.array;
      for (var i = 0; i < 80; i++) {
        var k = i * 6, fall = weather.rainSpeed[i] * dt, wind = dt * 1.6;
        rp[k + 1] -= fall; rp[k + 4] -= fall; rp[k] += wind; rp[k + 3] += wind;
        if (rp[k + 4] < 0) {
          var ny = 26 + (i % 8), nx = rp[k] > b.maxX ? b.minX : rp[k];
          rp[k] = nx; rp[k + 1] = ny; rp[k + 3] = nx + 0.12; rp[k + 4] = ny - 1.35;
        }
      }
      weather.rainLines.geometry.attributes.position.needsUpdate = true;
    }
    weather.snowPoints.visible = weather.snow > 0.01;
    weather.snowPoints.material.opacity = weather.snow * 0.88;
    if (weather.snowPoints.visible && !REDUCED) {
      var sp = weather.snowPoints.geometry.attributes.position.array;
      for (var j = 0; j < 60; j++) {
        var p = j * 3;
        sp[p + 1] -= weather.snowSpeed[j] * dt;
        sp[p] += Math.sin(now * 0.0012 + weather.snowPhase[j]) * dt * 0.35;
        if (sp[p + 1] < 0) sp[p + 1] = 25 + (j % 7);
        if (sp[p] < b.minX) sp[p] = b.maxX; else if (sp[p] > b.maxX) sp[p] = b.minX;
      }
      weather.snowPoints.geometry.attributes.position.needsUpdate = true;
    }
  }

  /* ================= E3 confirmed 处置叠加层（广播 / 疏散 / AED） ================= */
  function disposeResponseRoot(root) {
    if (!root) return;
    root.traverse(function (o) {
      if (o.geometry) o.geometry.dispose();
      var ms = Array.isArray(o.material) ? o.material : [o.material];
      ms.forEach(function (m) { if (m) m.dispose(); });
    });
    if (scene) scene.remove(root);
  }
  function clearResponse(silent) {
    if (!responseObjs) return;
    disposeResponseRoot(responseObjs.group);
    responseObjs = null;
    buildings.forEach(function (b) { b.targetDim = 1; });
    if (!silent) updateStats();
  }
  function responseBuilding(spotId) {
    for (var i = 0; i < buildings.length; i++) if (buildings[i].spotId === spotId) return buildings[i];
    return null;
  }
  function resolveResponseAsset(asset) {
    var b = responseBuilding(asset.spotId); if (!b) return null;
    var dx = asset.pos && isFinite(+asset.pos.dx) ? +asset.pos.dx : 0;
    var dz = asset.pos && isFinite(+asset.pos.dz) ? +asset.pos.dz : 0;
    var x = b.x + dx * S, z = b.z + dz * S, out = {};
    for (var k in asset) out[k] = asset[k];
    out.building = b; out.x = x; out.z = z; out.mx = x / S; out.mz = z / S;
    return out;
  }
  function solidResponseBuilding(b) { return b && ['gate', 'stadium', 'scenic'].indexOf(b.kind) < 0; }
  function localBuildingPoint(x, z, b) {
    /* THREE y 旋转变换的逆矩阵；与 responseBuildingCorners 的正变换严格互逆。 */
    var dx = x - b.x, dz = z - b.z, a = b.def.rot || 0, cs = Math.cos(a), sn = Math.sin(a);
    return { x: cs * dx - sn * dz, z: sn * dx + cs * dz };
  }
  function responseFootprints(b) {
    return campus === 'fenglin' && b.footprints && b.footprints.length ? b.footprints : null;
  }
  function pointNearResponsePolygon(x, z, poly, margin) {
    if (!poly || poly.length < 3) return false;
    if (pointInPoly(x, z, poly)) return true;
    if (!(margin > 0)) return false;
    for (var i = 0; i < poly.length; i++) {
      var a = poly[i], b = poly[(i + 1) % poly.length];
      if (distToSeg(x, z, a[0], a[1], b[0], b[1]) <= margin) return true;
    }
    return false;
  }
  function responseSegmentParameter(a, b, c, d) {
    var rx = b[0] - a[0], rz = b[1] - a[1], sx = d[0] - c[0], sz = d[1] - c[1];
    var den = rx * sz - rz * sx;
    if (Math.abs(den) < 1e-10) return null;
    var qx = c[0] - a[0], qz = c[1] - a[1];
    var t = (qx * sz - qz * sx) / den, u = (qx * rz - qz * rx) / den;
    return t >= -1e-8 && t <= 1 + 1e-8 && u >= -1e-8 && u <= 1 + 1e-8 ? Math.max(0, Math.min(1, t)) : null;
  }
  function segmentResponsePolygonHit(a, b, poly, margin) {
    var t = Infinity;
    for (var i = 0; i < poly.length; i++) {
      var c = poly[i], d = poly[(i + 1) % poly.length];
      var hit = responseSegmentParameter(a, b, c, d);
      if (hit !== null) t = Math.min(t, hit);
      if (margin > 0) {
        var distance = Math.min(distToSeg(a[0], a[1], c[0], c[1], d[0], d[1]),
          distToSeg(b[0], b[1], c[0], c[1], d[0], d[1]),
          distToSeg(c[0], c[1], a[0], a[1], b[0], b[1]),
          distToSeg(d[0], d[1], a[0], a[1], b[0], b[1]));
        if (distance <= margin && !isFinite(t)) t = 0;
      }
    }
    if (pointInPoly(a[0], a[1], poly) || pointInPoly(b[0], b[1], poly)) t = 0;
    return isFinite(t) ? { t: t } : null;
  }
  function offsetResponsePolygon(poly, margin) {
    var signedArea = 0;
    for (var i = 0; i < poly.length; i++) {
      var p = poly[i], q = poly[(i + 1) % poly.length];
      signedArea += p[0] * q[1] - q[0] * p[1];
    }
    var sign = signedArea >= 0 ? 1 : -1, lines = [];
    for (var j = 0; j < poly.length; j++) {
      var a = poly[j], b = poly[(j + 1) % poly.length];
      var dx = b[0] - a[0], dz = b[1] - a[1], length = Math.hypot(dx, dz) || 1;
      var normal = [sign * dz / length * margin, -sign * dx / length * margin];
      lines.push({ a: [a[0] + normal[0], a[1] + normal[1]], b: [b[0] + normal[0], b[1] + normal[1]], normal: normal });
    }
    return poly.map(function (p, k) {
      var previous = lines[(k + lines.length - 1) % lines.length], current = lines[k];
      var r = [previous.b[0] - previous.a[0], previous.b[1] - previous.a[1]], s = [current.b[0] - current.a[0], current.b[1] - current.a[1]];
      var den = r[0] * s[1] - r[1] * s[0];
      if (Math.abs(den) < 1e-9) {
        var nx = previous.normal[0] + current.normal[0], nz = previous.normal[1] + current.normal[1], length = Math.hypot(nx, nz) || 1;
        return [p[0] + nx / length * margin, p[1] + nz / length * margin];
      }
      var qx = current.a[0] - previous.a[0], qz = current.a[1] - previous.a[1];
      var t = (qx * s[1] - qz * s[0]) / den;
      return [previous.a[0] + r[0] * t, previous.a[1] + r[1] * t];
    });
  }
  function pointInResponseBuilding(x, z, b, margin) {
    if (!solidResponseBuilding(b)) return false;
    var m = margin == null ? 0.55 : margin, footprints = responseFootprints(b);
    if (footprints) return footprints.some(function (poly) { return pointNearResponsePolygon(x, z, poly, m); });
    var p = localBuildingPoint(x, z, b);
    return Math.abs(p.x) <= b.def.w / 2 + m && Math.abs(p.z) <= b.def.d / 2 + m;
  }
  function segmentBuildingHit(a, b, bld, margin) {
    if (!solidResponseBuilding(bld)) return null;
    var m = margin == null ? 0.65 : margin, footprints = responseFootprints(bld);
    if (footprints) {
      var closest = null;
      footprints.forEach(function (poly) {
        var hit = segmentResponsePolygonHit(a, b, poly, m);
        if (hit && (!closest || hit.t < closest.t)) closest = hit;
      });
      return closest ? { building: bld, t: closest.t } : null;
    }
    var p = localBuildingPoint(a[0], a[1], bld), q = localBuildingPoint(b[0], b[1], bld);
    var minX = -bld.def.w / 2 - m, maxX = bld.def.w / 2 + m;
    var minZ = -bld.def.d / 2 - m, maxZ = bld.def.d / 2 + m, dx = q.x - p.x, dz = q.z - p.z;
    var t0 = 0, t1 = 1;
    function slab(origin, delta, min, max) {
      if (Math.abs(delta) < 0.000001) return origin >= min && origin <= max;
      var a1 = (min - origin) / delta, a2 = (max - origin) / delta;
      if (a1 > a2) { var tmp = a1; a1 = a2; a2 = tmp; }
      t0 = Math.max(t0, a1); t1 = Math.min(t1, a2); return t1 >= t0;
    }
    if (!slab(p.x, dx, minX, maxX) || !slab(p.z, dz, minZ, maxZ)) return null;
    if (t1 < 0.015 || t0 > 0.985) return null;
    return { building: bld, t: Math.max(0, t0) };
  }
  function firstSegmentHit(a, b, margin) {
    var hit = null;
    buildings.forEach(function (bld) {
      var h = segmentBuildingHit(a, b, bld, margin);
      if (h && (!hit || h.t < hit.t)) hit = h;
    });
    return hit;
  }
  function responseSegmentClear(a, b, margin) { return !firstSegmentHit(a, b, margin); }
  function responseBuildingCorners(margin) {
    var pts = [];
    buildings.forEach(function (b) {
      if (!solidResponseBuilding(b)) return;
      var footprints = responseFootprints(b);
      if (footprints) {
        footprints.forEach(function (poly) { offsetResponsePolygon(poly, margin).forEach(function (p) { pts.push(p); }); });
        return;
      }
      var hx = b.def.w / 2 + margin, hz = b.def.d / 2 + margin, a = b.def.rot || 0, cs = Math.cos(a), sn = Math.sin(a);
      [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]].forEach(function (p) {
        pts.push([b.x + cs * p[0] + sn * p[1], b.z - sn * p[0] + cs * p[1]]);
      });
    });
    return pts;
  }
  /* 仅对穿楼的既有路网段补最短的楼外绕行；主路径仍来自既有 routePath/Dijkstra。 */
  function detourResponseSegment(a, b) {
    var nodes = [a, b].concat(responseBuildingCorners(1.0)), n = nodes.length, dist = new Array(n), prev = new Array(n), used = new Array(n);
    for (var i = 0; i < n; i++) { dist[i] = Infinity; prev[i] = -1; used[i] = false; }
    dist[0] = 0;
    for (var step = 0; step < n; step++) {
      var u = -1, best = Infinity;
      for (var j = 0; j < n; j++) if (!used[j] && dist[j] < best) { best = dist[j]; u = j; }
      if (u < 0 || u === 1) break;
      used[u] = true;
      for (var v = 0; v < n; v++) {
        /* 与节点吸附、最终碰撞检查统一使用 0.65，避免合法起点被更严格的绕行边距封死。 */
        if (v === u || used[v] || !responseSegmentClear(nodes[u], nodes[v], 0.65)) continue;
        var nd = dist[u] + Math.hypot(nodes[v][0] - nodes[u][0], nodes[v][1] - nodes[u][1]);
        if (nd < dist[v]) { dist[v] = nd; prev[v] = u; }
      }
    }
    if (!isFinite(dist[1])) return [a, b];
    var chain = [], cur = 1;
    while (cur >= 0) { chain.unshift(nodes[cur]); cur = prev[cur]; }
    return chain;
  }
  function responsePointBlocked(p, margin) {
    if (!p) return true;
    for (var i = 0; i < buildings.length; i++) {
      if (pointInResponseBuilding(p[0], p[1], buildings[i], margin)) return true;
    }
    return false;
  }
  function sanitizeResponsePath(raw) {
    if (!raw || raw.length < 2) return raw || [];
    /* 自动环路可能把中间节点生成在楼体安全边界内；叠加层跳过这些节点，
       再按原路网的先后顺序做楼外最短绕行，不改旧路网与 Dijkstra。 */
    var points = [raw[0]];
    for (var k = 1; k < raw.length - 1; k++) {
      if (!responsePointBlocked(raw[k], 0.65)) points.push(raw[k]);
    }
    if (raw.length > 1) points.push(raw[raw.length - 1]);
    var out = [points[0]];
    for (var i = 1; i < points.length; i++) {
      var a = out[out.length - 1], b = points[i], chain = responseSegmentClear(a, b, 0.65) ? [a, b] : detourResponseSegment(a, b);
      for (var j = 1; j < chain.length; j++) {
        var last = out[out.length - 1], p = chain[j];
        if (Math.hypot(p[0] - last[0], p[1] - last[1]) > 0.12) out.push(p);
      }
    }
    return out;
  }
  function nearestResponseRoadNode(x, z) {
    var best = null, bd = Infinity, graph = responseRoadGraph || roadGraph;
    if (!graph) return { x: x, z: z };
    graph.nodes.forEach(function (n) {
      var blocked = buildings.some(function (b) { return pointInResponseBuilding(n.x, n.z, b, 0.65); });
      if (blocked) return;
      var d = (n.x - x) * (n.x - x) + (n.z - z) * (n.z - z);
      if (d < bd) { bd = d; best = n; }
    });
    return best || { x: x, z: z };
  }
  function responseNavAnchor(asset) {
    /* Blender围合楼的包围盒中心可能是内院而非出口，不能从该点穿楼连线。
       建筑报警及楼内AED统一接入最近的安全道路节点；开放场地保留原中心。 */
    if (asset.building && responseFootprints(asset.building)) return nearestResponseRoadNode(asset.x, asset.z);
    var open = !responsePointBlocked([asset.x, asset.z], 0.65);
    if (open) return { x: asset.x, z: asset.z };
    return nearestResponseRoadNode(asset.x, asset.z);
  }
  function responseRoute(fromAsset, toAsset) {
    var a = responseNavAnchor(fromAsset), b = responseNavAnchor(toAsset);
    if (Math.hypot(a.x - b.x, a.z - b.z) < 0.2) return { path: [[a.x, a.z], [b.x, b.z]], distanceMeters: 0, safe: true, start: a, end: b };
    var raw = routePath(a.x, a.z, b.x, b.z, responseRoadGraph || roadGraph), path = sanitizeResponsePath(raw), safe = true, collisions = [];
    for (var i = 1; i < path.length; i++) {
      var hit = firstSegmentHit(path[i - 1], path[i], 0.65);
      if (hit) { safe = false; collisions.push({ segment: i - 1, building: hit.building.spotId, t: hit.t, a: path[i - 1], b: path[i] }); }
    }
    return { path: path, distanceMeters: polyLength(path) / S, rawDistanceMeters: polyLength(raw) / S,
      safe: safe, collisions: collisions, start: a, end: b, dijkstra: true };
  }
  function responseBase(kind, alarmId) {
    var same = responseObjs && responseObjs.kind === kind && responseObjs.alarmId === alarmId;
    clearResponse(true);
    var group = new THREE.Group(); group.name = 'E3-' + kind; scene.add(group);
    responseObjs = { kind: kind, alarmId: alarmId, campus: campus, group: group,
      shaderMats: [], flowMats: [], pulses: [], coverage: null, routes: [], route: null };
    return same;
  }
  function responseDiskMaterial(color, staticMode) {
    if (staticMode) return new THREE.MeshBasicMaterial({ color: color, transparent: true, opacity: 0.13,
      side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
    var sm = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(color) } },
      vertexShader: 'varying vec2 vUv; void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
      fragmentShader: [
        'varying vec2 vUv; uniform float uTime; uniform vec3 uColor;',
        'void main(){',
        ' vec2 p=(vUv-0.5)*2.0; float r=length(p); if(r>1.0) discard;',
        ' float feather=1.0-smoothstep(0.70,1.0,r);',
        ' float rim=smoothstep(0.93,0.985,r)*(1.0-smoothstep(0.985,1.0,r));',
        ' float wave=0.5+0.5*sin(r*30.0-uTime*2.4);',
        ' float alpha=feather*(0.075+0.035*wave)+rim*0.28;',
        ' gl_FragColor=vec4(uColor,alpha);',
        '}'
      ].join('\n')
    });
    sm.toneMapped = false; return sm;
  }
  function addResponsePulse(x, z, color, radius) {
    var ring = new THREE.Mesh(new THREE.RingGeometry((radius || 2) * 0.78, radius || 2, 48),
      new THREE.MeshBasicMaterial({ color: color, transparent: true, opacity: 0.72, side: THREE.DoubleSide,
        depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    ring.rotation.x = -Math.PI / 2; ring.position.set(x, 0.34, z); ring.renderOrder = 92;
    responseObjs.group.add(ring); responseObjs.pulses.push(ring); return ring;
  }
  function addResponseMarker(asset, color, labelType) {
    var b = asset.building, y = Math.min(5, (b ? b.topY : 2) + 0.6);
    var marker = new THREE.Group();
    var stem = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.24, 1.4, 8),
      new THREE.MeshBasicMaterial({ color: color, transparent: true, opacity: 0.92, depthTest: false, toneMapped: false }));
    stem.position.y = 0.7; marker.add(stem);
    var head = new THREE.Mesh(labelType === 'aed' ? new THREE.BoxGeometry(0.9, 0.9, 0.32) : new THREE.OctahedronGeometry(0.52, 0),
      new THREE.MeshBasicMaterial({ color: color, transparent: true, opacity: 0.95, depthTest: false,
        blending: THREE.AdditiveBlending, toneMapped: false }));
    head.position.y = 1.65; marker.add(head);
    marker.position.set(asset.x, y, asset.z); marker.renderOrder = 91;
    responseObjs.group.add(marker); return marker;
  }
  function addResponseFlow(path, color) {
    if (!path || path.length < 2) return null;
    var curve = curveFromPts(path, false), ribbon = flattenTube(curve, 0.38, color, { y: 0.34, basic: true, opacity: 0.92 });
    ribbon.material.dispose();
    if (LOWEND || REDUCED) {
      ribbon.material = new THREE.MeshBasicMaterial({ color: color, transparent: true, opacity: 0.9,
        depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
    } else {
      var sm = new THREE.ShaderMaterial({
        transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
        uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(color) } },
        vertexShader: 'varying vec2 vUv; void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
        fragmentShader: [
          'varying vec2 vUv; uniform float uTime; uniform vec3 uColor;',
          'void main(){',
          ' float flow=0.5+0.5*sin((vUv.x*14.0-uTime*2.8)*6.2831853);',
          ' float pulse=smoothstep(0.18,0.92,flow);',
          ' vec3 col=mix(uColor,vec3(0.92,1.0,1.0),pulse*0.72);',
          ' gl_FragColor=vec4(col,0.58+0.42*pulse);',
          '}'
        ].join('\n')
      });
      sm.toneMapped = false; ribbon.material = sm; responseObjs.flowMats.push(sm);
    }
    ribbon.renderOrder = 94; ribbon.frustumCulled = false; responseObjs.group.add(ribbon); return ribbon;
  }
  function focusResponseSpot(spotId) {
    var b = responseBuilding(spotId); if (!b || netTransition) return;
    var d = campus === 'ml_north' ? 68 : 82;
    flyTo(new THREE.Vector3(b.x + d * 0.65, d * 1.05, b.z + d * 0.82), new THREE.Vector3(b.x, 1.5, b.z), REDUCED ? 1 : 700, null);
  }
  function showBroadcastResponse(payload) {
    if (!payload || !window.NetworkData) return null;
    var initial = !responseObjs || responseObjs.alarmId !== payload.alarmId || responseObjs.kind !== 'broadcast';
    responseBase('broadcast', payload.alarmId);
    var bcasts = (payload.bcasts || []).map(resolveResponseAsset).filter(Boolean);
    var evaluationPoints = (payload.evaluationPoints || []).map(resolveResponseAsset).filter(Boolean);
    var coverage = window.NetworkData.calculateBroadcastCoverage(bcasts, evaluationPoints, payload.enabledIds || []);
    var enabled = {}; (payload.enabledIds || []).forEach(function (id) { enabled[id] = true; });
    bcasts.forEach(function (b) {
      var on = !!enabled[b.id], radiusWorld = window.NetworkData.broadcastRadius(b.l0, b.nWalls) * S;
      if (on) {
        var sm = responseDiskMaterial(0x39f28c, LOWEND || REDUCED), disc = new THREE.Mesh(new THREE.PlaneGeometry(radiusWorld * 2, radiusWorld * 2), sm);
        disc.rotation.x = -Math.PI / 2; disc.position.set(b.x, 0.2, b.z); disc.renderOrder = 40;
        responseObjs.group.add(disc); if (sm.uniforms) responseObjs.shaderMats.push(sm);
      }
      var marker = addResponseMarker(b, on ? 0x39f28c : 0x718098, 'broadcast'); marker.userData.broadcastId = b.id;
      b.rMaxMeters = window.NetworkData.broadcastRadius(b.l0, b.nWalls); b.rMaxWorld = radiusWorld; b.enabled = on;
    });
    var blind = {}; coverage.blindIds.forEach(function (id) { blind[id] = true; });
    evaluationPoints.forEach(function (p) {
      if (!blind[p.id]) return;
      var ring = new THREE.Mesh(new THREE.RingGeometry(0.78, 1.04, 32), new THREE.MeshBasicMaterial({ color: 0xff365e,
        transparent: true, opacity: 0.96, side: THREE.DoubleSide, depthTest: false, depthWrite: false,
        blending: THREE.AdditiveBlending, toneMapped: false }));
      ring.rotation.x = -Math.PI / 2; ring.position.set(p.x, 0.42, p.z); ring.renderOrder = 96;
      responseObjs.group.add(ring);
    });
    var incident = responseBuilding(payload.focusSpotId); if (incident) addResponsePulse(incident.x, incident.z, PAL.danger, 2.4);
    responseObjs.coverage = coverage; responseObjs.bcasts = bcasts; responseObjs.evaluationPoints = evaluationPoints;
    if (initial) focusResponseSpot(payload.focusSpotId);
    updateStats();
    return { coverage: coverage, bcasts: bcasts.map(function (b) { return { id: b.id, rMaxMeters: b.rMaxMeters, enabled: b.enabled }; }) };
  }
  function showEvacuationResponse(payload) {
    if (!payload) return null;
    responseBase('evacuation', payload.alarmId);
    var incident = resolveResponseAsset({ spotId: payload.spotId, pos: { dx: 0, dz: 0 } }); if (!incident) return null;
    var routes = [];
    (payload.assemblies || []).forEach(function (a) {
      var target = resolveResponseAsset(a); if (!target) return;
      var route = responseRoute(incident, target);
      routes.push({ id: a.id, name: a.name, spotId: a.spotId, target: target, route: route, distanceMeters: route.distanceMeters, safe: route.safe });
    });
    routes.sort(function (a, b) { return a.distanceMeters - b.distanceMeters || String(a.id).localeCompare(String(b.id)); });
    var chosen = routes[0]; if (!chosen) return null;
    addResponsePulse(incident.x, incident.z, PAL.danger, 2.5); addResponseMarker(incident, PAL.danger, 'incident');
    addResponsePulse(chosen.target.x, chosen.target.z, 0x43f6a0, 2.1); addResponseMarker(chosen.target, 0x43f6a0, 'assembly');
    addResponseFlow(chosen.route.path, 0x5dffdf);
    responseObjs.routes = routes; responseObjs.route = chosen; responseObjs.spotId = payload.spotId;
    focusResponseSpot(payload.spotId); updateStats(); return chosen;
  }
  function showMedicalResponse(payload) {
    if (!payload || !window.NetworkData) return null;
    responseBase('medical', payload.alarmId);
    var incident = resolveResponseAsset({ spotId: payload.spotId, pos: { dx: 0, dz: 0 } }); if (!incident) return null;
    var routes = [];
    (payload.aedStations || []).forEach(function (a) {
      var target = resolveResponseAsset(a); if (!target) return;
      var route = responseRoute(incident, target);
      routes.push({ id: a.id, name: a.name, spotId: a.spotId, target: target, route: route,
        path: route.path, distanceMeters: route.distanceMeters, safe: route.safe });
    });
    routes = window.NetworkData.rankAEDRoutes(routes);
    routes.forEach(function (r, i) { addResponseMarker(r.target, i === 0 ? 0x43f6a0 : 0x53c8ff, 'aed'); });
    var nearest = routes[0] || null;
    if (nearest) { addResponseFlow(nearest.route.path, 0x71ffb0); addResponsePulse(nearest.target.x, nearest.target.z, 0x43f6a0, 1.8); }
    addResponsePulse(incident.x, incident.z, PAL.danger, 2.5); addResponseMarker(incident, PAL.danger, 'incident');
    responseObjs.routes = routes; responseObjs.route = nearest; responseObjs.spotId = payload.spotId;
    focusResponseSpot(payload.spotId); updateStats(); return { nearest: nearest, routes: routes };
  }
  function responseDebugInfo() {
    if (!responseObjs) return { active: false, campus: campus };
    return { active: true, campus: responseObjs.campus, kind: responseObjs.kind, alarmId: responseObjs.alarmId,
      degraded: LOWEND ? 'static-discs' : REDUCED ? 'reduced-static' : 'animated',
      coverage: responseObjs.coverage ? { covered: responseObjs.coverage.covered, total: responseObjs.coverage.total,
        percent: responseObjs.coverage.percent, blindIds: responseObjs.coverage.blindIds.slice() } : null,
      route: responseObjs.route ? { id: responseObjs.route.id, distanceMeters: responseObjs.route.distanceMeters,
        tAEDSeconds: responseObjs.route.tAEDSeconds, safe: responseObjs.route.safe, collisions: responseObjs.route.route.collisions || [],
        path: responseObjs.route.route.path.map(function (p) { return [+p[0].toFixed(3), +p[1].toFixed(3)]; }) } : null,
      routes: responseObjs.routes.map(function (r) { return { id: r.id, distanceMeters: r.distanceMeters,
        tAEDSeconds: r.tAEDSeconds, safe: r.safe, points: r.route.path.length, collisions: r.route.collisions || [] }; }) };
  }
  function updateResponse(now) {
    if (!responseObjs) return;
    if (!REDUCED) {
      responseObjs.shaderMats.forEach(function (m) { if (m.uniforms && m.uniforms.uTime) m.uniforms.uTime.value = now * 0.001; });
      responseObjs.flowMats.forEach(function (m) { m.uniforms.uTime.value = now * 0.001; });
      responseObjs.pulses.forEach(function (r, i) {
        var p = ((now * 0.00055) + i * 0.31) % 1;
        r.scale.setScalar(1 + p * 0.75); r.material.opacity = 0.7 * (1 - p);
      });
    }
  }

  /* ================= 主循环 ================= */
  function loop(now) {
    if (!mounted || disposed) return;
    if (!active) { rafId = null; return; }
    rafId = requestAnimationFrame(loop);
    var rawDt = Math.max(0, (now - (loop._last || now)) / 1000);
    var dt = Math.min(0.05, rawDt); loop._last = now;
    updateFpsGuard(rawDt);
    updateTraffic(dt);
    if (highlightRing) {
      if (now >= highlightUntil) clearHighlightRing();
      else {
        var hp = 1 + Math.sin(now * 0.009) * 0.08;
        highlightRing.scale.set(hp, hp, 1);
        highlightRing.material.opacity = 0.62 + Math.sin(now * 0.009) * 0.26;
      }
    }
    /* 天气仅响应用户主动切换；时间轴不再自动改变三维昼夜。 */
    updateWeather(Math.min(0.25, rawDt), now);
    for (var wi = 0; wi < waterObjs.length; wi++) {
      var wu = waterObjs[wi].material.uniforms;
      if (wu && wu['time']) wu['time'].value += dt * 0.5;
    }
    if (gridMat) gridMat.uniforms.uTime.value = now * 0.001;
    updateParticles(dt, now);
    updateScan(now);
    /* 相机缓动 */
    if (camTween) {
      var k = Math.min(1, (now - camTween.t0) / camTween.dur);
      var e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      camera.position.lerpVectors(camTween.fromPos, camTween.toPos, e);
      controls.target.lerpVectors(camTween.fromTgt, camTween.toTgt, e);
      if (k >= 1) {
        var cb = camTween.onDone;
        camTween = null;
        controls.enabled = true;
        if (cb) cb();
        updateStats();
      }
    }
    /* POI 图钉：总览显示、随图层开关、低角度飞近隐藏；压暗楼隐藏图钉 */
    if (pinLayer) {
      var pinDist = camera.position.distanceTo(controls.target);
      var showPins = layerFlags.pin && (mode === 'overview') && pinDist > 45 && netView !== 'emergency-view';
      for (var pi2 = 0; pi2 < pinLayer.children.length; pi2++) {
        var pn = pinLayer.children[pi2];
        pn.visible = showPins && pn.userData.dimHide !== true;
        if (pn.visible && !REDUCED) pn.position.y = pn.userData.baseY + Math.sin(now * 0.0022 + pn.userData.phase) * 0.3;
      }
    }
    /* V17 标识：恒定屏幕尺寸（任何视距都可读）+ 屏幕空间贪心去重叠，
       优先级 悬停 > 焦点 > 大体量 > 近相机；被挡者隐藏，避免标牌互相压字 */
    var cvH = renderer.domElement.clientHeight || 1, cvW = renderer.domElement.clientWidth || 1;
    var kLbl = 2 * Math.tan(camera.fov * Math.PI / 360) / cvH;
    var lblW = cvW < 760 ? 128 : 150, lblH = lblW / 4;
    var cands = [];
    buildings.forEach(function (b) {
      if (!b.label) return;
      if (b.dim < 0.6) { b.label.visible = false; return; }
      var dCam = camera.position.distanceTo(b.label.position);
      var wWorld = lblW * kLbl * dCam;
      b.label.scale.set(wWorld, wWorld / 4, 1);
      _lblV.copy(b.label.position).project(camera);
      if (_lblV.z < -1 || _lblV.z > 1) { b.label.visible = false; return; }
      cands.push({ b: b, cx: (_lblV.x * 0.5 + 0.5) * cvW, cy: (-_lblV.y * 0.5 + 0.5) * cvH,
        prio: b === hoverB ? 0 : b === focusB ? 1 : b.def.w >= 6 ? 2 : 3, d: dCam });
    });
    cands.sort(function (a, b2) { return a.prio - b2.prio || a.d - b2.d; });
    var placed = [];
    cands.forEach(function (c) {
      var x0 = c.cx - lblW / 2 - 4, x1 = c.cx + lblW / 2 + 4, y0 = c.cy - lblH / 2 - 3, y1 = c.cy + lblH / 2 + 3;
      var ok = true;
      for (var i = 0; i < placed.length; i++) {
        var p = placed[i];
        if (x0 < p.x1 && x1 > p.x0 && y0 < p.y1 && y1 > p.y0) { ok = false; break; }
      }
      if (ok) placed.push({ x0: x0, x1: x1, y0: y0, y1: y1 });
      if (c.b.label.visible !== ok) c.b.label.visible = ok;
    });
    /* 旗帜轻摆 + 标签拾取态放大 */
    if (!REDUCED) {
      var sway = Math.sin(now / 620) * 0.14;
      buildings.forEach(function (b) {
        if (!b.flag.visible) return;
        var fm = b.flag.userData.flagMesh;
        fm.rotation.y = -0.16 + sway * (0.7 + (b.phase % 1) * 0.6);
        fm.rotation.z = Math.sin(now / 800 + b.phase) * 0.05;
      });
    }
    /* 压暗/恢复过渡（0.35s 平滑） */
    buildings.forEach(function (b) {
      if (Math.abs(b.dim - b.targetDim) > 0.004) {
        b.dim += (b.targetDim - b.dim) * Math.min(1, dt * 5);
        var op = Math.max(0.1, b.dim);
        for (var mi = 0; mi < b.mats.length; mi++) {
          var mm = b.mats[mi];
          mm.transparent = op < 0.98;
          mm.opacity = op;
          mm.depthWrite = op > 0.6;
        }
      }
      if (b.pin) b.pin.userData.dimHide = b.dim < 0.5;
    });
    /* V17 描边随视距衰减：远景只留淡轮廓（楼体读作实体），近景恢复全息描边 */
    var cdNow = camera.position.distanceTo(controls.target);
    var edgeAtten = Math.max(0.3, Math.min(1, 110 / Math.max(40, cdNow)));
    buildings.forEach(function (b) {
      if (!b.edgeMats) return;
      var eo = fx.edge * edgeAtten * Math.max(0.15, b.dim);
      for (var ei = 0; ei < b.edgeMats.length; ei++) b.edgeMats[ei].opacity = eo;
    });
    /* wifi 云团时间 uniforms + 竖立 billboard 面向相机 */
    if (netView === 'wifi' || netView === 'all') {
      wifiLayer.children.forEach(function (c2) {
        if (c2.userData.mat) {
          c2.userData.mat.uniforms.uTime.value = now * 0.001;
          c2.userData.mat.uniforms.uAlphaScale.value = (netView === 'wifi' && mode === 'overview') ? 0.2 : 0.8;
        }
        if (!REDUCED) c2.lookAt(camera.position);
      });
    }
    /* 预警高风险光圈：唯一 RAF 驱动，uTime 以秒计，fract(uTime*0.5) 严格 2 秒周期。 */
    if (!REDUCED && netView === 'emergency') {
      warningObjs.rings.forEach(function (m) {
        if (m.userData.warningShader) m.userData.warningShader.uniforms.uTime.value = now * 0.001;
      });
    }
    /* 应急脉冲 */
    if (emergencyObjs) {
      var el2 = now - emergencyObjs.t0;
      emergencyObjs.rings.forEach(function (r2, i) {
        var p = ((el2 / 1300) + i * 0.5) % 1;
        r2.scale.setScalar(1 + p * 1.7);
        r2.material.opacity = 0.55 * (1 - p);
      });
      emergencyObjs.ribbons.forEach(function (m, i) { m.material.opacity = 0.6 + Math.sin(now * 0.004 + i) * 0.25; });
    }
    /* E3 声波 / 流动路径 / 脉冲统一挂本 RAF，低端机与减少动态均为静态。 */
    updateResponse(now);
    /* 时间轴只驱动数据（旗帜/亮灯/云团/面板）；画面走 HDR 辉光管线 */
    controls.update();
    renderFrame();
    if ((loop._f = (loop._f || 0) + 1) % 128 === 0) updateStats();
  }
  function updateStats() {
    if (!scene) return;
    var tris = 0, meshes = 0, n = 0;
    scene.traverse(function (o) {
      if (o.isMesh) {
        meshes++;
        if (o.geometry && o.geometry.attributes && o.geometry.attributes.position) tris += Math.floor(o.geometry.attributes.position.count / 3);
      }
    });
    buildings.forEach(function (b) { if (b.group.visible) n++; });
    var wc = { high: 0, medium: 0, low: 0 }, pinCount = 0;
    warningObjs.levels.forEach(function (x) { wc[x.level]++; });
    Object.keys(warningObjs.byId).forEach(function (id) { if (warningObjs.byId[id].pin) pinCount++; });
    window.__twin3dStats = {
      mode: mode, buildings: n, triangles: tris, meshes: meshes,
      warnings: {
        campus: campus, minute: warningMinute, high: wc.high, medium: wc.medium, low: wc.low,
        rings: warningObjs.rings.length,
        highRings: warningObjs.rings.filter(function (m) { return m.userData.warningLevel === 'high'; }).length,
        mediumRings: warningObjs.rings.filter(function (m) { return m.userData.warningLevel === 'medium'; }).length,
        pins: pinCount, lowend: LOWEND, reducedMotion: REDUCED,
        degraded: LOWEND ? 'pins-only' : REDUCED ? 'static-rings' : 'full', webgl: true
      },
      response: responseObjs ? { campus: responseObjs.campus, kind: responseObjs.kind, alarmId: responseObjs.alarmId,
        degraded: LOWEND ? 'static-discs' : REDUCED ? 'reduced-static' : 'animated',
        coverage: responseObjs.coverage ? { covered: responseObjs.coverage.covered, total: responseObjs.coverage.total,
          percent: responseObjs.coverage.percent, blind: responseObjs.coverage.blindIds.length } : null,
        route: responseObjs.route ? { id: responseObjs.route.id, distanceMeters: responseObjs.route.distanceMeters,
          tAEDSeconds: responseObjs.route.tAEDSeconds || null, safe: responseObjs.route.safe } : null } : { active: false, campus: campus }
    };
  }
  function onResize() {
    if (!renderer || !host || host.clientWidth < 2 || host.clientHeight < 2) return;
    camera.aspect = Math.max(0.2, host.clientWidth / Math.max(1, host.clientHeight));
    camera.updateProjectionMatrix();
    renderer.setSize(host.clientWidth, host.clientHeight);
    resizeBloom();
    if (netView === 'wifi' && mode === 'overview' && !camTween && !netTransition) {
      var top = wifiTopPose(); camera.position.copy(top.pos); controls.target.copy(top.tgt); controls.update();
    }
  }
  function enter() { active = true; document.body.classList.add('twin-live'); if (!rafId) { loop._last = performance.now(); rafId = requestAnimationFrame(loop); } }
  function leave() { active = false; clearResponse(true); document.body.classList.remove('twin-live'); }

  function clearHighlightRing() {
    if (!highlightRing) return;
    if (scene) scene.remove(highlightRing);
    highlightRing.geometry.dispose(); highlightRing.material.dispose();
    highlightRing = null; highlightUntil = 0;
  }
  function showHighlightRing(b) {
    clearHighlightRing();
    var r = Math.max(2.4, Math.max(b.def.w, b.def.d) * 0.62);
    highlightRing = new THREE.Mesh(new THREE.RingGeometry(r * 0.78, r, 64),
      new THREE.MeshBasicMaterial({ color: 0x58f5ff, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    highlightRing.rotation.x = -Math.PI / 2;
    highlightRing.position.set(b.x, b.topY + 0.42, b.z);
    highlightRing.renderOrder = 45;
    scene.add(highlightRing); highlightUntil = performance.now() + 6500;
  }

  /* ================= 对外 API（与 V12 完全一致） ================= */
  window.TwinOverview = {
    available: function () { return true; },
    ready: function () { return !!mounted && !disposed; },
    mount: mount,
    enter: enter,
    leave: leave,
    sync: sync,
    setNetwork: function (net) {
      if (!mounted || disposed) return false;
      try { return setNetwork(net); } catch (e) { try { console.error('[twin] setNetwork failed:', e); } catch (x) {} return false; }
    },
    returnOverview: function () {
      if (!mounted || disposed) return false;
      try { returnOverview(); return true; } catch (e) { try { console.error('[twin] returnOverview failed:', e); } catch (x) {} return false; }
    },
    getMode: function () { return mode; },
    getNetView: function () { return netView; },
    triggerEmergency: function (scenario, spotId) {
      if (!mounted || disposed) return false;
      try { triggerEmergency(scenario, spotId); return true; } catch (e) { try { console.error('[twin] triggerEmergency failed:', e); } catch (x) {} return false; }
    },
    exitEmergency: function () {
      if (!mounted || disposed) return false;
      try { exitEmergency(); return true; } catch (e) { try { console.error('[twin] exitEmergency failed:', e); } catch (x) {} return false; }
    },
    showBroadcastResponse: function (payload) {
      if (!mounted || disposed) return null;
      try { return showBroadcastResponse(payload); } catch (e) { try { console.error('[E3] broadcast layer failed:', e); } catch (x) {} return null; }
    },
    showEvacuationResponse: function (payload) {
      if (!mounted || disposed) return null;
      try { return showEvacuationResponse(payload); } catch (e) { try { console.error('[E3] evacuation layer failed:', e); } catch (x) {} return null; }
    },
    showMedicalResponse: function (payload) {
      if (!mounted || disposed) return null;
      try { return showMedicalResponse(payload); } catch (e) { try { console.error('[E3] medical layer failed:', e); } catch (x) {} return null; }
    },
    clearResponse: function () { try { clearResponse(); return true; } catch (e) { return false; } },
    responseInfo: responseDebugInfo,
    setWeather: function (condition) {
      if (!mounted || disposed) return false;
      try { return setWeather(condition); } catch (e) { try { console.error('[twin] setWeather failed:', e); } catch (x) {} return false; }
    },
    setCampus: function (c) {
      if (!mounted || disposed || netTransition) return false;
      if (c === campus) {
        if (c === 'fenglin' && modelInfo.status === 'error') buildCampus();
        return true;
      }
      try {
        if (netView === 'emergency-view') { netView = 'none'; clearEmergency(); }
        netView = 'none'; netFilter = null; camTween = null;
        disposeSingle();
        mode = 'overview';
        controls.enabled = true;
        controls.minDistance = 16; controls.maxDistance = 380;
        setBackBtn(false);
        hideNetworkPanel();
        var lp = document.getElementById('twinLayerPanel'); if (lp) { lp.hidden = true; lp.innerHTML = ''; }
        campus = c;
        buildCampus();
        return true;
      } catch (e) {
        try { console.error('[twin] setCampus failed:', e); } catch (x) {}
        try { netView = 'none'; netFilter = null; camTween = null; focusB = null; mode = 'overview'; if (controls) controls.enabled = true; setBackBtn(false); buildCampus(); } catch (e2) {}
        return false;
      }
    },
    focus: function (spotId) {
      if (!mounted || disposed || netTransition) return false;
      try {
        var tb = null;
        for (var i = 0; i < buildings.length; i++) if (buildings[i].spotId === spotId) { tb = buildings[i]; break; }
        if (!tb) return false;
        if (netView === 'emergency-view') return false;
        showHighlightRing(tb);
        if (camTween) { camTween = null; controls.enabled = true; }   /* 打断当前飞行，直接改道 */
        if (mode === 'flying') { mode = 'overview'; buildings.forEach(function (x) { x.targetDim = 1; }); }
        if (mode === 'single') {
          if (focusB && focusB.spotId === spotId) return true;        /* 已是当前楼 */
          disposeSingle();                                            /* 直接切换：清理 → 还原 → 重新飞入 */
          buildings.forEach(function (x) { x.targetDim = 1; x.group.visible = true; x.flag.visible = true; x.label.visible = true; });
          mode = 'overview';
        }
        if (mode !== 'overview') return false;
        enterSingle(tb);
        return true;
      } catch (e) { try { console.error('[twin] focus failed:', e); } catch (x) {} return false; }
    },
    debugInfo: function () {
      if (!mounted || disposed) return null;
      var w = [];
      wifiLayer.children.forEach(function (c2) {
        w.push({ id: c2.userData.buildingId, visible: c2.visible, y: +c2.position.y.toFixed(1),
          intensity: c2.userData.mat ? +c2.userData.mat.uniforms.uIntensity.value.toFixed(2) : null });
      });
      return { campus: campus, netView: netView, wifiCount: wifiLayer.children.length, wifiVisible: wifiLayer.visible,
        model: { status: modelInfo.status, error: modelInfo.error, meshCount: modelInfo.meshCount,
          triangleCount: modelInfo.triangleCount, buildingIds: modelInfo.buildingIds.slice(), bytes: modelInfo.bytes,
          groundStyle: modelInfo.groundStyle || null, treeInstances: modelInfo.treeInstances || 0, groundBounds: modelInfo.groundBounds || null,
          roadNodes: roadGraph ? roadGraph.nodes.length : 0, responseRoadNodes: responseRoadGraph ? responseRoadGraph.nodes.length : 0 },
        response: responseDebugInfo(),
        heatmap: !!(wifiObjs && wifiObjs.mesh && wifiObjs.mesh.visible), netLocked: !!netTransition, highlight: !!highlightRing,
        quality: fx.quality, theme: themeName, flowVisible: !!flowObjs,
        warnings: { minute: warningMinute, levels: warningObjs.levels, byId: warningObjs.byId,
          rings: warningObjs.rings.map(function (m) { return { id: m.position.x + ',' + m.position.z, level: m.userData.warningLevel,
            shaderTime: m.userData.warningShader ? +m.userData.warningShader.uniforms.uTime.value.toFixed(3) : null }; }),
          lowend: LOWEND, reducedMotion: REDUCED, degraded: LOWEND ? 'pins-only' : REDUCED ? 'static-rings' : 'full' },
        weather: { condition: weather.condition, rain: +weather.rain.toFixed(2), snow: +weather.snow.toFixed(2), rainDrops: weather.rainLines && weather.rainLines.visible ? 80 : 0, snowFlakes: weather.snowPoints && weather.snowPoints.visible ? 60 : 0, exposure: +exposureScale.toFixed(2) },
        render: { dpr: renderer.getPixelRatio(), bloomIterations: bloom.iter, samples: bloom.rtScene ? bloom.rtScene.samples : 0, shadow: key.sun.shadow.mapSize.x, particles: particleData ? particleData.n : 0, lowend: LOWEND },
        traffic: trafficObjs ? { riding: trafficObjs.movers.length, bikeTriangles: bikeGeo ? (bikeGeo.index ? bikeGeo.index.count : bikeGeo.attributes.position.count) / 3 + 12 : 0,
          positions: trafficObjs.movers.map(function (m) { return { id: m.id, x: +m.mesh.position.x.toFixed(3), z: +m.mesh.position.z.toFixed(3), wait: +m.waitLeft.toFixed(2) }; }) } : null,
        buildings: buildings.length, sample: w.slice(0, 4),
        mode: mode, camDist: camera && controls ? +camera.position.distanceTo(controls.target).toFixed(1) : null,
        camPolar: controls && controls.getPolarAngle ? +controls.getPolarAngle().toFixed(3) : null,
        focus: focusB ? focusB.spotId : null, hover: hoverB ? hoverB.spotId : null,
        labelsVisible: buildings.reduce(function (s, b) { return s + (b.label && b.label.visible ? 1 : 0); }, 0),
        labelScreenW: (function () {
          var lb = null;
          for (var i = 0; i < buildings.length; i++) if (buildings[i].label && buildings[i].label.visible) { lb = buildings[i]; break; }
          if (!lb || !camera || !renderer) return null;
          var d = camera.position.distanceTo(lb.label.position);
          var k = 2 * Math.tan(camera.fov * Math.PI / 360) / (renderer.domElement.clientHeight || 1);
          return Math.round(lb.label.scale.x / (k * d));
        })(),
        probe: buildings.map(function (b) {
          var m0 = b.mats[0];
          return { id: b.spotId, x: +b.x.toFixed(6), z: +b.z.toFixed(6), w: +b.def.w.toFixed(6), d: +b.def.d.toFixed(6), rot: b.def.rot || 0,
            pickMeshes: b.pick.length, vis: b.group.visible, dim: +b.dim.toFixed(2),
            op: m0 ? +m0.opacity.toFixed(2) : null, col: m0 ? m0.color.getHexString() : null,
            lbl: !!(b.label && b.label.visible) };
        }) };
    },
    /* 调试/演示钩子：直接摆相机（不影响常规交互） */
    debugCam: function (px, py, pz, tx, ty, tz) {
      if (!mounted || disposed || !camera || !controls) return false;
      camera.position.set(px, py, pz);
      controls.target.set(tx, ty, tz);
      controls.update();
      return true;
    },
    dispose: function () {
      disposed = true;
      ++campusLoadSeq;
      clearResponse(true);
      clearWarnings();
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      if (hostResizeObserver) { hostResizeObserver.disconnect(); hostResizeObserver = null; }
      disposeWeather();
      waterObjs.forEach(function (w) { if (w.dispose) w.dispose(); });
      waterObjs.length = 0;
      disposeBloom();
      if (envRT) { envRT.dispose(); envRT = null; }
      if (skyTexDay) { skyTexDay.dispose(); skyTexDay = null; }
      if (skyTexNight) { skyTexNight.dispose(); skyTexNight = null; }
      if (_particleTex) { _particleTex.dispose(); _particleTex = null; }
      document.body.classList.remove('twin-live');
      if (renderer) { renderer.dispose(); if (renderer.forceContextLoss) renderer.forceContextLoss(); if (renderer.domElement) renderer.domElement.remove(); }
      scene = null; renderer = null; mounted = false;
    }
  };
  /* 自检钩子：强制触发应急（不依赖拥挤度累积） */
  window.__twinForceEmergency = function (scenario, spotId) { triggerEmergency(scenario || 'fire', spotId); };
})();
