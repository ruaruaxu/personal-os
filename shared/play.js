// Three small toys on the front page: a piano, a tennis rally and a ski run.
;(() => {
  const $ = id => document.getElementById(id), still = matchMedia('(prefers-reduced-motion:reduce)').matches
  let audio
  function tone(hz, length = 1.6, type = 'triangle', gain = .22) {
    audio ??= new AudioContext()
    if (audio.state === 'suspended') audio.resume()
    const t = audio.currentTime, out = audio.createGain()
    out.gain.setValueAtTime(0, t); out.gain.linearRampToValueAtTime(gain, t + .008); out.gain.exponentialRampToValueAtTime(.0008, t + length)
    out.connect(audio.destination)
    for (const [k, v] of [[1, 1], [2, .28], [3, .1]]) { const o = audio.createOscillator(), g = audio.createGain(); o.type = type; o.frequency.value = hz * k; g.gain.value = v; o.connect(g).connect(out); o.start(t); o.stop(t + length) }
  }
  // Piano: C4 to E5, with the usual computer-keyboard layout.
  const names = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'], letters = 'awsedftgyhujkolp;'
  const keys = Array.from({ length: 17 }, (_, i) => {
    const b = document.createElement('button'), name = names[i % 12]
    b.type = 'button'; b.className = name[1] ? 'sharp' : ''; b.setAttribute('aria-label', name + (4 + Math.floor(i / 12)))
    b.onpointerdown = e => { e.preventDefault(); play(i) }
    b.onclick = e => { if (!e.detail) play(i) }
    $('keys').append(b)
    return b
  })
  function play(i) { tone(261.626 * 2 ** (i / 12)); keys[i].classList.add('on'); setTimeout(() => keys[i].classList.remove('on'), 160) }
  addEventListener('keydown', e => { const i = letters.indexOf(e.key.toLowerCase()); if (i >= 0 && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) play(i) })
  // Tennis: gravity, side walls and a floor that ends the rally.
  const court = $('court'), ball = $('ball'), score = $('rally')
  let x = 0, y = 0, vx = 0, vy = 0, rally = 0, live = false, before = 0
  const rest = () => { x = court.clientWidth * .24; y = court.clientHeight - 58; draw() }
  const draw = () => { ball.style.transform = 'translate(' + x + 'px,' + y + 'px)' }
  function step(t) {
    const dt = Math.min(.032, (t - before) / 1000 || .016); before = t
    vy += 760 * dt; x += vx * dt; y += vy * dt
    const right = court.clientWidth - 34
    if (x < 0 || x > right) { x = Math.max(0, Math.min(right, x)); vx = -vx }
    if (y < 0) { y = 0; vy = Math.abs(vy) * .6 }
    if (y > court.clientHeight - 34) { live = false; if (rally >= 10) window.joy?.rain(['🎾', '#ffd23f', '#ffffff']); rest(); return }
    draw(); requestAnimationFrame(step)
  }
  court.onclick = e => {
    if (!live) { rally = 0; live = true; before = performance.now(); vx = 90; vy = -440; score.textContent = ++rally; tone(190, .12, 'sine', .3); requestAnimationFrame(step); return }
    const r = court.getBoundingClientRect(), px = e.detail ? e.clientX - r.left : x + 17, py = e.detail ? e.clientY - r.top : y + 17
    if (Math.hypot(px - x - 17, py - y - 17) > 58) return
    vy = -430; vx = Math.max(-230, Math.min(230, (x + 17 - px) * 7 + (rally % 2 ? -70 : 70)))
    score.textContent = ++rally; tone(190 + Math.min(rally, 20) * 9, .12, 'sine', .3)
  }
  rest(); addEventListener('resize', () => live || rest())
  // Ski: follow the slope and draw the line behind.
  const track = $('track'), skier = $('skier'), total = track.getTotalLength()
  let running = false
  $('slope').onclick = () => {
    if (running) return
    running = true
    const start = performance.now(), length = still ? 1 : 2600
    requestAnimationFrame(function run(t) {
      const p = Math.min(1, Math.max(0, (t - start) / length)), q = p * p * (1.6 - .6 * p), a = track.getPointAtLength(total * q), b = track.getPointAtLength(Math.min(total, total * q + 2))
      const sway = still ? 0 : Math.sin(p * 26) * 5 * (1 - p)
      skier.setAttribute('transform', 'translate(' + a.x + ' ' + (a.y + sway * .3) + ') rotate(' + (Math.atan2(b.y - a.y, b.x - a.x || 1) * 57.3 + sway) + ')')
      track.setAttribute('stroke-dashoffset', 1 - q)
      if (p < 1) return requestAnimationFrame(run)
      window.joy?.rain(['❄️', '#ffffff', '#bfdcfb'])
      setTimeout(() => { skier.setAttribute('transform', 'translate(14 74)'); running = false }, 1100)
    })
  }
})()
