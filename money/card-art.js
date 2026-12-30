// Original card faces, drawn for this demo.
const face = (a, b, art) => 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 202"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="' + a + '"/><stop offset="1" stop-color="' + b + '"/></linearGradient></defs><rect width="320" height="202" fill="url(#g)"/>' + art + '<rect x="28" y="70" width="42" height="32" rx="6" fill="#f3e2b4"/><path d="M28 86h42M42 70v32M56 70v32" stroke="#b99b56" stroke-width="1.5"/></svg>')
const wave = (y, c, o) => '<path d="M0 ' + y + 'Q50 ' + (y - 26) + ' 105 ' + y + 'T215 ' + y + 'T320 ' + (y - 8) + 'V202H0Z" fill="' + c + '" opacity="' + o + '"/>'
const pine = (x, y, s) => '<path transform="translate(' + x + ' ' + y + ') scale(' + s + ')" d="M0 0-14 30h7L-20 58h9L-26 90H-3v14H3V90H26L11 58h9L7 30h7Z" fill="#dff0e4" opacity=".28"/>'
export const faces = {
  tide: face('#1c4fb8', '#0b2351', wave(128, '#5f9bf0', .5) + wave(150, '#39aedc', .45) + wave(174, '#fff', .16)),
  fog: face('#8fa6c4', '#3a4f6e', '<circle cx="246" cy="58" r="26" fill="#fff" opacity=".55"/>' + wave(118, '#fff', .25) + wave(146, '#fff', .28) + wave(172, '#fff', .32)),
  redwood: face('#24614c', '#0d2f26', pine(214, 66, 1.25) + pine(262, 88, 1) + pine(172, 98, .9)),
  poppy: face('#ef8a2b', '#b83a22', '<g fill="#ffe3a8" opacity=".75"><circle cx="238" cy="112" r="26"/><circle cx="266" cy="92" r="26"/><circle cx="286" cy="120" r="26"/><circle cx="262" cy="140" r="26"/></g><circle cx="263" cy="116" r="11" fill="#8e2d17"/>'),
}
