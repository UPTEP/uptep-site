/* Wide statistics tables: while a table is on screen but its own horizontal scrollbar is below the window, a copy of
 * that scrollbar stays fixed at the bottom of the window. Both scroll together; the copy is only a pointer aid.
 * The convoy table also keeps a copy of its column labels under the site's top bar, with the same fixed columns.
 * The original header remains the accessible one. */
(() => {
  const entries = [];
  for (const box of document.querySelectorAll('.daily-scroll')) {
    const bar = document.createElement('div'), track = document.createElement('div');
    bar.className = 'daily-floating-scroll';
    bar.setAttribute('aria-hidden', 'true');
    bar.tabIndex = -1;
    bar.hidden = true;
    bar.append(track);
    document.body.append(bar);
    bar.addEventListener('scroll', () => { if (Math.abs(box.scrollLeft - bar.scrollLeft) > 1) box.scrollLeft = bar.scrollLeft; }, {passive: true});
    box.addEventListener('scroll', () => { if (Math.abs(bar.scrollLeft - box.scrollLeft) > 1) bar.scrollLeft = box.scrollLeft; }, {passive: true});
    // Column labels: a clone of the header in a box scrolled like the table, so its fixed columns stay in place.
    let head = null;
    const table = box.querySelector('table');
    if (box.closest('.convoy-daily') && table?.tHead) {
      const wrap = document.createElement('div'), inner = document.createElement('div'), copy = document.createElement('table');
      wrap.className = 'convoy-daily daily-floating-head';
      wrap.setAttribute('aria-hidden', 'true');
      wrap.inert = true;
      wrap.hidden = true;
      inner.className = 'daily-floating-head-scroll';
      copy.className = table.className;
      inner.append(copy);
      wrap.append(inner);
      document.body.append(wrap);
      head = {table, wrap, inner, copy, width: 0};
    }
    entries.push({box, bar, track, head});
  }
  if (!entries.length) return;
  // Same column widths as the table, measured again when it changes size.
  function measure(head) {
    const columns = document.createElement('colgroup');
    for (const cell of head.table.tHead.rows[0].cells) {
      const col = document.createElement('col');
      col.style.width = `${cell.getBoundingClientRect().width}px`;
      columns.append(col);
    }
    head.width = head.table.getBoundingClientRect().width;
    head.copy.style.width = `${head.width}px`;
    head.copy.style.tableLayout = 'fixed';
    head.copy.replaceChildren(columns, head.table.tHead.cloneNode(true));
  }
  let pending = false;
  function position() {
    pending = false;
    const height = window.innerHeight, width = document.documentElement.clientWidth;
    const topbar = document.querySelector('.topbar'), below = topbar && getComputedStyle(topbar).position === 'sticky' ? Math.max(0, topbar.getBoundingClientRect().bottom) : 0;
    for (const {box, bar, track, head} of entries) {
      const r = box.getBoundingClientRect();
      if (head) {
        const t = head.table.tHead.getBoundingClientRect();
        head.wrap.hidden = t.top >= below || r.bottom <= below + t.height;
        if (!head.wrap.hidden) {
          if (Math.abs(head.width - head.table.getBoundingClientRect().width) > 0.5 || !head.copy.tHead) measure(head);
          head.wrap.style.top = `${below}px`;
          head.wrap.style.left = `${r.left}px`;
          head.wrap.style.width = `${box.clientWidth}px`;
          head.inner.scrollLeft = box.scrollLeft;
        }
      }
      const wide = box.scrollWidth > box.clientWidth + 1;
      // Shown once the table reaches the lower part of the window, hidden when its own bar is visible.
      bar.hidden = !wide || r.top > height - 120 || r.bottom <= height;
      if (bar.hidden) continue;
      const left = Math.max(0, r.left), right = Math.min(width, r.right);
      bar.style.left = `${left}px`;
      bar.style.width = `${right - left}px`;
      track.style.width = `${box.scrollWidth - (box.clientWidth - (right - left))}px`;
      if (Math.abs(bar.scrollLeft - box.scrollLeft) > 1) bar.scrollLeft = box.scrollLeft;
    }
  }
  function schedule() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(position);
  }
  document.addEventListener('scroll', schedule, {capture: true, passive: true});
  window.addEventListener('resize', schedule, {passive: true});
  if ('ResizeObserver' in window) {
    const observer = new ResizeObserver(() => { for (const {head} of entries) if (head) head.width = 0; schedule(); });
    for (const {box} of entries) observer.observe(box.querySelector('table') || box);
  }
  document.fonts?.ready.then(schedule);
  schedule();
})();
