// Language choice.
//
// The site is static: every page exists once per language, the default
// language at the root (/...), the others under /<lang>/... (e.g. /fr/...).
// The links are never rewritten: an English page links to English pages.
//
// This script only does two things:
// 1. When the visitor clicks a language in the switch, remember it
//    (localStorage: kept in the browser, nothing is sent anywhere).
// 2. On the home page "/" only: send the visitor to their language's home,
//    the remembered choice first, otherwise the browser's preferred language
//    if the site has it. Every other page is shown as asked.
(function () {
  var html = document.documentElement;
  var languages = (html.dataset.langs || "").split(" ");
  var defaultLang = html.dataset.defaultLang;

  function remembered() {
    try { return localStorage.getItem("lang"); } catch (e) { return null; }
  }

  // 2. home page redirect, before the page is drawn
  if (location.pathname === "/") {
    var choice = remembered();
    if (!choice) {
      var preferred = (navigator.languages || [navigator.language]).map(function (l) {
        return (l || "").split("-")[0];
      });
      choice = preferred.find(function (l) { return languages.indexOf(l) !== -1; });
    }
    if (choice && choice !== defaultLang && languages.indexOf(choice) !== -1) {
      location.replace("/" + choice + "/");
      return;
    }
  }

  // 1. remember a click on the language switch
  document.addEventListener("click", function (event) {
    var link = event.target.closest && event.target.closest("a[data-lang]");
    if (!link) return;
    try { localStorage.setItem("lang", link.dataset.lang); } catch (e) { /* private mode */ }
  });
})();
