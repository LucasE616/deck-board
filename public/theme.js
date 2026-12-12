// Tema claro/escuro, igual ao lucasemanuel.com.br: "Sistema" (padrão), "Claro" ou "Escuro".
// Roda no <head>, antes de desenhar a página, para não piscar no tema errado.
(function () {
  var KEY = 'deck-theme';
  var COLORS = { dark: '#08070b', light: '#faf7f0' };
  var media = window.matchMedia('(prefers-color-scheme: light)');

  function choice() {
    var c = null;
    try { c = localStorage.getItem(KEY); } catch (e) {}
    return c === 'light' || c === 'dark' ? c : 'system';
  }

  function apply() {
    var c = choice();
    var theme = c === 'system' ? (media.matches ? 'light' : 'dark') : c;
    var root = document.documentElement;
    root.setAttribute('data-theme', theme);
    root.style.colorScheme = theme;
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', COLORS[theme]);
    document.dispatchEvent(new CustomEvent('deck-theme', { detail: { choice: c, theme: theme } }));
  }

  window.deckTheme = {
    choice: choice,
    set: function (c) {
      try {
        if (c === 'system') localStorage.removeItem(KEY);
        else localStorage.setItem(KEY, c);
      } catch (e) {}
      apply();
    },
  };

  if (media.addEventListener) media.addEventListener('change', apply);
  apply();
  document.addEventListener('DOMContentLoaded', apply);
})();
