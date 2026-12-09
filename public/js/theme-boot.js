// Setzt das Theme vor dem ersten Zeichnen (klassisches Skript, synchron).
(function () {
  var theme = 'nacht';
  try {
    var saved = localStorage.getItem('makrokueche.theme');
    if (saved === 'nacht' || saved === 'elfenbein' || saved === 'auto') theme = saved;
  } catch (e) {
    // Kein Zugriff auf den Speicher: Standard bleibt.
  }
  if (theme !== 'auto') document.documentElement.setAttribute('data-theme', theme);
})();
