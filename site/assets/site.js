/* 教學網站共用：標示目前頁面 */
(function () {
  var here = location.pathname.split('/').pop() || 'index.html';
  Array.prototype.forEach.call(document.querySelectorAll('.site-nav a'), function (a) {
    var target = a.getAttribute('href').split('/').pop() || 'index.html';
    if (target === here) a.setAttribute('aria-current', 'page');
  });
})();
