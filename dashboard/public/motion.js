// Ajuste "Reducir animaciones" del panel: se aplica antes de pintar para no animar nada de más.
// Se guarda en localStorage ('massup-motion' = 'reduce'); la preferencia del sistema se respeta siempre en el CSS.
(function () {
  try {
    if (localStorage.getItem('massup-motion') === 'reduce') document.documentElement.setAttribute('data-motion', 'reduce');
  } catch (e) { /* sin almacenamiento: animaciones normales */ }
})();
