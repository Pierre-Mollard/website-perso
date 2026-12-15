/*
  The drop-down lists of the main menu (Apps, Open source) are <details>
  elements: the browser opens and closes them on a click by itself, so the
  menu works without this file. This file only adds comfort:
  - opening one closes the other;
  - a click outside the menu, or the Escape key, closes them.
*/
(function () {
  const menus = Array.from(document.querySelectorAll(".main-nav details.menu"));

  function closeAll(except) {
    for (const menu of menus) {
      if (menu !== except) menu.open = false;
    }
  }

  for (const menu of menus) {
    // "toggle" fires after the browser opened or closed it
    menu.addEventListener("toggle", function () {
      if (menu.open) closeAll(menu);
    });
  }

  document.addEventListener("click", function (event) {
    if (!event.target.closest(".main-nav")) closeAll(null);
  });

  document.addEventListener("keydown", function (event) {
    if (event.key !== "Escape") return;
    const open = menus.find((menu) => menu.open);
    if (open) {
      open.open = false;
      open.querySelector("summary").focus(); // keyboard users stay where they were
    }
  });
})();
