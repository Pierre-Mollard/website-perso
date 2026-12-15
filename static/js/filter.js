/*
  The category buttons above the projects on the home page, for a family
  with several categories (templates/home.html). Without JavaScript the buttons stay hidden and
  every project is shown; with it, a button shows only its category.

  Each card's <li> carries data-category="terminal"; each button the same,
  "" for "All". aria-pressed tells screen readers which button is on.
*/
(function () {
  for (const filter of document.querySelectorAll("[data-filter]")) {
    const chips = filter.querySelector(".chips");
    const buttons = Array.from(chips.querySelectorAll("button"));
    const cards = Array.from(filter.querySelectorAll("li[data-category]"));
    chips.hidden = false;

    for (const button of buttons) {
      button.addEventListener("click", function () {
        const category = button.dataset.category;
        for (const b of buttons) b.setAttribute("aria-pressed", String(b === button));
        for (const card of cards) card.hidden = category !== "" && card.dataset.category !== category;
      });
    }
  }
})();
