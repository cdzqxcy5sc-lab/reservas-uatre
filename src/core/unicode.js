// Estilos Unicode para encabezados. Solo se aplican a encabezados, nunca a nombres, DNI, fechas o importes.

const RANGOS = {
  'negrita-sans': { A: 0x1d5d4, a: 0x1d5ee, d: 0x1d7ec },
  'negrita-serif': { A: 0x1d400, a: 0x1d41a, d: 0x1d7ce },
  sans: { A: 0x1d5a0, a: 0x1d5ba, d: 0x1d7e2 },
  'negrita-cursiva': { A: 0x1d468, a: 0x1d482, d: 0x1d7ce },
  mono: { A: 0x1d670, a: 0x1d68a, d: 0x1d7f6 },
};

const VERSALITAS = {
  a: 'ᴀ', b: 'ʙ', c: 'ᴄ', d: 'ᴅ', e: 'ᴇ', f: 'ꜰ', g: 'ɢ', h: 'ʜ', i: 'ɪ', j: 'ᴊ', k: 'ᴋ', l: 'ʟ', m: 'ᴍ',
  n: 'ɴ', o: 'ᴏ', p: 'ᴘ', q: 'ǫ', r: 'ʀ', s: 'ꜱ', t: 'ᴛ', u: 'ᴜ', v: 'ᴠ', w: 'ᴡ', x: 'x', y: 'ʏ', z: 'ᴢ',
};

export const ESTILOS_ENCABEZADO = [
  { id: 'normal', nombre: 'Texto convencional', ejemplo: 'RESERVA CONFIRMADA' },
  { id: 'negrita-wa', nombre: 'Negrita de WhatsApp', ejemplo: '*RESERVA CONFIRMADA*' },
  { id: 'negrita-sans', nombre: 'Negrita sans (Unicode)', ejemplo: '𝗥𝗘𝗦𝗘𝗥𝗩𝗔 𝗖𝗢𝗡𝗙𝗜𝗥𝗠𝗔𝗗𝗔' },
  { id: 'negrita-serif', nombre: 'Negrita serif (Unicode)', ejemplo: '𝐑𝐄𝐒𝐄𝐑𝐕𝐀 𝐂𝐎𝐍𝐅𝐈𝐑𝐌𝐀𝐃𝐀' },
  { id: 'sans', nombre: 'Sans fina (Unicode)', ejemplo: '𝖱𝖤𝖲𝖤𝖱𝖵𝖠 𝖢𝖮𝖭𝖥𝖨𝖱𝖬𝖠𝖣𝖠' },
  { id: 'negrita-cursiva', nombre: 'Serif negrita cursiva (Unicode)', ejemplo: '𝑹𝑬𝑺𝑬𝑹𝑽𝑨 𝑪𝑶𝑵𝑭𝑰𝑹𝑴𝑨𝑫𝑨' },
  { id: 'versalitas', nombre: 'Versalitas (Unicode)', ejemplo: 'ʀᴇꜱᴇʀᴠᴀ ᴄᴏɴꜰɪʀᴍᴀᴅᴀ' },
  { id: 'mono', nombre: 'Monoespaciada (Unicode)', ejemplo: '𝚁𝙴𝚂𝙴𝚁𝚅𝙰' },
];

export function estilizar(texto, estilo) {
  const t = String(texto ?? '');
  if (!t || estilo === 'normal' || !estilo) return t;
  if (estilo === 'negrita-wa') return `*${t}*`;
  if (estilo === 'versalitas') {
    return [...t].map((c) => {
      const base = c.normalize('NFD')[0].toLowerCase();
      return VERSALITAS[base] ?? c;
    }).join('');
  }
  const r = RANGOS[estilo];
  if (!r) return t;
  return [...t].map((c) => {
    const base = c.normalize('NFD').replace(/[̀-ͯ]/g, '');
    if (base.length !== 1) return c;
    const code = base.charCodeAt(0);
    if (code >= 65 && code <= 90) return String.fromCodePoint(r.A + code - 65);
    if (code >= 97 && code <= 122) return String.fromCodePoint(r.a + code - 97);
    if (code >= 48 && code <= 57 && r.d) return String.fromCodePoint(r.d + code - 48);
    return c;
  }).join('');
}
