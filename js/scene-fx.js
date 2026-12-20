/* 演示天气状态与按钮；三维雨雪、昼夜光照由 TwinOverview 统一渲染。 */
(function () {
  'use strict';
  var W = window, KEY = 'zxsj_twin_demo_scene', SCENES = ['live', 'sunny', 'rain', 'snow'];
  var scene = 'live';
  try { var saved = localStorage.getItem(KEY); if (SCENES.indexOf(saved) >= 0) scene = saved; } catch (e) {}

  function weather() {
    if (scene === 'sunny') return { condition: 'sunny', temp: 38, rh: 30, wind: 2, source: 'demo', isLive: false, text: '晴空高温演示' };
    if (scene === 'rain') return { condition: 'rain', temp: 12, rh: 90, wind: 3, source: 'demo', isLive: false, text: '雨夜演示' };
    if (scene === 'snow') return { condition: 'snow', temp: -2, rh: 75, wind: 2, source: 'demo', isLive: false, text: '雪天演示' };
    return W.ZXSJ.DataSource.getWeather();
  }
  function label() { return { live: '天气实景', sunny: '晴空高温', rain: '雨夜', snow: '雪天' }[scene] || scene; }
  function syncButtons() {
    var box = document.getElementById('twinScene');
    if (!box) return;
    box.querySelectorAll('button[data-scene]').forEach(function (button) {
      var on = button.getAttribute('data-scene') === scene;
      button.classList.toggle('on', on);
      button.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }
  function apply() {
    syncButtons();
    try { W.dispatchEvent(new CustomEvent('zxsj66:scene-change', { detail: { scene: scene } })); } catch (e) {}
  }
  function set(value) {
    scene = SCENES.indexOf(value) >= 0 ? value : 'live';
    try { localStorage.setItem(KEY, scene); } catch (e) {}
    apply();
  }
  function bindButtons() {
    var box = document.getElementById('twinScene');
    if (!box) return;
    box.addEventListener('click', function (event) {
      var button = event.target.closest('button[data-scene]');
      if (button) set(button.getAttribute('data-scene'));
    });
    syncButtons();
  }
  W.ZXSJ = W.ZXSJ || {};
  W.ZXSJ.Scene = {
    get: function () { return scene; }, set: set, weather: weather, label: label,
    isNightMin: function () { var d = new Date(); return scene === 'rain' || d.getHours() < 7 || d.getHours() >= 19; },
    nightOverlay: function () { return scene === 'rain'; },
    refresh: syncButtons, syncButtons: syncButtons,
    setTwinActive: function () {}, setMapActive: function () {}
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindButtons);
  else bindButtons();
})();
