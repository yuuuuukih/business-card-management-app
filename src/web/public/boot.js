// 最初の描画の前に、選んだ見た目を反映する（一瞬だけ別の色になるのを防ぐ）
try {
  var ui = JSON.parse(localStorage.getItem('meishi-ui') || '{}');
  if (/^(light|dark)$/.test(ui.look)) document.documentElement.dataset.look = ui.look;
  if (/^[a-z]{2,10}$/.test(ui.tint)) document.documentElement.dataset.tint = ui.tint;
  if (/^(ja|en)$/.test(ui.lang)) document.documentElement.lang = ui.lang;
} catch (e) {}
