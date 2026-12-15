/*
  The metro map and the skill explorer (templates/_cv_tools.html).
  One button per destination, addressed by the same name as a deep link.
  The explorer reuses those stops, indexed by the stacks on the page.
*/

export function makeGuide(camera, travel) {
  const dialog = document.querySelector('.cv-guide');
  const map = dialog.querySelector('#cv-map');
  const explorer = dialog.querySelector('#cv-explorer');
  const tabs = [...dialog.querySelectorAll('[aria-controls]')];
  const stops = new Map([...map.querySelectorAll('[data-stop]')].map((b) => [b.dataset.stop, b]));
  const search = explorer.querySelector('input');
  const groups = explorer.querySelector('.cv-skill-groups');
  const matches = explorer.querySelector('.cv-matches');
  const destinations = matches.querySelector('div');
  const empty = explorer.querySelector('.cv-skill-picker p');
  let here, selected;

  // Match whole stack entries: C, C++ and C# lead to different places.
  const skills = new Map();
  for (const stop of stops.values()) {
    for (const name of (stop.dataset.skills || '').split('|').filter(Boolean)) {
      const key = name.toLowerCase();
      if (!skills.has(key)) skills.set(key, { name, stops: new Set() });
      skills.get(key).stops.add(stop);
    }
  }
  const skillOf = (item) => skills.get((item.dataset.match || item.textContent).toLowerCase());

  // Only names with a destination become controls. Restore ordinary text
  // on paper; don't include the copies that fly past on a phone.
  const names = camera.querySelectorAll('.cv-chips span, #cv-skills dd span, .cv-most li > span:first-child');
  function links(on) {
    for (const item of names) {
      const skill = skillOf(item);
      if (!skill) continue;
      if (!on) { item.replaceChildren(item.textContent); continue; }
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'cv-skill';
      button.title = tabs[1].textContent.trim();
      button.setAttribute('aria-haspopup', 'dialog');
      button.textContent = item.textContent;
      button.addEventListener('click', (event) => {
        event.stopPropagation();
        open('skills', skill);
      });
      item.replaceChildren(button);
    }
  }

  function locate(id) {
    here?.removeAttribute('aria-current');
    here = stops.get(id);
    here?.setAttribute('aria-current', 'location');
  }

  function select(skill) {
    selected?.button.setAttribute('aria-pressed', 'false');
    selected = skill;
    matches.hidden = !skill;
    empty.hidden = !!skill;
    groups.hidden = !skill;
    if (!skill) return;
    skill.button.setAttribute('aria-pressed', 'true');
    matches.querySelector('strong').textContent = skill.name;
    destinations.replaceChildren();
    for (const stop of skill.stops) {
      const copy = stop.cloneNode(true);
      const line = stop.closest('ol');
      if (line) copy.className = line.className;
      destinations.append(copy);
    }
    destinations.scrollTop = 0;
  }

  // Build once, at first use. Follow the Skills panel's groups, then
  // include the other technologies of individual jobs and projects.
  function addGroup(title, entries) {
    const group = document.createElement('section');
    const heading = document.createElement('h3');
    heading.textContent = title;
    group.append(heading);
    for (const skill of entries) {
      if (!skill || skill.button) continue;
      const button = document.createElement('button');
      button.type = 'button';
      button.setAttribute('aria-pressed', 'false');
      button.value = skill.name.toLowerCase();
      button.textContent = skill.name;
      const count = document.createElement('span');
      count.textContent = skill.stops.size;
      button.append(count);
      button.addEventListener('click', (event) => {
        select(skill);
        if (event.detail === 0) destinations.firstElementChild.focus();   // keyboard
      });
      skill.button = button;
      group.append(button);
    }
    if (group.childElementCount > 1) groups.append(group);
  }
  function buildGroups() {
    for (const dd of camera.querySelectorAll('#cv-skills dd')) {
      const entries = [...dd.querySelectorAll('span')].map((item) => {
        const skill = skillOf(item);
        // Also find TRACE32 by typing "Lauterbach", for example.
        if (skill && item.dataset.match) skill.alias = item.textContent.toLowerCase();
        return skill;
      });
      addGroup(dd.previousElementSibling.textContent, entries);
    }
    addGroup(groups.dataset.other, [...skills.values()].sort((a, b) => a.name.localeCompare(b.name)));
  }

  function filter() {
    const query = search.value.trim().toLowerCase();
    for (const [key, skill] of skills) skill.button.hidden = !key.includes(query) && !skill.alias?.includes(query);
    for (const group of groups.children) group.hidden = !group.querySelector('button:not([hidden])');
    const first = groups.querySelector('button:not([hidden])');
    select(skills.get(query) ?? skills.get(first?.value));
    groups.scrollTop = 0;
  }
  search.addEventListener('input', filter);
  // Reach the results directly without tabbing through every skill.
  search.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.isComposing || !selected) return;
    event.preventDefault();
    destinations.firstElementChild.focus();
  });

  function open(tool, skill = selected) {
    const picking = tool === 'skills';
    map.hidden = picking;
    explorer.hidden = !picking;
    const active = picking ? tabs[1] : tabs[0];
    for (const tab of tabs) tab.setAttribute('aria-pressed', String(tab === active));
    dialog.setAttribute('aria-labelledby', active.id);
    if (picking) {
      if (!groups.children.length) buildGroups();
      if (search.value) { search.value = ''; filter(); }
      select(skill ?? skills.values().next().value);
    }
    if (!dialog.open) dialog.showModal();
    // Let keyboard users type immediately, without bringing up a phone's
    // on-screen keyboard over the results.
    const focus = picking && matchMedia('(pointer: fine)').matches ? search : active;
    focus.focus({ preventScroll: true });
    const target = picking ? selected?.button : here;
    target?.scrollIntoView({ block: 'nearest', behavior: 'instant' });
  }
  tabs[0].addEventListener('click', () => open('map'));
  tabs[1].addEventListener('click', () => open('skills'));
  dialog.addEventListener('click', (event) => {
    const stop = event.target.closest('[data-stop]');
    if (event.target === dialog || stop || event.target.closest('.cv-close')) dialog.close();
    if (stop) travel(stop.dataset.stop);
  });

  return {
    get active() { return dialog.open; },
    open, locate, links, close: () => dialog.close(),
  };
}
