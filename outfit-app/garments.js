// Flat drawings of each garment type, used when a piece has no photo and in the sample closet.
const Garments = (() => {
  let uid = 0;
  const SL = 'M73 27Q100 42 127 27L160 44L181 148L156 155L143 94L145 176Q100 184 55 176L57 94L44 155L19 148L40 44Z';
  const TS = 'M70 28Q100 48 130 28L174 52L157 90L143 82L145 173Q100 181 55 173L57 82L43 90L26 52Z';
  const PT = 'M62 18H138L152 184H112L101 78H99L88 184H48Z';
  const line = (d, o = .28, w = 2) => `<path d="${d}" fill="none" stroke="#000" stroke-opacity="${o}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
  const lite = (d, o = .35, w = 2) => line(d, o, w).replace('#000', '#fff');
  const dk = (d, o = .16) => `<path d="${d}" fill="#000" fill-opacity="${o}"/>`;
  const wh = (d, c = '#fff', o = 1) => `<path d="${d}" fill="${c}" fill-opacity="${o}"/>`;
  const slS = dk('M143 94L145 176Q122 182 104 181Q132 140 143 94ZM160 44L181 148L156 155L143 94Z', .13) + line('M57 94L56 66M143 94L144 66', .22);
  const btn = (x, a, b) => { let r = ''; for (let y = a; y < b; y += 21) r += `<circle cx="${x}" cy="${y}" r="2.2" fill="#fff" stroke="#000" stroke-opacity=".35"/>`; return r; };
  const collar = '<path d="M78 24L100 47L122 24L133 34L114 62L100 47L86 62L67 34Z" fill="#fff" fill-opacity=".22" stroke="#000" stroke-opacity=".28" stroke-width="2" stroke-linejoin="round"/>';
  const lapel = (o = .25) => dk('M80 26L60 48L72 64L66 70L99 128V60ZM120 26L140 48L128 64L134 70L101 128V60Z', o) + line('M80 26L60 48L72 64L66 70L99 128L134 70L128 64L140 48L120 26', .35);
  const vee = c => wh('M80 26L99 128L120 26Q100 40 80 26Z', '#e9ebee') + line('M100 40V120', .15);
  const rib = line('M56 166Q100 174 144 166', .25) + line('M45 143L22 137M155 143L178 137', .25);
  // two shoes, seen from the side
  const pair = (up, sole, det = '') => { const one = `<g>${sole}<path d="${up}" fill="C"/>${det}</g>`; return `<g transform="translate(30 -14)">${one}<path d="${up}" fill="#000" fill-opacity=".18"/></g><g transform="translate(6 40)">${one}</g>`; };
  const D = {
    tee: [TS, dk('M143 82L145 173Q125 178 106 178Q134 140 143 82Z', .1) + line('M70 28Q100 58 130 28', .3, 3) + line('M57 82L56 62M143 82L144 62', .2)],
    sportstop: [TS, dk('M57 82L55 173Q62 176 70 176L66 40L52 38L26 52L43 90Z', .22) + dk('M143 82L145 173Q138 176 130 176L134 40L148 38L174 52L157 90Z', .22) + line('M70 28Q100 54 130 28', .3, 3)],
    henley: [SL, slS + line('M73 27Q100 54 127 27', .3, 3) + line('M94 44V84H106V44', .25) + btn(100, 52, 84)],
    polo: [TS, line('M94 50V92H106V50', .25) + btn(100, 60, 90) + collar],
    shirt: [SL, slS + line('M100 48V181', .25) + line('M118 78H136V98L127 104L118 98Z', .22) + btn(100, 66, 176) + collar],
    dressshirt: [SL, slS + line('M95 50V181M105 50V181', .15) + btn(100, 66, 176) + collar],
    sweater: [SL, slS + line('M73 27Q100 54 127 27M69 30Q100 62 131 30', .28) + rib],
    hoodie: [SL, slS + dk('M66 30Q70 8 100 8Q130 8 134 30Q120 62 100 64Q80 62 66 30Z', .28) + dk('M78 30Q84 18 100 18Q116 18 122 30Q112 50 100 52Q88 50 78 30Z', .4) + lite('M92 58V88M108 58V86', .7, 2.5) + line('M72 164L80 126H120L128 164', .28) + rib],
    cardigan: [SL, vee() + slS + line('M80 26L99 100V181M120 26L101 100V181', .35) + btn(100, 108, 176) + rib],
    overshirt: [SL, slS + line('M100 48V181', .3) + line('M66 82H90V108H66ZM110 82H134V108H110ZM66 89H90M110 89H134', .3) + btn(100, 66, 176) + collar],
    blazer: [SL, vee() + slS + lapel() + line('M100 128V180', .4) + line('M64 138H86M114 138H136', .35, 3) + btn(104, 132, 154)],
    jacket: [SL, slS + line('M100 46V180', .4, 3) + line('M57 78L92 82M143 78L108 82M66 84V104H88V86M134 84V104H112V86M74 104L80 164M126 104L120 164M55 164Q100 172 145 164', .28) + collar],
    leather: [SL, slS + dk('M78 25L64 52L98 74L100 46ZM122 25L136 52L104 74L100 46Z', .4) + lite('M106 60L88 178', .55, 2.5) + lite('M68 120L84 112M118 126L134 118', .4) + line('M55 164Q100 172 145 164', .4)],
    coat: ['M73 20Q100 34 127 20L156 36L174 138L152 143L142 88L150 190H50L58 88L48 143L26 138L44 36Z', vee() + lapel(.3) + line('M100 128V190', .4) + line('M62 142L84 138M116 138L138 142', .35, 3) + btn(92, 134, 172) + btn(110, 134, 172) + dk('M142 88L150 190H104Q134 150 142 88Z', .13)],
    puffer: [SL, slS + dk('M68 28Q72 12 100 12Q128 12 132 28Q116 44 100 44Q84 44 68 28Z', .3) + line('M100 44V180', .4, 3) + line('M57 72Q78 80 100 72Q122 80 143 72M57 100Q78 108 100 100Q122 108 143 100M56 128Q78 136 100 128Q122 136 144 128M56 154Q78 162 100 154Q122 162 144 154M50 70L34 74M46 96L28 100M42 122L24 126M150 70L166 74M154 96L172 100M158 122L176 126', .28)],
    jeans: [PT, dk('M100 78L112 184H152L148 140Q124 130 100 78Z', .12) + '<g stroke="#e0a04d" fill="none" stroke-width="1.8" stroke-dasharray="4 3"><path d="M61 30H139M100 30V72M63 34Q66 54 84 54V32M137 34Q134 54 116 54V32M70 60L58 180M130 60L142 180"/></g>' + line('M100 30V78', .3) + '<circle cx="100" cy="24" r="3" fill="#d9a35a"/>'],
    chinos: [PT, dk('M100 78L112 184H152L148 140Q124 130 100 78Z', .11) + line('M61 30H139M100 30V78M66 32L76 58M134 32L124 58', .28) + '<circle cx="100" cy="24" r="2.5" fill="#fff" fill-opacity=".7"/>'],
    trousers: [PT, dk('M100 78L112 184H152L148 140Q124 130 100 78Z', .13) + line('M61 29H139M100 29V78M66 31L74 58M134 31L126 58', .28) + line('M80 32L68 184M120 32L132 184', .3) + lite('M81 32L69 184M121 32L133 184', .15)],
    shorts: ['M58 42H142L158 142H108L101 96H99L92 142H42Z', dk('M101 96L108 142H158L152 108Q124 116 101 96Z', .12) + line('M57 54H143M100 54V96M63 56L74 82M137 56L126 82', .28)],
    joggers: ['M62 18H138L148 150L140 184H116L101 78H99L84 184H60L52 150Z', dk('M100 78L116 184H140L148 150Q122 130 100 78Z', .13) + line('M61 32H139M66 34L74 58M134 34L126 58M58 168H86M114 168H142', .3) + lite('M96 32L92 56M104 32L108 54', .8, 2.5)],
    suit: ['M80 96H120L134 194H106L100 134L94 194H66Z', '<g transform="translate(6 -6) scale(.94 .78)"><path d="' + SL + '" fill="C"/>' + vee() + wh('M96 40H104L107 104L100 120L93 104Z', '#7a2233') + slS + lapel() + line('M100 128V180', .4) + line('M64 138H86M114 138H136', .35, 3) + btn(104, 132, 154) + '</g>' + line('M100 140V134', .3)],
    sneakers: [null, pair('M12 92L15 52Q34 62 48 46Q66 74 102 78Q132 80 134 98V104H12Z', '<path d="M8 100H138Q140 116 128 117H20Q8 116 8 100Z" fill="#f4f3ee" stroke="#000" stroke-opacity=".2"/>', line('M52 56L66 50M60 65L74 58M70 72L82 65M14 78Q30 80 34 104M102 79Q98 92 106 104', .32))],
    trainers: [null, pair('M12 90L13 50Q32 62 46 44Q64 72 100 74Q134 78 138 98V104H12Z', '<path d="M4 98Q60 106 142 98Q144 118 126 118H26Q0 118 4 98Z" fill="#f4f3ee" stroke="#000" stroke-opacity=".2"/><path d="M10 112H130" stroke="#d5302a" stroke-width="3"/>', lite('M28 98Q58 92 72 72M44 98Q70 94 84 76', .7, 4) + line('M50 52L64 46M58 62L72 55', .35))],
    loafers: [null, pair('M12 98L16 70Q44 78 66 66Q84 78 112 82Q138 86 138 106H12Z', '<path d="M10 106H140V112H48V118H12Z" fill="#241a15"/>', line('M60 72Q70 84 66 104M62 78Q84 80 96 80', .4) + dk('M66 72L88 78L84 92L64 88Z', .25))],
    boots: [null, pair('M18 104L22 14H66L70 62Q110 66 136 84Q140 96 138 106H18Z', '<path d="M14 104H140V113H54V119H16Z" fill="#241a15"/>', dk('M36 16H58L54 58Q46 64 40 58Z', .35) + line('M22 24H66M70 62Q76 84 60 104', .28))],
    dressshoes: [null, pair('M12 100L14 64Q36 72 52 58Q72 76 106 80Q140 84 142 106H12Z', '<path d="M10 106H144V111H48V118H12Z" fill="#241a15"/>', line('M50 64L64 58M58 71L72 65M44 66Q56 88 80 80M106 80Q100 94 108 106', .45) + lite('M116 88Q130 90 134 98', .4, 3))],
    sandals: [null, pair('M24 100L34 74Q46 66 56 76L58 100ZM76 100Q84 72 108 78Q124 84 124 100Z', '<path d="M8 98H138Q142 114 124 114H16Q4 112 8 98Z" fill="#8a6a4c"/>')],
    belt: [null, '<ellipse cx="100" cy="100" rx="66" ry="52" fill="none" stroke="C" stroke-width="21"/><ellipse cx="100" cy="100" rx="66" ry="52" fill="none" stroke="#fff" stroke-opacity=".25" stroke-width="15" stroke-dasharray="3 4"/><ellipse cx="100" cy="100" rx="66" ry="52" fill="none" stroke="C" stroke-width="12"/><rect x="80" y="134" width="42" height="34" rx="5" fill="none" stroke="#c9c4b8" stroke-width="7"/><path d="M101 136V166" stroke="#c9c4b8" stroke-width="5"/>'],
    watch: [null, '<path d="M80 12H120L124 66H76ZM76 134H124L120 188H80Z" fill="C"/><circle cx="100" cy="100" r="43" fill="#b9bdc2"/><circle cx="100" cy="100" r="35" fill="#f7f6f1"/><rect x="142" y="94" width="8" height="12" rx="2" fill="#b9bdc2"/><path d="M100 70V76M100 124V130M70 100H76M124 100H130M100 100L84 86M100 100L112 78" stroke="#22262e" stroke-width="4" stroke-linecap="round"/>'],
    tie: ['M84 14H116L110 40L124 154L100 190L76 154L90 40Z', dk('M100 40L110 40L124 154L100 190Z', .16) + line('M90 40H110', .4) + lite('M84 100L118 74M80 138L122 106M88 168L122 142', .3, 4)],
    cap: ['M36 122Q34 50 100 48Q152 50 154 116Q190 126 188 146Q150 130 100 138Q60 142 36 122Z', dk('M154 116Q190 126 188 146Q150 130 100 138Q110 118 154 116Z', .28) + line('M100 48Q78 84 82 136M100 48Q128 76 134 118', .25) + '<circle cx="100" cy="48" r="5" fill="#000" fill-opacity=".3"/>'],
    beanie: ['M40 142Q34 44 100 42Q166 44 160 142Z', dk('M34 122H166V162Q100 170 34 162Z', .2) + line('M52 126V160M70 126V163M88 126V164M106 126V164M124 126V163M142 126V161M72 54Q60 84 62 120M100 44V120M128 54Q140 84 138 120', .22)],
    scarf: ['M50 34Q100 8 150 34Q160 70 126 78L136 182H104L98 88L84 82L78 156H48L58 74Q42 56 50 34Z', dk('M58 74Q100 96 142 44Q154 64 126 78L98 88Z', .2) + line('M54 40Q100 62 146 40M108 182V192M118 182V192M128 182V192M54 156V166M64 156V166M73 156V166', .3)],
    sunglasses: [null, '<path d="M18 78H182M88 84Q100 74 112 84" stroke="C" stroke-width="9" fill="none" stroke-linecap="round"/><path d="M22 78H90Q90 128 58 128Q24 128 22 78ZM110 78H178Q176 128 142 128Q110 128 110 78Z" fill="#23272f" stroke="C" stroke-width="7"/><path d="M36 90L60 88M124 90L148 88" stroke="#fff" stroke-opacity=".5" stroke-width="5" stroke-linecap="round"/>'],
    bag: ['M22 78H178V168Q178 176 170 176H30Q22 176 22 168Z', '<path d="M72 78V52Q72 42 82 42H118Q128 42 128 52V78" fill="none" stroke="C" stroke-width="9"/>' + dk('M22 78H178V116Q100 134 22 116Z', .18) + '<rect x="88" y="112" width="24" height="20" rx="3" fill="#c8a562"/>']
  };
  const pat = (p, id) => p === 'stripe' ? `<pattern id="${id}" width="14" height="14" patternUnits="userSpaceOnUse"><rect width="14" height="5" fill="#fff" fill-opacity=".8"/></pattern>`
    : p === 'check' ? `<pattern id="${id}" width="24" height="24" patternUnits="userSpaceOnUse"><path d="M0 0H12V24H0Z" fill="#000" fill-opacity=".3"/><path d="M0 0H24V12H0Z" fill="#000" fill-opacity=".3"/><path d="M18 0V24M0 18H24" stroke="#fff" stroke-opacity=".55" stroke-width="2"/></pattern>`
    : `<pattern id="${id}" width="26" height="26" patternUnits="userSpaceOnUse"><path d="M6 13L13 6L20 13L13 20Z" fill="#fff" fill-opacity=".45"/></pattern>`;
  return (type, color, pattern) => {
    const c = Engine.COLORS[color]?.[1] || '#8b8f94', [body, det] = D[type] || D.tee, id = 'g' + uid++;
    const dark = Engine.COLORS[color]?.[2] < .35;
    return `<svg viewBox="0 0 200 200" aria-hidden="true">${body ? `<path d="${body}" fill="${c}" stroke="${dark ? '#fff' : '#000'}" stroke-opacity=".22" stroke-width="1.5"/>` : ''}${body && pattern && pattern !== 'plain' ? `<defs>${pat(pattern, id)}</defs><path d="${body}" fill="url(#${id})"/>` : ''}${det.replaceAll('"C"', `"${c}"`)}</svg>`;
  };
})();
