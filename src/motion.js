// Things on screen slide in, one after the other, when they come up. style.css has the slides. This
// says when: things that stay on screen, or are made anew all the time, only slide in when asked to.
const LONG = 900; // ms until everything has arrived
const since = new Map(); // what is sliding in, and since when

// Slides in what is in this box.
export function reveal(box) {
  box.classList.remove('reveal');
  void box.offsetWidth; // so that it starts over
  box.classList.add('reveal');
  since.set(box, null);
  // Building a mountain can hold up the first frame, so count from there.
  requestAnimationFrame((now) => {
    if (since.get(box) !== null) return;
    since.set(box, now);
    setTimeout(() => {
      if (since.get(box) !== now) return;
      since.delete(box);
      box.classList.remove('reveal');
    }, LONG);
  });
}

// Call after making the things in a box again. If they were still sliding in, the new ones carry on.
export function remade(box) {
  const from = since.get(box.closest('.reveal'));
  box.style.setProperty('--late', `${from ? Math.round(performance.now() - from) : 0}ms`);
}
