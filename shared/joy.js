// Holidays, evenings and small celebrations, drawn into the skyline that both apps share.
// Try another day with ?festival=spring or ?hour=21.
;(() => {
  const query = new URLSearchParams(location.search), now = new Date(), still = matchMedia('(prefers-reduced-motion:reduce)').matches
  const quiet = () => { try { return localStorage.getItem('joy') === 'off' } catch { return false } }
  const english = document.documentElement.lang === 'en'
  const hour = query.has('hour') ? +query.get('hour') : now.getHours(), night = hour >= 19 || hour < 6
  const lunar = d => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-u-ca-chinese', { month: 'numeric', day: 'numeric' }).formatToParts(d).map(x => [x.type, x.value])); return p.month + '/' + p.day }
  const shift = n => { const d = new Date(now); d.setDate(d.getDate() + n); return d }
  function today() {
    const m = now.getMonth() + 1, d = now.getDate(), moon = lunar(now), [lm, ld] = moon.split('/')
    if (lunar(shift(1)) === '1/1' || lm === '1' && +ld <= 7) return 'spring'
    if (moon === '1/15') return 'lantern'
    if (moon === '5/5') return 'dragon'
    if (moon === '7/7') return 'qixi'
    if (moon === '8/15') return 'moon'
    if (m === 12 && d === 31 || m === 1 && d <= 2) return 'newyear'
    if (m === 2 && d === 14) return 'valentine'
    if (m === 7 && d === 4) return 'july4'
    if (m === 10 && d >= 25) return 'halloween'
    if (m === 11 && now.getDay() === 4 && d >= 22 && d <= 28) return 'thanks'
    if (m === 12 && d >= 18 && d <= 26) return 'christmas'
    return m === 12 || m <= 3 ? 'winter' : ''
  }
  const festival = query.get('festival') ?? today()
  const hello = {
    newyear: ['新年快乐。今年也要把日子过得有意思。', 'Happy New Year. Make it an interesting one.'],
    spring: ['新春快乐，万事胜意，火锅管够。', 'Happy Lunar New Year. May the hotpot never run out.'],
    lantern: ['元宵快乐，先吃一碗汤圆再干活。', 'Happy Lantern Festival. Tangyuan first, work later.'],
    valentine: ['今天也记得喜欢自己。', 'Happy Valentine’s Day. That includes you.'],
    dragon: ['端午安康，粽子要吃咸的还是甜的？', 'Happy Dragon Boat Festival.'],
    july4: ['今晚海湾上有烟花。', 'Happy Fourth. Look up tonight.'],
    qixi: ['七夕，今晚抬头看看星星。', 'It is Qixi. Look for two stars tonight.'],
    moon: ['中秋快乐，给家里打个电话吧。', 'Happy Mid-Autumn. Call home tonight.'],
    halloween: ['不给糖就不写论文。', 'Trick or treat, then back to the draft.'],
    thanks: ['谢谢这一年帮过我的每一个人。', 'Thank you to everyone who helped this year.'],
    christmas: ['圣诞快乐，今天只滑雪，不开会。', 'Merry Christmas. Skis on, meetings off.'],
  }
  function greeting() {
    const i = english ? 1 : 0
    if (hello[festival]) return hello[festival][i]
    if (hour >= 23 || hour < 5) return ['很晚了，明天的火明天再灭。', 'It is late. Tomorrow’s fires can wait.'][i]
    if ([0, 6].includes(now.getDay())) return ['周末了，去打会儿网球吧。', 'It is the weekend. Go hit some tennis balls.'][i]
    return [hour < 11 ? '早上好，先做最难的那一件。' : hour < 18 ? '下午好，起来走一走，再弹五分钟琴。' : '晚上好，今天已经做得够多了。', hour < 11 ? 'Good morning. Hardest thing first.' : hour < 18 ? 'Good afternoon. Time for five minutes of piano.' : 'Good evening. You did enough today.'][i]
  }

  // --- Drawing, in the skyline's 960 × 200 coordinates ---
  const at = (n, f) => Array.from({ length: n }, (_, i) => f(i)).join('')
  const spread = (i, step, size) => (i * step) % size
  const burst = (x, y, r, color, wait) => '<g transform="translate(' + x + ' ' + y + ')"><g class="joyBurst" style="animation-delay:' + wait + 's" stroke="' + color + '" stroke-width="3" stroke-linecap="round">' + at(12, i => { const a = i * Math.PI / 6; return '<path d="M' + (r * .35 * Math.cos(a)).toFixed(1) + ' ' + (r * .35 * Math.sin(a)).toFixed(1) + 'L' + (r * Math.cos(a)).toFixed(1) + ' ' + (r * Math.sin(a)).toFixed(1) + '"/>' }) + '</g></g>'
  const fireworks = colors => burst(300, 48, 34, colors[0], 0) + burst(430, 34, 26, colors[1], .9) + burst(690, 40, 30, colors[2], 1.7) + burst(860, 44, 34, colors[0], .5) + burst(560, 26, 22, colors[1], 2.2)
  const lanternAt = (x, y, i) => '<g class="joySway" style="animation-delay:-' + i * .7 + 's;transform-origin:' + x + 'px 0"><path d="M' + x + ' 0V' + y + '" stroke="#9c2b1f" stroke-width="1.5"/><ellipse cx="' + x + '" cy="' + (y + 15) + '" rx="17" ry="14" fill="#d8322a"/><path d="M' + (x - 6) + ' ' + (y + 1.5) + 'q-5 13.5 0 27M' + (x + 6) + ' ' + (y + 1.5) + 'q5 13.5 0 27" stroke="#f7b733" stroke-width="1.6" fill="none"/><path d="M' + (x - 7) + ' ' + (y + 1) + 'h14M' + (x - 7) + ' ' + (y + 29) + 'h14" stroke="#f7b733" stroke-width="3.5"/><path d="M' + x + ' ' + (y + 30) + 'v13" stroke="#f7b733" stroke-width="3"/></g>'
  const snow = at(46, i => '<circle class="joyFall" style="animation-delay:-' + (i * .37 % 9).toFixed(2) + 's;animation-duration:' + (7 + i % 5) + 's" cx="' + spread(i, 137, 960) + '" cy="-6" r="' + (2 + i % 3) + '" fill="#fff"/>')
  const skier = '<g class="joySki"><g transform="scale(1.5)"><path d="M-11 2 9 0" stroke="#1d2f4d" stroke-width="2" stroke-linecap="round"/><path d="M-3 0-5-6 0-11" stroke="#23406b" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="M-1-10-7-7" stroke="#d8453e" stroke-width="2.5" stroke-linecap="round"/><circle cx="2" cy="-14" r="3.2" fill="#f2c9a2"/><path d="M-1.5-15a3.6 3.6 0 0 1 7 0Z" fill="#d8453e"/></g>' + (still ? '' : '<animateMotion dur="13s" repeatCount="indefinite" rotate="0" path="M985 142Q907 141 877 152T719 172Q640 181 470 197" keyTimes="0;.62;1" keyPoints="0;1;1" calcMode="linear"/>') + '</g>'
  const caps = '<g fill="#fff" opacity=".85"><path d="M0 105 265 67 300 80 250 82 200 92 120 96Z M425 76 450 72 489 87 470 88Z M860 76 924 54 960 63V74L925 70Z"/></g>'
  const scenes = {
    newyear: () => fireworks(['#ffd23f', '#ff6b8a', '#5ee0ff']),
    spring: () => fireworks(['#ff5a3c', '#ffd23f', '#ff8f5a']) + at(7, i => lanternAt(70 + i * 88, 16 + (i % 2) * 12, i)),
    lantern: () => at(11, i => lanternAt(40 + i * 86, 10 + (i % 3) * 11, i)),
    valentine: () => at(9, i => '<path class="joyRise" style="animation-delay:-' + i * 1.1 + 's" transform="translate(' + (60 + i * 104) + ' 150)" d="M0 10C-22-6-12-22 0-11 12-22 22-6 0 10ZM0 10q4 12 0 26" fill="' + ['#ef5a78', '#ff93a8', '#d93a5e'][i % 3] + '"/>'),
    dragon: () => '<g class="joyRow"><path d="M430 141q60 16 122 0l10-10-5 15q-65 18-124 2l-9-12Z" fill="#c8442f"/><path d="M552 131q8-12 15-5l6 4-9 2 2 6Z" fill="#e6b12e"/>' + at(6, i => '<circle cx="' + (450 + i * 16) + '" cy="134" r="4.5" fill="#23406b"/><path d="M' + (450 + i * 16) + ' 138l-9 17" stroke="#f3dfb0" stroke-width="2.5"/>') + '</g>',
    qixi: () => at(26, i => '<circle class="joyTwinkle" style="animation-delay:-' + i * .4 + 's" cx="' + (330 + i * 18) + '" cy="' + (52 - 34 * Math.sin(i * Math.PI / 25)).toFixed(1) + '" r="' + (2 + i % 3) + '" fill="#fff3c4"/>') + '<circle cx="330" cy="52" r="7" fill="#fff"/><circle cx="780" cy="52" r="7" fill="#fff"/>',
    july4: () => fireworks(['#ff4d5e', '#ffffff', '#4d8dff']),
    moon: () => '<circle cx="601" cy="62" r="56" fill="#ffe9a8" opacity=".35"/><circle cx="601" cy="62" r="44" fill="#fff4cc"/><path d="M590 80q-16-2-14-15 2-11 14-11l-6-19q6-3 10 16l3-18q7 0 3 20 13 3 12 13-1 6-8 6 6 8-1 10Z" fill="#e2c787"/>',
    halloween: () => at(5, i => '<g transform="translate(' + (520 + i * 88) + ' ' + (166 - i * 5) + ')"><path d="M0-15q3-7 8-6" stroke="#3f6b35" stroke-width="3.5" fill="none"/><ellipse rx="18" ry="14" fill="#ee7d22"/><ellipse rx="8" ry="14" fill="#f79a45"/><path d="M-9-3l4-5 3 5Zm12 0 4-5 3 5ZM-9 4q9 8 18 0l-4 1-3-2-3 2-4-2Z" fill="#3b1f0d"/></g>') + at(4, i => '<path class="joySway" transform="translate(' + (300 + i * 120) + ' ' + (30 + i % 2 * 18) + ')" d="M0 0q-8-9-20-6 5 3 4 9 7-3 11 1l5 5 5-5q4-4 11-1-1-6 4-9-12-3-20 6Z" fill="#2a2340"/>'),
    thanks: () => at(26, i => '<path class="joyFall" style="animation-delay:-' + (i * .61 % 9).toFixed(2) + 's;animation-duration:' + (8 + i % 4) + 's" transform="translate(' + spread(i, 211, 960) + ' 0)" d="M0-9 3-3 9-5 6 2 9 6 1 6 0 12-1 6-9 6-6 2-9-5-3-3Z" fill="' + ['#d9532c', '#eb9a2d', '#a8391f'][i % 3] + '"/>'),
    christmas: () => caps + snow + at(22, i => '<circle class="joyTwinkle" style="animation-delay:-' + i * .3 + 's" cx="' + (612 + i * 16) + '" cy="' + (154 - i * 1.4 + (i % 3) * 7).toFixed(0) + '" r="4" fill="' + ['#ffd23f', '#ff5a5f', '#7be0ff'][i % 3] + '"/>') + '<path d="m760 1 4 9 10 1-7 7 2 10-9-5-9 5 2-10-7-7 10-1Z" fill="#ffd23f"/>' + skier,
    winter: () => caps + skier,
  }
  const dark = '<path d="M0 0H960V200H0Z" fill="#0a1c42" opacity=".58"/>' + at(34, i => '<circle class="joyTwinkle" style="animation-delay:-' + i * .5 + 's" cx="' + spread(i, 173, 960) + '" cy="' + (6 + spread(i, 29, 62)) + '" r="' + (1.4 + i % 3 * .6) + '" fill="#fff"/>') + '<path d="M601 32A33 33 0 1 0 634 65 26 26 0 1 1 601 32Z" fill="#fdf3cf"/><g fill="#ffd98a"><circle cx="756.5" cy="89" r="7"/>' + at(6, i => '<rect x="' + (665 + i * 9) + '" y="139" width="5" height="6"/>') + at(7, i => '<rect x="' + (825 + i * 9) + '" y="132" width="5" height="6"/>') + at(14, i => '<circle cx="' + (426 + i * 16) + '" cy="112" r="1.8"/>') + '</g>'
  function decorate(root = document) {
    if (quiet()) return
    for (const svg of root.querySelectorAll('svg.scene:not([data-joy])')) {
      svg.dataset.joy = festival || 'day'
      svg.insertAdjacentHTML('beforeend', '<g class="joy">' + (night ? dark : '') + (scenes[festival]?.() || '') + '</g>')
    }
  }
  const style = document.createElement('style')
  style.textContent = '.joyBurst{animation:joyBurst 3.2s ease-out infinite;opacity:0}.joySway{animation:joySway 4s ease-in-out infinite alternate}.joyFall{animation:joyFall 8s linear infinite}.joyRise{animation:joyRise 10s ease-in infinite}.joyTwinkle{animation:joyTwinkle 2.6s ease-in-out infinite alternate}.joyRow{animation:joyRow 9s ease-in-out infinite alternate}' +
    '@keyframes joyBurst{0%{scale:.1;opacity:0}15%{opacity:1}60%{scale:1;opacity:.9}100%{scale:1.15;opacity:0}}@keyframes joySway{from{rotate:-4deg}to{rotate:4deg}}@keyframes joyFall{from{translate:0 -10px}to{translate:-26px 214px}}@keyframes joyRise{from{translate:0 60px;opacity:0}20%{opacity:1}to{translate:14px -190px;opacity:.7}}@keyframes joyTwinkle{from{opacity:.25}to{opacity:1}}@keyframes joyRow{from{translate:-26px 0}to{translate:26px 0}}' +
    '#joyNote{position:fixed;left:50%;bottom:calc(22px + env(safe-area-inset-bottom));translate:-50% 0;z-index:2147483000;display:flex;align-items:center;gap:14px;max-width:calc(100vw - 32px);padding:11px 12px 11px 18px;border-radius:12px;background:#14294a;color:#fff;font:15px/1.45 "Helvetica Neue",Lato,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;box-shadow:0 14px 40px -10px #0b1f4588}#joyNote button{flex:none;border:0;border-radius:8px;padding:5px 10px;background:#ffffff24;color:#fff;font:inherit;font-size:13px;cursor:pointer}#joyNote button:hover{background:#ffffff3d}@media(max-width:820px){#joyNote{bottom:calc(72px + env(safe-area-inset-bottom))}}' +
    '@media(prefers-reduced-motion:reduce){[class^=joy]{animation:none!important;opacity:1}}'
  document.head.append(style)
  let timer
  function say(text, off) {
    document.getElementById('joyNote')?.remove()
    const note = document.createElement('div')
    note.id = 'joyNote'; note.setAttribute('role', 'status'); note.textContent = text
    if (off) {
      const b = document.createElement('button')
      b.textContent = '关掉装饰'
      b.onclick = () => { try { localStorage.setItem('joy', 'off') } catch {} document.querySelectorAll('g.joy').forEach(g => g.remove()); note.remove() }
      note.append(b)
    }
    document.body.append(note)
    clearTimeout(timer); timer = setTimeout(() => note.remove(), 6500)
  }
  function rain(marks) {
    if (still) return
    for (let i = 0; i < 44; i++) {
      const el = document.createElement('i')
      el.setAttribute('aria-hidden', 'true')
      const mark = marks[i % marks.length], paper = mark.startsWith('#')
      el.style.cssText = 'position:fixed;top:-30px;left:' + (i * 61 % 100) + 'vw;z-index:2147482999;pointer-events:none;font:normal 22px/1 sans-serif;' + (paper ? 'width:9px;height:14px;border-radius:2px;background:' + mark : '')
      if (!paper) el.textContent = mark
      document.body.append(el)
      el.animate([{ transform: 'none', opacity: 1 }, { transform: 'translate(' + ((i % 7 - 3) * 24) + 'px,' + (innerHeight + 60) + 'px) rotate(' + (i % 2 ? 540 : -420) + 'deg)', opacity: .9 }], { duration: 1700 + i % 6 * 260, delay: i % 11 * 55, easing: 'cubic-bezier(.3,.1,.7,1)', fill: 'backwards' }).onfinish = () => el.remove()
    }
  }
  let cheers = 0
  const praise = ['做完一件，去弹会儿琴吧。', '漂亮，这球直接得分。', '又滑下来一条道。', '今天的你，值得一顿火锅。']
  const joy = {
    festival, night, greeting, decorate, say, rain,
    done(item) { if (quiet()) return; rain(['#245edb', '#ffd23f', '#ef5a78', '#39aedc']); say(item.ddl ? '火灭了：' + item.title : praise[cheers++ % praise.length]) },
    income() { if (quiet()) return; rain(['🪙', '💰']); say('又进账了，今晚的火锅加份毛肚。') },
  }
  window.joy = joy
  const start = () => {
    document.documentElement.classList.toggle('night', night && !quiet())
    decorate()
    new MutationObserver(() => decorate()).observe(document.body, { childList: true, subtree: true })
    const line = document.getElementById('hello')
    if (line) line.textContent = greeting()
    else if (!quiet()) { const key = 'joy.hello', day = now.toDateString(); let seen; try { seen = sessionStorage.getItem(key) === day; sessionStorage.setItem(key, day) } catch {} if (!seen) setTimeout(() => document.getElementById('joyNote') || say(greeting(), true), 1600) }
    // Click the net worth five times.
    let taps = 0, last = 0
    document.addEventListener('click', e => {
      if (!e.target.closest?.('.worthFigures,.phoneWorth,.cornerFinance')) return
      taps = e.timeStamp - last < 900 ? taps + 1 : 1; last = e.timeStamp
      if (taps === 5) { taps = 0; rain(['🪙', '💰', '🧧']); say('家财万贯，不如会弹一首肖邦。') }
    }, true)
  }
  document.body ? start() : addEventListener('DOMContentLoaded', start)
})()
