// Визуальное демо без аудио. Передаёт панели те же данные, что и вкладка с плеером.
(() => {
  const tracks = [
    { title: 'Second Shift', duration: 218 },
    { title: 'Window Seat', duration: 193 },
    { title: 'Night Bus', duration: 241 },
  ];
  let index = 0, t = 84, speed = 0.8, paused = false, scratchStart = null;
  let last = performance.now();

  function render() {
    const { title, duration } = tracks[index];
    const artist = 'June Okafor';
    const scratching = scratchStart !== null;
    const playing = !paused && !scratching;
    window.__emit({
      type: 'screwed:status', playing: Number(playing), rate: speed, media: 1,
      host: 'backroom.audio', title: artist + ' – ' + title,
      meta: { artist, title, artwork: new URL('cover-1.svg', location.href).href },
    });
    const beat = Math.exp(-5 * ((t * 105 / 60) % 1));
    const spectrum = Array.from({ length: 10 }, (_, i) => playing
      ? Math.round(32 + 100 * beat + 105 * Math.abs(Math.sin(t * (2 + i * 0.4) + i))) : 0);
    window.__emit({
      type: 'screwed:monitor', t, d: duration, ready: true, paused, scratching,
      shift: scratching ? t - scratchStart : 0, braking: false, rate: speed,
      wave: 'ok', peaks: [], spectrum, kick: 0,
    });
  }

  window.__demoControl = ({ action, time, delta }) => {
    switch (action) {
      case 'prev':
      case 'next':
        index = (index + (action === 'next' ? 1 : -1) + tracks.length) % tracks.length;
        t = 0;
        break;
      case 'toggle': paused = !paused; break;
      case 'pause': paused = true; break;
      case 'scratch-start': scratchStart = t; break;
      case 'scratch-end': scratchStart = null; break;
      case 'scratch-move':
      case 'seek':
        t = Math.max(0, Math.min(tracks[index].duration, time ?? (scratchStart + delta)));
        break;
    }
    last = performance.now();
    render();
  };

  chrome.storage.onChanged.addListener(changes => {
    if (changes.speed) speed = changes.speed.newValue ?? 0.8;
  });

  // Вкладка демо задана в shim.js. Панель сначала привязывается к ней.
  setTimeout(() => {
    chrome.storage.local.set({ sites: { 'https://site.test': true } });
    render();
    last = performance.now();
    setInterval(() => {
      const now = performance.now();
      if (!paused && scratchStart === null) t = (t + speed * (now - last) / 1000) % tracks[index].duration;
      last = now;
      if (!document.hidden) render();
    }, 100);
  }, 300);
})();
