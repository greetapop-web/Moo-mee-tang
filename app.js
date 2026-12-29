/**
 * app.js — หัวใจของแอป Moo Mee Tang เวอร์ชันติดตั้งบนมือถือ (PWA)
 *
 * แนวคิดหลัก "ออฟไลน์มาก่อน" (offline-first):
 *  1. ข้อมูลทุกอย่างถูกเก็บสำเนาไว้ในเครื่อง (IndexedDB) → เปิดแอปแล้วเห็นข้อมูลทันที ไม่ต้องรอเน็ต
 *  2. เวลาบันทึก/แก้ไข จะอัปเดตข้อมูลในเครื่องก่อนเสมอ แล้วค่อยส่งขึ้น Google Sheet
 *  3. ถ้าตอนนั้นไม่มีเน็ต คำสั่งจะถูกพักไว้ใน "คิว" (outbox) แล้วส่งให้อัตโนมัติเมื่อกลับมามีเน็ต
 *  4. หลังส่งคิวสำเร็จ จะดึงข้อมูลจริงจากชีตมาทับ เพื่อให้ตัวเลขตรงกับชีตเสมอ (ชีตคือความจริง)
 */

var APP_VERSION = '2026-12-29-pwa-46';

// ค่าทั่วไปจาก config.js (ไม่มีความลับ) + ลิงก์/โทเค็นที่โหลดจากเครื่องตอนเริ่มระบบ
var CONFIG = window.MOO_MEE_TANG_CONFIG || {};
CONFIG.API_URL = '';
CONFIG.API_TOKEN = '';

// ===================== การเชื่อมต่อ (เก็บในเครื่องนี้เท่านั้น ไม่อยู่บน GitHub) =====================

var CONNECTION_KEY = 'moo-mee-tang-connection';

function loadConnection() {
  try {
    var raw = localStorage.getItem(CONNECTION_KEY);
    if (!raw) return null;
    var c = JSON.parse(raw);
    return (c && c.url && c.token) ? c : null;
  } catch (e) {
    return null;
  }
}

function saveConnection(url, token) {
  localStorage.setItem(CONNECTION_KEY, JSON.stringify({ url: url, token: token, savedAt: Date.now() }));
}

function clearConnection() {
  booted = false; clearTimeout(snapTimer);   // ห้ามเขียนสำเนากลับหลังล้างแล้ว
  try { localStorage.removeItem(SNAP_KEY); } catch (e) { /* ไม่เป็นไร */ }
  try { localStorage.removeItem(CONNECTION_KEY); } catch (e) { /* ไม่เป็นไร */ }
}

/** ตรวจรูปแบบลิงก์ก่อนลองเชื่อมต่อ คืนข้อความผิดพลาด หรือ '' ถ้าผ่าน */
function validateApiUrl(url) {
  if (!url) return 'กรุณากรอกลิงก์เว็บแอป';
  if (url.indexOf('https://script.google.com/') !== 0) {
    return 'ลิงก์ต้องขึ้นต้นด้วย https://script.google.com/';
  }
  if (/\/dev(\?|$)/.test(url)) {
    return 'นี่คือลิงก์ทดสอบ (/dev) ใช้ไม่ได้ — ต้องใช้ลิงก์ที่ลงท้ายด้วย /exec จากหน้า Deploy';
  }
  if (!/\/exec(\?|$)/.test(url)) {
    return 'ลิงก์ต้องลงท้ายด้วย /exec';
  }
  return '';
}

var THAI_MONTHS_SHORT = ['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.'];
var THAI_MONTHS_FULL = ['มกราคม','กุมภาพันธ์','มีนาคม','เมษายน','พฤษภาคม','มิถุนายน',
  'กรกฎาคม','สิงหาคม','กันยายน','ตุลาคม','พฤศจิกายน','ธันวาคม'];
var THAI_DAYS_SHORT = ['อา.','จ.','อ.','พ.','พฤ.','ศ.','ส.'];

// ===================== ธีมสี (เก็บเฉพาะในเครื่องนี้) =====================

var THEMES = [
  { id: 'piggy',  name: 'หมูมีตัง',   dark: false, bar: '#2f9e5b', dots: ['#f1f9ee', '#2f9e5b', '#f07c8e'] },
  { id: 'teal',   name: 'ทะเลยามค่ำ', dark: true,  bar: '#123f49', dots: ['#0e1416', '#17616f', '#f2c14e'] },
  { id: 'pink',   name: 'หมูชมพู',    dark: false, bar: '#e2557d', dots: ['#fff6f3', '#f2789a', '#2e9e5b'] },
  { id: 'mint',   name: 'ใบเตย',      dark: false, bar: '#2e8b57', dots: ['#f2f8f3', '#4caf65', '#e8a92c'] },
  { id: 'sky',    name: 'ท้องฟ้า',    dark: false, bar: '#2a62b8', dots: ['#f2f6fc', '#4a8de0', '#eaa82a'] },
  { id: 'violet', name: 'ม่วงราตรี',  dark: true,  bar: '#3b2466', dots: ['#14111c', '#5d3ca3', '#a98bf5'] },
  { id: 'black',  name: 'ดำสนิท',     dark: true,  bar: '#000000', dots: ['#000000', '#1f1f23', '#f2c14e'] }
];
var THEME_KEY = 'moo-mee-tang-theme';

function currentThemeId() {
  try { return localStorage.getItem(THEME_KEY) || 'teal'; } catch (e) { return 'teal'; }
}

function applyTheme(id) {
  var t = THEMES.filter(function (x) { return x.id === id; })[0] || THEMES[0];
  if (t.id === 'teal') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', t.id);
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', t.bar);
  return t.id;
}
applyTheme(currentThemeId());

// ===================== ตัวการ์ตูนหมู + สัมผัสตอบสนอง (ตั้งค่าเฉพาะเครื่องนี้) =====================

var MASCOT_KEY = 'moo-mee-tang-mascot';
var HAPTICS_KEY = 'moo-mee-tang-haptics';
function prefOn(key) { try { return localStorage.getItem(key) !== 'off'; } catch (e) { return true; } }
function setPref(key, on) { try { localStorage.setItem(key, on ? 'on' : 'off'); } catch (e) { /* ไม่เป็นไร */ } }
function applyMascot() { document.documentElement.classList.toggle('no-mascot', !prefOn(MASCOT_KEY)); }
applyMascot();

/**
 * สั่นเบา ๆ เวลาแตะ
 * iPhone ไม่ให้เว็บแอปสั่งสั่นตรง ๆ (navigator.vibrate ไม่มีบน iOS) แต่ตั้งแต่ iOS 18
 * การแตะสวิตช์แบบ <input type="checkbox" switch> จะมีการสั่นแบบระบบ — เราจึงแอบกดสวิตช์ที่ซ่อนไว้
 * ต้องเรียกระหว่างที่ผู้ใช้กำลังแตะอยู่เท่านั้น (ในตัวจัดการ click)
 */
var hapticBusy = false;
function haptic() {
  if (!prefOn(HAPTICS_KEY) || hapticBusy) return;
  try {
    if (navigator.vibrate) { navigator.vibrate(8); return; }
    // วิธีเดียวกับไลบรารี ios-haptics: สร้างสวิตช์ซ่อนใน <head> กด 1 ครั้งแล้วลบทิ้ง
    // (ไม่วางใน body และไม่ค้างไว้ จึงไม่ไปแย่งโฟกัสช่องเลือก/ช่องพิมพ์)
    hapticBusy = true;
    var label = document.createElement('label');
    label.setAttribute('aria-hidden', 'true');
    label.style.display = 'none';
    var input = document.createElement('input');
    input.type = 'checkbox';
    input.setAttribute('switch', '');
    label.appendChild(input);
    document.head.appendChild(label);
    label.click();
    document.head.removeChild(label);
  } catch (e) { /* ไม่รองรับ ก็แค่ไม่สั่น */ }
  hapticBusy = false;
}
// เฉพาะปุ่มกด — ไม่รวมช่องเลือก (select) และช่องพิมพ์ เพราะบน iPhone จะทำให้รายการตัวเลือกปิดทันที
var HAPTIC_TARGETS = 'button, .cat-tile, .tx-row, .asset-main, .seg-btn, .menu-tile, .cal-cell, .mascot-tap';
document.addEventListener('click', function (e) {
  if (hapticBusy) return;
  var t = e.target;
  if (!t || !t.closest || t.closest('select, input, textarea, label.switch')) return;
  if (t.closest(HAPTIC_TARGETS)) haptic();
}, true);
// สวิตช์ในแอปเอง: สั่นตอนค่าเปลี่ยน (ไม่ไปกดสวิตช์ซ้อน)
document.addEventListener('change', function (e) {
  if (e.target && e.target.closest && e.target.closest('label.switch')) haptic();
}, true);

// ===================== กันแตะแล้วไปโดนปุ่มอื่น (บั๊ก iPhone หลังคีย์บอร์ดหุบ) =====================
// เวลาพิมพ์หมายเหตุ iPhone จะเลื่อนทั้งหน้าขึ้นเพื่อให้เห็นช่องพิมพ์ พอคีย์บอร์ดหุบ บางครั้งไม่เลื่อนกลับ
// ภาพบนจอดูปกติ แต่ตำแหน่งที่นิ้วแตะเพี้ยนไป → แตะดินสอ/แถบล่าง แต่ไปโดนรายการที่อยู่ด้านบนแทน
// แก้: ถ้าไม่ได้พิมพ์อยู่ ให้ดึงหน้ากลับตำแหน่ง 0 เสมอ (เนื้อหาเลื่อนในกล่อง main อยู่แล้ว ทั้งหน้าไม่ควรเลื่อน)
function isTyping() {
  var a = document.activeElement;
  if (!a || !a.matches) return false;
  if (a.matches('textarea')) return true;
  if (!a.matches('input:not([type]), input[type=text], input[type=number], input[type=search], input[type=email]')) return false;
  return !a.readOnly && a.inputMode !== 'none';
}
function resetViewportScroll() {
  var de = document.documentElement, b = document.body;
  if (window.scrollX || window.scrollY || de.scrollTop || (b && b.scrollTop)) {
    window.scrollTo(0, 0);
    de.scrollTop = 0;
    if (b) b.scrollTop = 0;
  }
}
function settleViewport() { if (!isTyping()) resetViewportScroll(); }
document.addEventListener('focusout', function () {
  setTimeout(settleViewport, 50);
  setTimeout(settleViewport, 350);   // รอคีย์บอร์ดหุบเสร็จอีกรอบ
}, true);
window.addEventListener('scroll', settleViewport, { passive: true });
document.addEventListener('touchstart', settleViewport, { passive: true, capture: true });
document.addEventListener('visibilitychange', settleViewport);
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', function () { setTimeout(settleViewport, 50); });
  window.visualViewport.addEventListener('scroll', function () { setTimeout(settleViewport, 50); });
}

// ===================== คลังไอคอนหมวดหมู่ =====================
// ใช้อิโมจิ (บน iPhone แสดงเป็นภาพสีสวยแบบ Apple) — ทำงานออฟไลน์ได้ และเก็บในชีตเป็นตัวอักษรธรรมดา
// ไม่ใช้รูปแทรกในเซลล์ เพราะแบบนั้นแอปอ่านไม่ได้

var ICON_LIBRARY = [
  { name: 'อาหาร', icons: ['🍚','🍜','🍛','🍲','🍱','🍣','🍙','🍘','🥟','🍤','🍳','🥘','🍝','🍔','🍟','🌭','🍕','🥪','🌮','🌯','🥙','🥗','🍗','🍖','🥩','🥓','🍢','🍡','🦐','🦀','🦑','🐟','🥚','🧀','🍞','🥐','🥖','🥯','🥞','🧇','🍿','🥫','🧂'] },
  { name: 'ขนมและผลไม้', icons: ['🍰','🎂','🧁','🍩','🍪','🍫','🍬','🍭','🍮','🍦','🍧','🍨','🍉','🍎','🍌','🍊','🍇','🍓','🍍','🥭','🥥','🥝','🍒','🍑','🍐','🍋','🫐','🥑','🌽','🥕','🥦','🍄','🥜'] },
  { name: 'เครื่องดื่ม', icons: ['☕','🍵','🧋','🥤','🧃','🥛','🍼','🍺','🍻','🍷','🥂','🍸','🍹','🥃','🍶','🧊','💧'] },
  { name: 'เดินทาง', icons: ['🚗','🚕','🚙','🛻','🚐','🛵','🏍️','🚲','🛴','🚌','🚎','🚆','🚇','🚝','🚄','✈️','🛫','🚢','⛴️','🛳️','🚁','⛽','🅿️','🚦','🛣️','🔧','🛞','🚘','🧳','🗺️','🎫'] },
  { name: 'บ้านและบิล', icons: ['🏠','🏡','🏢','🏘️','🔑','🛏️','🛋️','🪑','🚿','🛁','🚽','🧺','🧹','🧽','🧴','🧻','🪣','💡','🔌','🔋','💧','🔥','❄️','📶','📱','☎️','💻','🖥️','🖨️','📺','📡','🧾','📮','🪴','🔨','🪛','🧰','🗑️'] },
  { name: 'ช้อปปิ้งและแฟชั่น', icons: ['🛍️','🛒','🏬','🏪','👕','👚','👗','👖','🩳','🧥','👔','👙','🩱','👟','👠','👡','🥾','👜','👛','🎒','👒','🧢','🕶️','👓','💄','💅','💍','📿','⌚','🎁','📦','🧸','🪞'] },
  { name: 'สุขภาพและความงาม', icons: ['💊','💉','🩺','🩹','🩸','🏥','🦷','👁️','🧠','🫀','🧪','🔬','🧬','🌡️','😷','💆','💇','🧖','🧴','🪒','💪','🏃','🧘','🏋️','🚴','🏊','🥗'] },
  { name: 'ครอบครัวและสังคม', icons: ['👶','🍼','🧒','👧','👦','👨‍👩‍👧','👨‍👩‍👧‍👦','👵','👴','💑','💒','💝','💌','🎂','🎉','🎊','🤝','🙏','🧧','🎁','💐','🌹','🐶','🐱','🐰','🐹','🐟','🐦','🦴','🐾'] },
  { name: 'ทำบุญและเทศกาล', icons: ['🙏','🛕','📿','🪔','🕯️','🌸','🌼','🪷','🎆','🎇','🧨','🎄','🎃','🏮','🎎','🎐','💮'] },
  { name: 'บันเทิงและงานอดิเรก', icons: ['🎬','🍿','🎮','🕹️','🎲','🧩','🎯','🎳','🎤','🎧','🎵','🎸','🎹','🥁','🎨','🖌️','📷','📸','🎥','📚','📖','✏️','🎭','🎪','🎟️','🎫','🏖️','🏕️','⛺','🏔️','🎢','🎡','🧶','🪡','🌱'] },
  { name: 'กีฬา', icons: ['⚽','🏀','🏈','⚾','🎾','🏐','🏸','🏓','🥊','⛳','🎣','🏄','🏂','⛷️','🛹','🚣','🤿','🏆','🏅','🥇'] },
  { name: 'การศึกษาและงาน', icons: ['🎓','🏫','📚','📝','✏️','🖊️','📐','📏','🗂️','📁','📎','📌','💼','🧑‍💻','🧑‍⚕️','🧑‍🔬','🧑‍🏫','👨‍🍳','🔬','🧪','⏰','📅','🗓️','📊','📈','🖥️'] },
  { name: 'รายรับและการเงิน', icons: ['💵','💴','💶','💷','💰','🪙','💳','💸','🏦','🏧','🧾','📈','📉','💹','💼','🏆','🏅','🎯','🐷','🫙','🧧','➕','➖','💲','🤑','🎰','📮','📃','🧮','⚖️'] },
  { name: 'สัญลักษณ์และอื่นๆ', icons: ['⭐','🌟','✨','💫','❤️','🧡','💛','💚','💙','💜','🤍','🖤','🔶','🔷','🔴','🟠','🟡','🟢','🔵','🟣','🟤','⚫','⚪','📌','🏷️','🔖','🗂️','❓','❗','💯','✅','🔔','🍀','🌈','☀️','🌙','⚡','🔥'] }
];

// ไอคอนสำหรับสินทรัพย์ — วงกลมสีไว้แทนธนาคาร (เช่น 🟢 กสิกร 🔵 กรุงไทย 🟣 ไทยพาณิชย์ 🟡 กรุงศรี)
var ASSET_ICON_LIBRARY = [
  { name: 'เงินสดและกระเป๋า', icons: ['💵','💴','💶','💷','👛','👝','💼','🐷','🫙','🧧','💰','🪙','🎒','👜','🗃️','📦'] },
  { name: 'ธนาคารและบัตร', icons: ['🏦','💳','🏧','📱','📲','💻','🟢','🔵','🟣','🟡','🟠','🔴','🟤','⚫','⚪','🟩','🟦','🟪','🟨','🟧','🟥','🟫'] },
  { name: 'ลงทุนและออม', icons: ['📈','📊','💹','📉','🥇','💎','🏠','🏢','🏘️','🚗','🌱','🌳','🎯','🗓️','⏳','🧮','🪙','🏆','💍','⌚'] },
  { name: 'ประกันและเกษียณ', icons: ['🛡️','☂️','🏥','🧓','👵','👴','🏖️','🌴','⛱️','🔒','🗝️','📜','🩺','👶','🎓'] }
].concat(ICON_LIBRARY);

/** ไอคอนพื้นฐานของสินทรัพย์ที่ยังไม่ได้เลือก — เดาจากชื่อกลุ่ม/ชื่อสินทรัพย์ */
function defaultAssetIcon(asset) {
  var s = String((asset && asset.group) || '') + ' ' + String((asset && asset.name) || '');
  var rules = [
    [/ธนาคาร|บัญชี|bank/i, '🏦'], [/ทอง|gold/i, '🥇'], [/ลงทุน|กองทุน|หุ้น|fund|dime|crypto/i, '📈'],
    [/เกษียณ|บำนาญ|กบข|pvd/i, '🏖️'], [/กันชน|ฉุกเฉิน|ประกัน/i, '🛡️'], [/เก็บ|ออม/i, '🐷'],
    [/true ?money|wallet|e-?wallet|เป๋าตัง|shopee|line ?pay/i, '📱'], [/เงินสด|cash/i, '💵']
  ];
  for (var i = 0; i < rules.length; i++) if (rules[i][0].test(s)) return rules[i][1];
  return '💰';
}

function assetIcon(asset) { return (asset && asset.icon) || defaultAssetIcon(asset); }

/** สินทรัพย์ถูกนับใน "เงินที่ใช้ได้" หรือไม่ — ค่าที่เลือกแยกรายตัวชนะสวิตช์ของกลุ่ม */
function assetCounted(asset, group) {
  if (asset.include === true || asset.include === false) return asset.include;
  return !!(group && group.includeInTotal);
}

/** สรุปการนับของกลุ่ม: 'all' | 'none' | 'some' */
function groupCountState(group) {
  var list = group.assets || [];
  if (!list.length) return group.includeInTotal ? 'all' : 'none';
  var n = list.filter(function (a) { return assetCounted(a, group); }).length;
  return n === list.length ? 'all' : (n === 0 ? 'none' : 'some');
}

// ===================== ไอคอนของฉัน: อีโมจิที่พิมพ์เอง หรือรูปที่อัปโหลด =====================
// รูปถูกย่อเหลือ 96×96 แล้วเก็บเป็นข้อความ (data URL) ในเซลล์ไอคอนเดิมของชีต — ไม่ใช่รูปแทรกในเซลล์
// (รูปแทรกในเซลล์แอปอ่านไม่ได้) จึงซิงก์ไปทุกเครื่องและใช้ออฟไลน์ได้เหมือนอีโมจิ

function isImgIcon(ic) { return /^data:image\//.test(String(ic || '')); }
/** HTML สำหรับแสดงไอคอน — รองรับทั้งอีโมจิและรูป */
function iconHtml(ic) {
  return isImgIcon(ic) ? '<img class="ic-img" src="' + escapeHtml(ic) + '" alt="">' : escapeHtml(ic);
}
/** ไอคอนในข้อความล้วน (เช่นตัวเลือกใน select) — รูปแสดงไม่ได้ จึงใช้ 🖼️ แทน */
function iconText(ic) { return isImgIcon(ic) ? '🖼️' : (ic || ''); }

function libraryHas(ic) {
  return ICON_LIBRARY.concat(ASSET_ICON_LIBRARY).some(function (g) { return g.icons.indexOf(ic) >= 0; });
}
/** ไอคอนที่ผู้ใช้ใส่เอง (ไม่อยู่ในคลัง) ที่ใช้อยู่ในหมวด/สินทรัพย์ตอนนี้ */
function myIcons() {
  var out = [];
  function add(ic) { if (ic && !libraryHas(ic) && out.indexOf(ic) < 0) out.push(ic); }
  ['income', 'expense'].forEach(function (t) { (state.categories[t] || []).forEach(function (c) { add(c.icon); }); });
  allAssetsFlat().forEach(function (a) { add(a.icon); });
  return out;
}

/** ตัดตัวอักษรตัวแรกแบบรู้จักอีโมจิผสม (เช่น 👨‍👩‍👧) */
function firstGrapheme(str) {
  str = String(str || '').trim();
  if (!str) return '';
  try {
    if (window.Intl && Intl.Segmenter) {
      var it = new Intl.Segmenter('th', { granularity: 'grapheme' }).segment(str)[Symbol.iterator]();
      return it.next().value.segment;
    }
  } catch (e) { /* ใช้วิธีสำรอง */ }
  return Array.from(str)[0];
}

/** ย่อรูปเป็นสี่เหลี่ยมจัตุรัส 96×96 (ตัดกลางภาพ) แล้วคืน data URL ขนาดเล็ก */
function imageFileToIcon(file) {
  return new Promise(function (resolve, reject) {
    var reader = new FileReader();
    reader.onerror = function () { reject(new Error('อ่านรูปไม่สำเร็จ')); };
    reader.onload = function () {
      var img = new Image();
      img.onerror = function () { reject(new Error('เปิดรูปไม่สำเร็จ')); };
      img.onload = function () {
        var S = 96, c = document.createElement('canvas');
        c.width = S; c.height = S;
        var side = Math.min(img.width, img.height);
        c.getContext('2d').drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, S, S);
        var url = c.toDataURL('image/png');
        if (url.length > 30000) url = c.toDataURL('image/jpeg', 0.85);   // เซลล์ชีตเก็บได้ไม่เกิน 50,000 ตัวอักษร
        resolve(url);
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

/**
 * วาดตัวเลือกไอคอน (ใช้ร่วมกันทั้งหมวดหมู่และสินทรัพย์)
 * ด้านบนมีช่อง "ใส่เอง": พิมพ์/วางอีโมจิ หรือเลือกรูปของฉัน
 */
function renderIconChooser(host, library, current, onPick) {
  var mine = myIcons();
  if (current && !libraryHas(current) && mine.indexOf(current) < 0) mine.unshift(current);
  function grid(icons) {
    return '<div class="icon-grid">' + icons.map(function (ic) {
      return '<button type="button" class="icon-opt' + (ic === current ? ' selected' : '') + '" data-ic="' +
        escapeHtml(ic) + '">' + iconHtml(ic) + '</button>';
    }).join('') + '</div>';
  }
  host.innerHTML =
    '<div class="icon-custom">' +
    '  <div class="icon-custom-title">ใส่ไอคอนเอง</div>' +
    '  <div class="icon-custom-row">' +
    '    <input type="text" class="icon-emoji-input" placeholder="พิมพ์/วางอีโมจิ เช่น 🥑" autocomplete="off">' +
    '    <button type="button" class="chip-btn icon-emoji-use">ใช้</button>' +
    '  </div>' +
    '  <label class="chip-btn icon-photo-btn">📷 ใช้รูปของฉัน<input type="file" accept="image/*" hidden></label>' +
    '  <div class="icon-custom-hint">อีโมจิ: กดปุ่ม 🌐/😀 บนแป้นพิมพ์ iPhone · รูป: ถ่ายใหม่หรือเลือกจากอัลบั้ม (ย่อให้อัตโนมัติ)</div>' +
    '</div>' +
    (mine.length ? '<div class="icon-group-title">ไอคอนของฉัน</div>' + grid(mine) : '') +
    library.map(function (g) {
      return '<div class="icon-group-title">' + escapeHtml(g.name) + '</div>' + grid(g.icons);
    }).join('');

  host.querySelectorAll('.icon-opt').forEach(function (btn) {
    btn.addEventListener('click', function () {
      host.querySelectorAll('.icon-opt.selected').forEach(function (x) { x.classList.remove('selected'); });
      btn.classList.add('selected');
      onPick(btn.dataset.ic);
    });
  });
  var input = host.querySelector('.icon-emoji-input');
  function useTyped() {
    var ic = firstGrapheme(input.value);
    if (!ic) { showToast('พิมพ์หรือวางอีโมจิก่อน'); return; }
    onPick(ic);
  }
  host.querySelector('.icon-emoji-use').addEventListener('click', useTyped);
  input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); useTyped(); } });
  host.querySelector('.icon-photo-btn input').addEventListener('change', function (e) {
    var f = e.target.files && e.target.files[0];
    if (!f) return;
    imageFileToIcon(f).then(onPick).catch(function (err) { showToast(err.message); });
    e.target.value = '';
  });
}

/** ไอคอนของหมวดหมู่ (ไว้แสดงในรายการ) — ถ้าหาไม่เจอใช้ไอคอนพื้นฐานตามประเภท */
function categoryIcon(type, name) {
  var list = state.categories[type] || [];
  for (var i = 0; i < list.length; i++) {
    if (list[i].name === name && list[i].icon) return list[i].icon;
  }
  return type === 'income' ? '💰' : '🧾';
}

var PALETTE = ['#4FA8E8', '#FF7E79', '#F5C451', '#8E7CE8', '#4FD1B0',
  '#F2934E', '#E85D9E', '#7ED957', '#B47EE8', '#5DC8CD'];

// ===================== สถานะกลางของแอป =====================

var state = {
  tab: 'home',
  year: new Date().getFullYear(),
  monthIndex: new Date().getMonth(),
  categories: { income: [], expense: [] },
  assetsOverview: { total: 0, groups: [] },
  months: {},              // { 'ปี-เดือน': ข้อมูลเดือนนั้น }
  outboxCount: 0,
  failedWrites: [],        // (v39) คำสั่งที่เซิร์ฟเวอร์ไม่รับ เก็บไว้ให้ส่งใหม่หรือทิ้งเอง ไม่หายเงียบ
  analysisType: 'expense',
  editingAssetName: null,
  syncing: false,
  lastSync: null,
  lastError: null
};

// ===================== ตัวช่วยทั่วไป =====================

function $(id) { return document.getElementById(id); }

function on(id, evt, handler) {
  var el = $(id);
  if (!el) { console.warn('ไม่พบ element #' + id); return null; }
  el.addEventListener(evt, handler);
  return el;
}

function escapeHtml(str) {
  var s;
  try { s = (str === null || str === undefined) ? '' : String(str); } catch (e) { s = ''; }
  return s.replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

function formatBaht(amount) {
  amount = Number(amount) || 0;
  var neg = amount < 0;
  var abs = Math.abs(amount);
  var hasDecimals = Math.round(abs * 100) % 100 !== 0;
  var str = abs.toLocaleString('en-US', {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2
  });
  return (neg ? '-' : '') + '฿' + str;
}

function toDateStr(d) {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
var THAI_DAYS_FULL = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];

function todayStr() {
  var d = new Date();
  return d.getFullYear() + '-' +
    String(d.getMonth() + 1).padStart(2, '0') + '-' +
    String(d.getDate()).padStart(2, '0');
}

function monthKey(year, monthIndex) { return year + '-' + monthIndex; }

function buildMonthSheetName(year, monthIndex) {
  return THAI_MONTHS_SHORT[monthIndex] + (year + 543);
}

function formatThaiDayLabel(dateObj) {
  return THAI_DAYS_SHORT[dateObj.getDay()] + ' ' + dateObj.getDate() + '/' + (dateObj.getMonth() + 1);
}

function parseDateStr(s) {
  var p = String(s).split('-').map(Number);
  return new Date(p[0], p[1] - 1, p[2]);
}

function showToast(msg) {
  var t = $('toast');
  if (!t) return;
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(function () { t.classList.remove('show'); }, 3000);
}

function isOnline() { return navigator.onLine !== false; }

// ===================== ฐานข้อมูลในเครื่อง (IndexedDB) =====================

var DB_NAME = 'moo-mee-tang';
var DB_VERSION = 1;
var db = null;

function openDb() {
  return new Promise(function (resolve, reject) {
    var req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = function (e) {
      var d = e.target.result;
      if (!d.objectStoreNames.contains('kv')) d.createObjectStore('kv', { keyPath: 'key' });
      if (!d.objectStoreNames.contains('months')) d.createObjectStore('months', { keyPath: 'key' });
      if (!d.objectStoreNames.contains('outbox')) d.createObjectStore('outbox', { keyPath: 'id', autoIncrement: true });
    };
    req.onsuccess = function () { db = req.result; resolve(db); };
    req.onerror = function () { reject(req.error); };
  });
}

function idbRun(storeName, mode, fn) {
  return new Promise(function (resolve, reject) {
    if (!db) { reject(new Error('ฐานข้อมูลในเครื่องยังไม่พร้อม')); return; }
    var tx = db.transaction(storeName, mode);
    var store = tx.objectStore(storeName);
    var req = fn(store);
    tx.oncomplete = function () { resolve(req ? req.result : undefined); };
    tx.onerror = function () { reject(tx.error); };
    tx.onabort = function () { reject(tx.error); };
  });
}

function kvGet(key) {
  return idbRun('kv', 'readonly', function (s) { return s.get(key); })
    .then(function (row) { return row ? row.value : undefined; });
}
/** เขียนหลายแถวในรอบเดียว — เร็วกว่าเปิดรอบใหม่ทีละแถวมากบน iPhone */
function putMany(store, rows) {
  if (!rows.length) return Promise.resolve();
  return idbRun(store, 'readwrite', function (s) { rows.forEach(function (r) { s.put(r); }); return null; });
}
function kvSet(key, value) {
  return idbRun('kv', 'readwrite', function (s) { return s.put({ key: key, value: value }); });
}
function monthGet(key) {
  return idbRun('months', 'readonly', function (s) { return s.get(key); })
    .then(function (row) { return row ? row.value : undefined; });
}
function monthSet(key, value) {
  return idbRun('months', 'readwrite', function (s) { return s.put({ key: key, value: value }); });
}
function outboxAll() {
  return idbRun('outbox', 'readonly', function (s) { return s.getAll(); });
}
/** รหัสไม่ซ้ำของแต่ละคำสั่ง — ให้เซิร์ฟเวอร์รู้ว่าคำสั่งนี้เคยบันทึกไปแล้ว ถ้าแอปส่งซ้ำ (เน็ตหลุด/แอปรีโหลดกลางคัน) */
function newUid() {
  var r = '';
  try {
    var a = new Uint32Array(2); crypto.getRandomValues(a);
    r = a[0].toString(36) + a[1].toString(36);
  } catch (e) { r = Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2); }
  return 'u-' + Date.now().toString(36) + '-' + r;
}
var sentUids = {};   // คำสั่งที่เคยส่งออกไปแล้ว (แม้ยังไม่ได้คำตอบ) — ใช้ตัดสินใจตอนเลิกทำ
function outboxAdd(entry) {
  if (!entry.uid) entry.uid = newUid();
  return idbRun('outbox', 'readwrite', function (s) { return s.add(entry); });
}
function outboxDelete(id) {
  return idbRun('outbox', 'readwrite', function (s) { return s.delete(id); });
}

// ===================== คุยกับ Google Apps Script =====================

function apiGet(action, params) {
  var url = CONFIG.API_URL + (CONFIG.API_URL.indexOf('?') === -1 ? '?' : '&') +
    'action=' + encodeURIComponent(action) +
    '&token=' + encodeURIComponent(CONFIG.API_TOKEN);
  if (params) {
    Object.keys(params).forEach(function (k) {
      url += '&' + encodeURIComponent(k) + '=' + encodeURIComponent(params[k]);
    });
  }
  return fetch(url, { method: 'GET', redirect: 'follow' })
    .then(parseApiResponse);
}

/**
 * อ่านคำตอบจาก Apps Script
 * ถ้าได้หน้าเว็บ (HTML) กลับมาแทน JSON มักแปลว่า Deploy ไม่ได้ตั้งเป็น "ทุกคน (Anyone)"
 * Google จึงส่งหน้าล็อกอินมาแทน — แจ้งสาเหตุให้ชัดแทนข้อความ error งง ๆ
 */
function parseApiResponse(res) {
  return res.text().then(function (text) {
    var json;
    try {
      json = JSON.parse(text);
    } catch (e) {
      throw new Error('ได้หน้าเว็บกลับมาแทนข้อมูล — ตรวจว่า Deploy ตั้ง "ผู้ที่มีสิทธิ์เข้าถึง" เป็น "ทุกคน (Anyone)" และใช้ลิงก์ /exec');
    }
    if (!json.ok) throw new Error(json.error || 'เซิร์ฟเวอร์ตอบกลับผิดพลาด');
    return json.data;
  });
}

function apiPost(body) {
  body.token = CONFIG.API_TOKEN;
  return fetch(CONFIG.API_URL, {
    method: 'POST',
    // ตั้งใจใช้ text/plain เพื่อเลี่ยง preflight (OPTIONS) ที่ Apps Script ไม่รองรับ
    // ฝั่งเซิร์ฟเวอร์อ่าน body แล้ว JSON.parse เองอยู่แล้ว
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(body),
    redirect: 'follow'
  })
    .then(parseApiResponse);
}

// ===================== เครื่องมือซิงก์ =====================

/** ดึงข้อมูลทั้งหมดจากชีตมาทับสำเนาในเครื่อง */
function syncFromServer(monthsBack) {
  if (monthsBack === undefined) monthsBack = CONFIG.MONTHS_TO_CACHE || 2;
  return apiGet('bootstrap', { monthsBack: monthsBack }).then(applyBootstrap);
}

// ===================== ซิงก์ไว: เช็ก "เลขเวอร์ชันข้อมูล" ก่อน =====================
// เซิร์ฟเวอร์ขยับเลขเวอร์ชันทุกครั้งที่มีการบันทึก (จากแอปนี้ จากตังค์กัน หรือรายการล่วงหน้า)
// เช็กเลขนี้เร็วมาก (ไม่ต้องเปิดชีต) — ถ้าไม่มีอะไรเปลี่ยน ก็ไม่ต้องดึงข้อมูลทั้งก้อนมาใหม่
var FULL_SYNC_EVERY_MS = 15 * 60 * 1000;   // อย่างน้อยดึงข้อมูลเต็มทุก 15 นาที (เผื่อมีคนแก้ในชีตตรง ๆ)
var CHECK_EVERY_MS = 30 * 1000;            // ระหว่างเปิดแอปอยู่ เช็กทุก 30 วินาที

function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }

function checkForChanges() {
  if (!CONFIG.API_URL || !CONFIG.API_TOKEN || !isOnline() || state.syncing) return Promise.resolve();
  if (state.outboxCount) return fullSync({ quick: true });
  var lastFull = Number(lsGet('mmt-last-full') || 0);
  if (Date.now() - lastFull > FULL_SYNC_EVERY_MS || !state.dataVersion) return fullSync();
  state.checking = true;
  return apiGet('version').then(function (d) {
    state.checking = false;
    var v = d && d.version ? String(d.version) : '';
    if (!v) return fullSync({ quick: true });           // เซิร์ฟเวอร์รุ่นเก่า ยังไม่รู้จักคำสั่งนี้
    if (v !== state.dataVersion) return fullSync({ quick: true });
    state.lastSync = new Date().toISOString();           // ไม่มีอะไรเปลี่ยน = ข้อมูลในเครื่องสดอยู่แล้ว
    state.lastError = null;
    renderSyncStatus();
  }).catch(function () {
    state.checking = false;
    return fullSync({ quick: true });
  });
}

/** เอาชุดข้อมูลจากชีตมาทับสำเนาในเครื่อง (ใช้ทั้งจาก GET bootstrap และจากคำตอบของ POST แบบซิงก์เร็ว) */
function applyBootstrap(data) {
  return Promise.resolve(data)
    .then(function (data) {
      state.categories = data.categories || { income: [], expense: [] };
      state.assetsOverview = data.assetsOverview || { total: 0, groups: [] };
      if (data.scheduled) state.scheduled = data.scheduled;
      if (data.slipRules) state.slipRules = data.slipRules;
      if (data.dataVersion) { state.dataVersion = String(data.dataVersion); lsSet('mmt-data-ver', state.dataVersion); }
      lsSet('mmt-last-full', String(Date.now()));
      if (data.scheduledRecorded) {
        setTimeout(function () { showToast('⏰ บันทึกรายการล่วงหน้าให้แล้ว ' + data.scheduledRecorded + ' รายการ'); }, 400);
      }
      // (v39) รายการล่วงหน้าที่บันทึกไม่ได้ (เช่น บัญชีถูกเปลี่ยนชื่อ/ลบ) — แจ้งให้รู้ ไม่เงียบ
      if (data.scheduledErrors && data.scheduledErrors.length) {
        setTimeout(function () { showToast('⚠️ รายการล่วงหน้าบันทึกไม่ได้: ' + data.scheduledErrors[0]); }, data.scheduledRecorded ? 3600 : 400);
      }

      var writes = [
        kvSet('scheduled', state.scheduled || []),
        kvSet('slipRules', state.slipRules || []),
        kvSet('categories', state.categories),
        kvSet('assetsOverview', state.assetsOverview),
        kvSet('availableMonths', data.availableMonths || [])
      ];

      (data.months || []).forEach(function (m) {
        var key = monthKey(m.year, m.monthIndex);
        normalizeMonthNotes(m);
        state.months[key] = m;
        writes.push(monthSet(key, m));
      });

      state.lastSync = new Date().toISOString();
      state.lastError = null;
      writes.push(kvSet('lastSync', state.lastSync));
      saveSnapSoon();

      return Promise.all(writes);
    })
    .then(function () {
      // รายการที่บันทึกเข้ามา "ระหว่าง" ซิงก์ ยังอยู่ในคิว ไม่อยู่ในข้อมูลจากชีต
      // ใส่กลับเข้าไปให้เห็นต่อ (ป้ายรอซิงก์) ไม่ให้หายไปชั่วขณะ
      return outboxAll().then(function (items) {
        var replayed = 0;
        items.forEach(function (it) {
          if (it.action === 'addTransaction' && it.args && it.args[0]) { addTransactionLocal(it.args[0]); replayed++; }
          if (/Scheduled$/.test(it.action)) { applyScheduledLocal(it.action, it.args || []); replayed++; }
          if (it.action === 'learnSlipRules') { applySlipRulesLocal((it.args || [])[0] || []); replayed++; }
        });
        if (replayed) return persistLocalState();
      });
    });
}

/** ดึงข้อมูลเดือนใดเดือนหนึ่งที่ยังไม่มีในเครื่อง (ตอนกดเลื่อนดูเดือนเก่า) */
function fetchMonth(year, monthIndex) {
  return apiGet('getMonthData', { year: year, monthIndex: monthIndex })
    .then(function (data) {
      var key = monthKey(year, monthIndex);
      normalizeMonthNotes(data);
      state.months[key] = data;
      saveSnapSoon();
      return monthSet(key, data).then(function () { return data; });
    });
}

/**
 * ส่งคำสั่งที่ค้างอยู่ในคิวขึ้นชีตทั้งหมด
 * - ส่งเป็นชุดเดียว (batch) เพื่อประหยัดเวลา
 * - คำสั่งที่เซิร์ฟเวอร์ปฏิเสธ (เช่นชื่อซ้ำ) จะถูกเอาออกจากคิวพร้อมแจ้งเตือน ไม่ปล่อยให้ค้างจนคิวตัน
 * - ถ้าเน็ตล่มระหว่างส่ง คิวจะคงอยู่ครบ แล้วลองใหม่รอบหน้า
 */
function flushOutbox(syncMonthsBack) {
  return outboxAll().then(function (items) {
    if (!items.length) return { flushed: 0 };
    items.forEach(function (it) { if (it.uid) sentUids[it.uid] = true; });

    var batch = items.map(function (it) {
      return { id: it.id, uid: it.uid, action: it.action, args: it.args };
    });

    // ขอข้อมูลล่าสุดกลับมาในคำขอเดียวกัน (เซิร์ฟเวอร์รุ่นใหม่จะแนบ bootstrap มาให้)
    var body = { batch: batch };
    if (syncMonthsBack !== undefined) body.sync = { monthsBack: syncMonthsBack };

    return apiPost(body).then(function (data) {
      var results = (data && data.results) || [];
      var failures = [];
      var failedItems = [];
      var chain = Promise.resolve();

      results.forEach(function (r) {
        chain = chain.then(function () { return outboxDelete(r.id); });
        if (!r.ok) {
          var src = items.filter(function (i) { return i.id === r.id; })[0];
          failures.push((src && src.label ? src.label : 'รายการหนึ่ง') + ': ' + r.error);
          // (v39) เก็บคำสั่งที่ไม่ผ่านไว้ ไม่ทิ้งเงียบ ๆ — แตะแถบสถานะเพื่อส่งใหม่หรือทิ้ง
          if (src) failedItems.push({ action: src.action, args: src.args, label: src.label || '', error: String(r.error || ''), at: Date.now() });
        }
      });

      if (failedItems.length) {
        chain = chain.then(function () {
          state.failedWrites = (state.failedWrites || []).concat(failedItems).slice(-50);
          return kvSet('failedWrites', state.failedWrites);
        });
      }

      return chain.then(function () {
        if (failures.length) {
          showToast('ส่งไม่ผ่าน ' + failures.length + ' รายการ — แตะแถบสถานะด้านบนเพื่อดู');
        }
        return { flushed: results.length, failures: failures, bootstrap: data && data.bootstrap };
      });
    });
  });
}

/**
 * งานซิงก์เต็มรูปแบบ: ส่งคิวก่อน แล้วค่อยเอาข้อมูลจริงมาทับ
 *
 * ซิงก์เร็ว (v5): ถ้ามีคิวค้าง จะส่งคิว + ขอข้อมูลล่าสุดใน "คำขอเดียว" (เดิมต้อง 2 รอบ)
 * หลังบันทึกรายการ (options.quick) ขอแค่เดือนปัจจุบัน + เดือนที่แก้ ไม่ต้องดึง 3 เดือนทุกครั้ง
 * ถ้ากำลังซิงก์อยู่แล้วมีรายการใหม่เข้ามา จะซิงก์ต่ออีกรอบทันทีหลังรอบแรกจบ (ไม่ค้างรอซิงก์)
 */
function fullSync(options) {
  options = options || {};
  if (!CONFIG.API_URL || !CONFIG.API_TOKEN) return Promise.resolve();
  if (state.syncing) {
    state.syncAgain = true;
    if (options.notify) state.syncAgainNotify = true;
    return state.syncPromise || Promise.resolve();
  }

  state.syncing = true;
  renderSyncStatus();
  var monthsBack = options.quick ? 0 : (CONFIG.MONTHS_TO_CACHE || 2);

  state.syncPromise = flushOutbox(monthsBack)
    .then(function (res) {
      // เซิร์ฟเวอร์รุ่นเก่ายังไม่แนบข้อมูลกลับมา → ดึงแยกแบบเดิม
      if (res && res.bootstrap) return applyBootstrap(res.bootstrap);
      return syncFromServer(monthsBack);
    })
    .then(function () { return refreshOutboxCount(); })
    .then(function () {
      state.syncing = false;
      renderSyncStatus();
      renderCurrentTab();
      if (options.notify) showToast('ซิงก์ข้อมูลเรียบร้อย');
    })
    .catch(function (err) {
      state.syncing = false;
      state.lastError = err.message || String(err);
      renderSyncStatus();
      if (options.notify) showToast('ซิงก์ไม่สำเร็จ: ' + state.lastError);
      console.warn('sync failed', err);
    })
    .then(function () {
      if (state.syncAgain) {
        var notify = state.syncAgainNotify;
        state.syncAgain = false;
        state.syncAgainNotify = false;
        return fullSync({ quick: true, notify: notify });
      }
    });
  return state.syncPromise;
}

/**
 * (v39) ดูคำสั่งที่เซิร์ฟเวอร์ไม่รับทีละรายการ
 * OK = ส่งใหม่ (กลับเข้าคิว) · ยกเลิก = ถามต่อว่าจะทิ้งไหม (ไม่ทิ้ง = เก็บไว้ก่อน)
 */
function reviewFailedWrites() {
  var list = (state.failedWrites || []).slice();
  var keep = [];
  var resend = [];
  list.forEach(function (f) {
    var msg = 'ส่งไม่ผ่าน: ' + (f.label || f.action) + '\nเหตุผล: ' + f.error +
      '\n\nกด OK เพื่อส่งใหม่ (แก้ชื่อบัญชี/หมวดในชีตหรือในแอปให้ถูกก่อน)\nกด ยกเลิก ถ้าไม่ต้องการส่งใหม่';
    if (window.confirm(msg)) { resend.push(f); return; }
    if (window.confirm('ทิ้งรายการนี้เลยไหม?\n' + (f.label || f.action) + '\n\nกด ยกเลิก = เก็บไว้ดูทีหลัง')) return;
    keep.push(f);
  });
  state.failedWrites = keep;
  var chain = kvSet('failedWrites', keep);
  resend.forEach(function (f) {
    chain = chain.then(function () { return outboxAdd({ action: f.action, args: f.args, label: f.label, createdAt: Date.now() }); });
  });
  return chain
    .then(function () { return refreshOutboxCount(); })
    .then(function () {
      renderSyncStatus();
      if (resend.length && isOnline()) fullSync({ notify: true });
    });
}

function refreshOutboxCount() {
  return outboxAll().then(function (items) {
    state.outboxCount = items.length;
    return items.length;
  });
}

/**
 * ทำคำสั่งเขียนข้อมูล 1 อย่าง
 * @param action ชื่อคำสั่งฝั่งเซิร์ฟเวอร์
 * @param args   พารามิเตอร์ของคำสั่งนั้น
 * @param localMutation ฟังก์ชันที่อัปเดตข้อมูลในเครื่องทันที (ให้ UI ตอบสนองไว ไม่ต้องรอเน็ต)
 * @param label ข้อความสั้น ๆ ไว้อ้างอิงเวลาแจ้งเตือนว่าอะไรซิงก์ไม่ผ่าน
 */
function performWrite(action, args, localMutation, label, uid) {
  // (v46) กดบันทึกในเสี้ยววินาทีแรกหลังเปิดแอป: รอข้อมูลจริงในเครื่องโหลดเสร็จก่อน แล้วค่อยทำ
  if (!booted) return bootReady.then(function () { return performWrite(action, args, localMutation, label, uid); });
  if (localMutation) {
    try { localMutation(); } catch (e) { console.warn('local mutation failed', e); }
  }

  // (v43) วาดหน้าจอทันที ไม่รอเขียนลงเครื่อง (ใช้ microtask เพื่อให้โค้ดที่เรียกตั้งค่าของมันเสร็จก่อน)
  var painted = Promise.resolve().then(renderCurrentTab);
  // คิวส่งขึ้นชีตสำคัญสุด จึงเขียนก่อนและรอให้เสร็จ · สำเนาหน้าจอเขียนตามหลังแบบไม่ต้องรอ
  var queued = outboxAdd({ action: action, args: args, label: label, createdAt: Date.now(), uid: uid });
  persistLocalState().catch(function (e) { console.warn('persist failed', e); });

  return painted
    .then(function () { return queued; })
    .then(function () { return refreshOutboxCount(); })
    .then(function () {
      renderSyncStatus();
      if (isOnline()) {
        // ไม่ await ตรงนี้ เพื่อให้ UI ไม่ค้างรอเน็ต
        fullSync({ quick: true });
      }
    });
}

// ===================== (v46) ภาพล่าสุดสำหรับเปิดแอปไว =====================
// ฐานข้อมูลในเครื่อง (IndexedDB) บน iPhone ตื่นช้าตอนเปิดแอปใหม่ จึงเก็บสำเนาย่อของข้อมูลล่าสุดไว้ใน localStorage
// ซึ่งอ่านได้ทันที ใช้วาดหน้าแรกก่อน แล้วค่อยแทนด้วยข้อมูลจริงเมื่อฐานข้อมูลพร้อม (ข้อมูลจริงถูกต้องกว่าเสมอ)
var SNAP_KEY = 'moo-mee-tang-snap';
var SNAP_MAX = 1500000;
var booted = false;
var bootDone;
var bootReady = new Promise(function (res) { bootDone = res; });
var snapTimer = null;

function snapString() {
  var n = new Date(), p = new Date(n.getFullYear(), n.getMonth() - 1, 1), months = {};
  [monthKey(n.getFullYear(), n.getMonth()), monthKey(p.getFullYear(), p.getMonth())].forEach(function (k) {
    if (state.months[k]) months[k] = state.months[k];
  });
  return JSON.stringify({ categories: state.categories, assetsOverview: state.assetsOverview,
    scheduled: state.scheduled || [], months: months });
}
function saveSnapNow() {
  clearTimeout(snapTimer); snapTimer = null;
  if (!booted) return;
  try {
    var str = snapString();
    if (str.length > SNAP_MAX) localStorage.removeItem(SNAP_KEY);
    else localStorage.setItem(SNAP_KEY, str);
  } catch (e) {
    try { localStorage.removeItem(SNAP_KEY); } catch (e2) { /* ไม่เป็นไร */ }
  }
}
function saveSnapSoon() { clearTimeout(snapTimer); snapTimer = setTimeout(saveSnapNow, 600); }
/** คืนข้อความที่เก็บไว้ ถ้านำมาใส่ state ได้ ไม่งั้นคืน null */
function restoreSnap() {
  var str = lsGet(SNAP_KEY);
  if (!str) return null;
  try {
    var d = JSON.parse(str);
    if (!d.categories || !d.assetsOverview || !d.months || !Object.keys(d.months).length) return null;
    state.categories = d.categories;
    state.assetsOverview = d.assetsOverview;
    state.scheduled = d.scheduled;
    state.months = d.months;
    return str;
  } catch (e) { return null; }
}

function persistLocalState() {
  saveSnapSoon();
  return Promise.all([
    putMany('kv', [
      { key: 'categories', value: state.categories },
      { key: 'assetsOverview', value: state.assetsOverview },
      { key: 'scheduled', value: state.scheduled || [] },
      { key: 'slipRules', value: state.slipRules || [] }
    ]),
    putMany('months', Object.keys(state.months).map(function (k) { return { key: k, value: state.months[k] }; }))
  ]);
}

// ===================== อัปเดตข้อมูลในเครื่อง (ให้ตรงกับที่เซิร์ฟเวอร์จะทำ) =====================

function ensureMonthLocal(year, monthIndex) {
  var key = monthKey(year, monthIndex);
  if (!state.months[key]) {
    state.months[key] = {
      sheetName: buildMonthSheetName(year, monthIndex),
      year: year, monthIndex: monthIndex,
      totalIncome: 0, totalExpense: 0, balance: 0, days: []
    };
  }
  return state.months[key];
}

function findAssetLocal(name) {
  var groups = state.assetsOverview.groups || [];
  for (var i = 0; i < groups.length; i++) {
    var list = groups[i].assets || [];
    for (var j = 0; j < list.length; j++) {
      if (list[j].name === name) return { asset: list[j], group: groups[i] };
    }
  }
  return null;
}

function recomputeAssetTotals() {
  var total = 0, grand = 0;
  (state.assetsOverview.groups || []).forEach(function (g) {
    g.subtotal = 0;
    (g.assets || []).forEach(function (a) {
      var b = Number(a.balance) || 0;
      g.subtotal += b;
      grand += b;
      if (assetCounted(a, g)) total += b;
    });
  });
  state.assetsOverview.total = total;
  state.assetsOverview.grandTotal = grand;
}

function applyAssetDeltaLocal(accountName, delta) {
  if (!accountName) return;
  var found = findAssetLocal(accountName);
  if (!found) return;
  found.asset.balance = (Number(found.asset.balance) || 0) + delta;
  recomputeAssetTotals();
}

function recomputeMonthTotals(month) {
  var income = 0, expense = 0;
  (month.days || []).forEach(function (day) {
    day.income = 0; day.expense = 0;
    (day.items || []).forEach(function (it) {
      var amt = Number(it.amount) || 0;
      if (it.type === 'income') { day.income += amt; income += amt; }
      else if (it.type === 'expense') { day.expense += amt; expense += amt; }   // การโอนไม่นับ
    });
  });
  month.days = (month.days || []).filter(function (d) { return (d.items || []).length > 0; });
  month.days.sort(function (a, b) { return a.key < b.key ? 1 : (a.key > b.key ? -1 : 0); });
  month.totalIncome = income;
  month.totalExpense = expense;
  month.balance = income - expense;
}

/** ผลของรายการต่อยอดสินทรัพย์ ตรงกับ txEffects_ ฝั่งเซิร์ฟเวอร์ */
function txEffects(type, account, toAccount, amount) {
  amount = Number(amount) || 0;
  if (type === 'transfer') return [[account, -amount], [toAccount, amount]];
  return [[account, type === 'income' ? amount : -amount]];
}
function applyEffectsLocal(effects, sign) {
  effects.forEach(function (e) { applyAssetDeltaLocal(e[0], sign * e[1]); });
}

function addTransactionLocal(tx) {
  var d = parseDateStr(tx.dateStr);
  var month = ensureMonthLocal(d.getFullYear(), d.getMonth());

  var day = (month.days || []).filter(function (x) { return x.key === tx.dateStr; })[0];
  if (!day) {
    day = { key: tx.dateStr, label: formatThaiDayLabel(d), income: 0, expense: 0, items: [] };
    month.days.push(day);
  }

  day.items.push({
    localId: 'local-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
    pending: true,                 // ยังไม่ได้ขึ้นชีต — แสดงป้าย "รอซิงก์" ให้เห็นชัด
    type: tx.type,
    category: tx.type === 'transfer' ? 'โอนเงิน' : tx.category,
    account: tx.account,
    toAccount: tx.type === 'transfer' ? tx.toAccount : '',
    amount: Number(tx.amount) || 0,
    note: cleanNote(tx.note)
  });

  recomputeMonthTotals(month);
  applyEffectsLocal(txEffects(tx.type, tx.account, tx.toAccount, tx.amount), 1);
}

function deleteTransactionLocal(monthK, rowIndex) {
  var month = state.months[monthK];
  if (!month) return;
  var removed = null;
  (month.days || []).forEach(function (day) {
    day.items = (day.items || []).filter(function (it) {
      if (!removed && it.rowIndex === rowIndex) { removed = it; return false; }
      return true;
    });
  });
  if (!removed) return;
  recomputeMonthTotals(month);
  applyEffectsLocal(txEffects(removed.type, removed.account, removed.toAccount, removed.amount), -1);
}

/** เอารายการที่ยังรอซิงก์ออกจากเครื่อง (ใช้ตอนเลิกทำก่อนส่งขึ้นชีต) */
function removePendingLocal(tx) {
  var d = parseDateStr(tx.dateStr);
  var month = state.months[monthKey(d.getFullYear(), d.getMonth())];
  var day = month && (month.days || []).filter(function (x) { return x.key === tx.dateStr; })[0];
  if (!day) return;
  for (var i = day.items.length - 1; i >= 0; i--) {
    if (day.items[i].pending && sameTx(day.items[i], tx)) {
      day.items.splice(i, 1);
      recomputeMonthTotals(month);
      applyEffectsLocal(txEffects(tx.type, tx.account, tx.toAccount, tx.amount), -1);
      return;
    }
  }
}
function sameTx(it, tx) {
  return it.type === tx.type && it.category === tx.category && it.account === tx.account &&
    Number(it.amount) === Number(tx.amount) && cleanNote(it.note) === cleanNote(tx.note);
}

function findGroupLocal(name) {
  return (state.assetsOverview.groups || []).filter(function (g) { return g.name === name; })[0];
}

// ===================== คำนวณหน้าวิเคราะห์เองในเครื่อง =====================

function computeAnalysis(month, type) {
  var result = { total: 0, categories: [] };
  if (!month) return result;

  var catMap = {};
  (month.days || []).forEach(function (day) {
    (day.items || []).forEach(function (it) {
      if (it.type !== type) return;
      var cat = it.category || 'ไม่ระบุหมวดหมู่';
      var amt = Number(it.amount) || 0;
      catMap[cat] = (catMap[cat] || 0) + amt;
      result.total += amt;
    });
  });

  var cats = Object.keys(catMap).map(function (n) { return { name: n, amount: catMap[n] }; });
  cats.sort(function (a, b) { return b.amount - a.amount; });
  cats.forEach(function (c, i) {
    c.percent = result.total > 0 ? Math.round((c.amount / result.total) * 1000) / 10 : 0;
    c.color = PALETTE[i % PALETTE.length];
  });
  result.categories = cats;
  return result;
}

function computeAnalysisCombined(month) {
  var inc = computeAnalysis(month, 'income');
  var exp = computeAnalysis(month, 'expense');
  var cats = [];
  inc.categories.forEach(function (c) { cats.push({ name: c.name, amount: c.amount, type: 'income' }); });
  exp.categories.forEach(function (c) { cats.push({ name: c.name, amount: c.amount, type: 'expense' }); });
  cats.sort(function (a, b) { return b.amount - a.amount; });
  return {
    totalIncome: inc.total,
    totalExpense: exp.total,
    net: inc.total - exp.total,
    categories: cats
  };
}

// ===================== วาดกราฟด้วย SVG (ไม่พึ่งไลบรารีภายนอก จึงทำงานออฟไลน์ได้) =====================

function renderDonutSvg(cats, total, centerLabel, valueColor) {
  var size = 250, stroke = 40;
  var r = (size - stroke) / 2, cx = size / 2, cy = size / 2;
  var C = 2 * Math.PI * r;

  var ring = '';
  if (total > 0) {
    var offset = 0;
    cats.forEach(function (c) {
      var len = (c.amount / total) * C;
      ring += '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="none" ' +
        'stroke="' + c.color + '" stroke-width="' + stroke + '" ' +
        'stroke-dasharray="' + len + ' ' + (C - len) + '" ' +
        'stroke-dashoffset="' + (-offset) + '" ' +
        'transform="rotate(-90 ' + cx + ' ' + cy + ')"></circle>';
      offset += len;
    });
  } else {
    ring = '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="none" stroke-width="' + stroke + '" style="stroke:var(--border)"></circle>';
  }

  return '<svg viewBox="0 0 ' + size + ' ' + size + '" width="' + size + '" height="' + size + '" role="img">' +
    ring +
    '<text class="donut-center-label" x="' + cx + '" y="' + (cy - 6) + '" text-anchor="middle">' + escapeHtml(centerLabel) + '</text>' +
    '<text class="donut-center-value" x="' + cx + '" y="' + (cy + 18) + '" text-anchor="middle" style="fill:' + valueColor + '">' +
    escapeHtml(formatBaht(total)) + '</text>' +
    '</svg>';
}

function renderBarsSvg(rows) {
  var width = 300, rowH = 58, pad = 8;
  var height = rows.length * rowH + pad;
  var max = Math.max.apply(null, rows.map(function (r) { return r.value; }).concat([1]));
  var barW = width - 20;

  var body = '';
  rows.forEach(function (r, i) {
    var y = i * rowH + pad;
    var w = Math.max(2, (r.value / max) * barW);
    body +=
      '<text class="bar-label" x="0" y="' + (y + 12) + '">' + escapeHtml(r.label) + '</text>' +
      '<text class="bar-value" x="' + width + '" y="' + (y + 12) + '" text-anchor="end">' + escapeHtml(formatBaht(r.value)) + '</text>' +
      '<rect x="0" y="' + (y + 20) + '" width="' + barW + '" height="16" rx="8" style="fill:var(--bg-card-alt)"></rect>' +
      '<rect x="0" y="' + (y + 20) + '" width="' + w + '" height="16" rx="8" style="fill:' + r.color + '"></rect>';
  });

  return '<svg viewBox="0 0 ' + width + ' ' + height + '" width="' + width + '" height="' + height + '" role="img">' +
    body + '</svg>';
}

// ===================== การแสดงผล =====================

function renderSyncStatus() {
  var el = $('syncStatus');
  if (!el) return;

  var dotClass = 'sync-dot';
  var text;

  if (state.syncing) {
    text = 'กำลังซิงก์ข้อมูล...';
  } else if (!isOnline()) {
    dotClass += ' offline';
    text = 'ออฟไลน์ — บันทึกลงเครื่องไว้ก่อนได้เลย';
    if (state.outboxCount) text += ' (รอซิงก์ ' + state.outboxCount + ' รายการ)';
  } else if (state.outboxCount) {
    dotClass += ' offline';
    text = 'รอซิงก์ ' + state.outboxCount + ' รายการ';
  } else if (state.failedWrites && state.failedWrites.length) {
    dotClass += ' error';
    text = '⚠️ ส่งไม่ผ่าน ' + state.failedWrites.length + ' รายการ — แตะเพื่อดู';
  } else if (state.lastError) {
    dotClass += ' error';
    text = 'ซิงก์ไม่สำเร็จ — แตะปุ่ม ⟳ เพื่อลองใหม่';
  } else if (state.lastSync) {
    var d = new Date(state.lastSync);
    text = 'ซิงก์ล่าสุด ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  } else {
    text = 'ยังไม่เคยซิงก์';
  }

  el.innerHTML = '<span class="' + dotClass + '"></span><span>' + escapeHtml(text) + '</span>';
  // (v40) ปกติเหลือแค่จุดสีบนปุ่มซิงก์ — ข้อความโผล่เฉพาะตอนมีเรื่องที่ต้องรู้
  var trouble = !isOnline() || (state.failedWrites && state.failedWrites.length) || state.lastError;
  el.hidden = !trouble;
  var dot = $('syncDot');
  if (dot) dot.className = dotClass;

  var btn = $('syncBtn');
  if (btn) { btn.classList.toggle('spinning', state.syncing); btn.title = text; }

  var detail = $('syncDetail');
  if (detail) {
    var lines = [];
    lines.push('สถานะเครือข่าย: ' + (isOnline() ? 'ออนไลน์' : 'ออฟไลน์'));
    lines.push('รายการรอซิงก์: ' + state.outboxCount + ' รายการ');
    if (state.failedWrites && state.failedWrites.length) lines.push('ส่งไม่ผ่าน (รอตัดสินใจ): ' + state.failedWrites.length + ' รายการ');
    lines.push('ซิงก์ล่าสุด: ' + (state.lastSync ? new Date(state.lastSync).toLocaleString('th-TH') : 'ยังไม่เคย'));
    if (state.lastError) lines.push('ข้อผิดพลาดล่าสุด: ' + state.lastError);
    detail.innerHTML = lines.map(escapeHtml).join('<br>');
  }
}

function updateMonthLabel() {
  var el = $('monthLabel');
  if (el) el.textContent = THAI_MONTHS_SHORT[state.monthIndex] + ' ' + (state.year + 543);
}

function currentMonth() {
  return state.months[monthKey(state.year, state.monthIndex)];
}

var dataStamp = 0;    // ขยับทุกครั้งที่ข้อมูล/เดือน/ธีมเปลี่ยน
var tabStamp = {};    // แต่ละแท็บวาดจากข้อมูลชุดไหนไปแล้ว
function renderCurrentTab() {
  dataStamp++;
  renderTabNow();
}
function renderTabNow() {
  tabStamp[state.tab] = dataStamp + '|' + todayStr();
  updateMonthLabel();
  if (state.tab === 'home') renderHome();
  else if (state.tab === 'assets') renderAssets();
  else if (state.tab === 'analysis') renderAnalysis();
  else if (state.tab === 'more') renderMore();
}

// ===================== รายการล่วงหน้า (ตั้งจ่าย/รับ/โอน ไว้ก่อน) =====================
var REPEAT_LABEL = { once: 'ครั้งเดียว', weekly: 'ทุกสัปดาห์', monthly: 'ทุกเดือน' };

function scheduleNextAfter(dateStr, repeat, anchorDay) {
  var d = parseDateStr(dateStr);
  if (repeat === 'weekly') { d.setDate(d.getDate() + 7); return toDateStr(d); }
  if (repeat === 'monthly') {
    var y = d.getFullYear(), m = d.getMonth() + 1;
    if (m > 11) { m = 0; y++; }
    var dim = new Date(y, m + 1, 0).getDate();
    return toDateStr(new Date(y, m, Math.min(anchorDay || d.getDate(), dim)));
  }
  return '';
}

function setRepeatSeg(id, rep) {
  document.querySelectorAll('#' + id + ' button').forEach(function (b) { b.classList.toggle('active', b.dataset.rep === rep); });
}

/** ข้อความใต้ช่องทำซ้ำ บอกว่าจะเกิดอะไรขึ้นเมื่อกดบันทึก */
function updateScheduleHint() {
  var el = $('txScheduleHint');
  if (!el) return;
  if (txEdit) { el.hidden = true; return; }
  var rep = state.txRepeat || 'once';
  var ds = $('txDate').value || todayStr();
  var d = parseDateStr(ds);
  var future = ds > todayStr();
  var when = rep === 'weekly' ? 'ทุกวัน' + THAI_DAYS_FULL[d.getDay()]
    : rep === 'monthly' ? 'ทุกเดือน วันที่ ' + d.getDate() : '';
  var msg = '';
  if (rep === 'once' && future) msg = '⏰ จะบันทึกให้อัตโนมัติวันที่ ' + thaiDateLabel(ds);
  else if (rep !== 'once' && future) msg = '🔁 บันทึก' + when + ' เริ่ม ' + thaiDateLabel(ds);
  else if (rep !== 'once') msg = '🔁 บันทึกวันนี้ แล้วทำซ้ำ' + when + ' (รอบถัดไป ' + thaiDateLabel(scheduleNextAfter(ds, rep, d.getDate())) + ')';
  el.hidden = !msg;
  el.textContent = msg;
  $('saveTxBtn').textContent = (rep !== 'once' || future) ? 'ตั้งไว้' : 'บันทึก';
}

/** แก้ state.scheduled ในเครื่องให้ตรงกับที่เซิร์ฟเวอร์จะทำ */
function applyScheduledLocal(action, args) {
  var list = state.scheduled = state.scheduled || [];
  var idx = function (id) { for (var i = 0; i < list.length; i++) if (list[i].id === id) return i; return -1; };
  if (action === 'addScheduled') {
    var s = args[0];
    if (s && idx(s.id) < 0) list.push(Object.assign({ pending: true }, s));
  } else if (action === 'updateScheduled') {
    var i = idx(args[0]);
    if (i >= 0) Object.assign(list[i], args[1] || {}, { pending: true });
  } else if (action === 'deleteScheduled') {
    var j = idx(args[0]);
    if (j >= 0) list.splice(j, 1);
  }
}

function scheduleSortKey(s) { return (s.active ? '0' : '1') + (s.nextDate || '9999'); }

function renderScheduledList() {
  var host = $('schedList');
  if (!host) return;
  var list = (state.scheduled || []).filter(function (s) { return s.active || s.repeat !== 'once'; })
    .slice().sort(function (a, b) { return scheduleSortKey(a) < scheduleSortKey(b) ? -1 : 1; });
  $('schedEmpty').hidden = list.length > 0;
  host.innerHTML = '';
  list.forEach(function (s) {
    var isTransfer = s.type === 'transfer';
    var row = document.createElement('div');
    row.className = 'sched-row' + (s.active ? '' : ' paused') + (s.pending ? ' pending' : '');
    var sign = s.type === 'income' ? '+' : (isTransfer ? '' : '-');
    row.innerHTML =
      '<div class="tx-icon">' + iconHtml(isTransfer ? '🔁' : categoryIcon(s.type, s.category)) + '</div>' +
      '<div class="tx-info">' +
      '  <div class="tx-cat ' + (isTransfer ? 'transfer' : s.type) + '">' + escapeHtml(isTransfer ? 'โอนเงิน' : s.category) + '</div>' +
      '  <div class="tx-account">' + escapeHtml(isTransfer ? s.account + ' → ' + s.toAccount : s.account) + (s.note ? ' · ' + escapeHtml(s.note) : '') + '</div>' +
      '  <div class="sched-when">' + (s.active
          ? '⏰ ' + escapeHtml(thaiDateLabel(s.nextDate)) + ' · ' + REPEAT_LABEL[s.repeat]
          : '⏸ พักไว้ · ' + REPEAT_LABEL[s.repeat]) + (s.pending ? ' · รอซิงก์' : '') + '</div>' +
      '</div>' +
      '<div class="tx-amount ' + (isTransfer ? 'transfer' : s.type) + '">' + sign + escapeHtml(formatBaht(s.amount)) + '</div>';
    row.addEventListener('click', function () { openSchedModal(s.id); });
    host.appendChild(row);
  });
}

var schedEditId = null;
function openSchedModal(id) {
  var s = (state.scheduled || []).filter(function (x) { return x.id === id; })[0];
  if (!s) return;
  schedEditId = id;
  var isTransfer = s.type === 'transfer';
  $('schedSummary').innerHTML = '<span class="tx-cat ' + (isTransfer ? 'transfer' : s.type) + '">' +
    escapeHtml(isTransfer ? 'โอนเงิน' : s.category) + '</span> ' +
    escapeHtml(isTransfer ? s.account + ' → ' + s.toAccount : s.account);
  $('schedAmount').value = s.amount;
  $('schedNote').value = s.note || '';
  $('schedDate').value = s.nextDate || todayStr();
  $('schedActive').checked = !!s.active;
  setRepeatSeg('schedRepeatSeg', s.repeat);
  openModal('schedModal');
}

function saveSchedModal() {
  var id = schedEditId;
  var amount = Number(String($('schedAmount').value).replace(/,/g, ''));
  if (!(amount > 0)) { showToast('จำนวนเงินต้องมากกว่า 0'); return; }
  var date = $('schedDate').value;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { showToast('เลือกวันที่ก่อน'); return; }
  var repBtn = document.querySelector('#schedRepeatSeg button.active');
  var patch = { amount: amount, note: $('schedNote').value, nextDate: date,
    repeat: repBtn ? repBtn.dataset.rep : 'once', active: $('schedActive').checked };
  if (patch.active && date < todayStr()) {
    showToast('วันที่ผ่านไปแล้ว ระบบจะบันทึกย้อนให้ตอนซิงก์');
  }
  performWrite('updateScheduled', [id, patch], function () { applyScheduledLocal('updateScheduled', [id, patch]); }, 'แก้รายการล่วงหน้า')
    .then(function () { closeModal('schedModal'); renderScheduledList(); showToast('บันทึกการแก้ไขแล้ว'); });
}

function deleteSchedModal() {
  var id = schedEditId;
  if (!confirm('ลบรายการล่วงหน้านี้? (รายการที่บันทึกไปแล้วไม่หาย)')) return;
  performWrite('deleteScheduled', [id], function () { applyScheduledLocal('deleteScheduled', [id]); }, 'ลบรายการล่วงหน้า')
    .then(function () { closeModal('schedModal'); renderScheduledList(); showToast('ลบแล้ว'); });
}

// ===================== หน้าหลัก: เงินที่เหลือในกระเป๋าแต่ละใบ =====================
// เงินซื้อความสุข = ผลรวมของบัญชีเหล่านี้ (ชื่อต้องตรงกับชื่อสินทรัพย์ในแอป)
var HAPPY_ACCOUNTS = ['เงินสด', 'กรุงไทย', 'กสิกรไทย', 'True money'];
// สีประจำบัญชี ใช้แยกให้ดูออกในพริบตา
var HAPPY_COLORS = { 'เงินสด': '#f2c14e', 'กรุงไทย': '#3f9cf5', 'กสิกรไทย': '#35c06f', 'True money': '#ff8a3d' };
var HOME_WALLETS = ['เงินซื้อข้าว', 'เงินซื้อของ'];

function findAssetByNameLoose(name) {
  var key = String(name).trim().toLowerCase();
  var hit = null;
  allAssetsFlat().forEach(function (a) { if (!hit && String(a.name).trim().toLowerCase() === key) hit = a; });
  return hit;
}

function renderHomeWallets() {
  var parts = [], colors = [], total = 0;
  HAPPY_ACCOUNTS.forEach(function (n) {
    var a = findAssetByNameLoose(n);
    if (!a) return;
    total += Number(a.balance) || 0;
    parts.push(a); colors.push(HAPPY_COLORS[n]);
  });
  var tEl = $('happyTotal');
  tEl.textContent = formatBaht(total);
  tEl.classList.toggle('neg', total < 0);
  tEl.classList.toggle('long', tEl.textContent.length > 9);
  $('happyParts').innerHTML = parts.map(function (a, i) {
    var b = Number(a.balance) || 0;
    return '<button type="button" class="happy-chip" style="--c:' + (colors[i] || 'var(--accent)') + '" data-asset="' + escapeHtml(a.name) + '">' +
      '<span class="hc-ico">' + iconHtml(assetIcon(a)) + '</span>' +
      '<span class="hc-name">' + escapeHtml(a.name) + '</span>' +
      '<b class="' + (b < 0 ? 'neg ' : '') + (Math.abs(b) >= 10000 ? 'long' : '') + '">' + escapeHtml(formatBaht(b).replace('฿', '')) + '</b></button>';
  }).join('');
  // ใช้ได้วันละเท่าไร = ยอดที่เหลือ ÷ จำนวนวันที่เหลือของเดือน (นับวันนี้ด้วย)
  var now = new Date();
  var left = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() - now.getDate() + 1;
  $('walletPair').innerHTML = HOME_WALLETS.map(function (n) {
    var a = findAssetByNameLoose(n);
    if (!a) return '';
    var b = Number(a.balance) || 0;
    return '<button type="button" class="wallet-card" data-asset="' + escapeHtml(a.name) + '">' +
      '<span class="wc-top"><span class="wc-ico">' + iconHtml(assetIcon(a)) + '</span>' + escapeHtml(a.name) + '</span>' +
      '<b class="' + (b < 0 ? 'neg' : '') + '">' + escapeHtml(formatBaht(b)) + '</b>' +
      '<small>' + (b > 0 ? 'ใช้ได้วันละ <u>' + escapeHtml(formatBaht(Math.floor(b / left))) + '</u>' : 'หมดแล้ว') + '</small>' +
      '<small class="dim">' + (left > 1 ? 'อีก ' + left + ' วันถึงสิ้นเดือน' : 'วันสุดท้ายของเดือน') + '</small></button>';
  }).join('');
  document.querySelectorAll('#happyParts [data-asset], #walletPair [data-asset]').forEach(function (el) {
    el.addEventListener('click', function () { openAssetHistory(el.dataset.asset); });
  });
}

function renderHome() {
  renderHomeWallets();
  var month = currentMonth();
  var balance = month ? month.balance : 0;
  var balanceEl = $('homeBalance');
  balanceEl.textContent = formatBaht(balance);
  // ติดลบต้องเป็นสีแดง ไม่งั้นอ่านผ่าน ๆ แล้วเข้าใจผิดว่าเดือนนี้เหลือเงิน
  balanceEl.style.color = balance < 0 ? 'var(--red)' : 'var(--green)';
  $('homeExpense').textContent = formatBaht(month ? month.totalExpense : 0);
  $('homeIncome').textContent = formatBaht(month ? month.totalIncome : 0);
  var nowD = new Date();
  $('homeSpentLabel').textContent = (state.year === nowD.getFullYear() && state.monthIndex === nowD.getMonth())
    ? 'เดือนนี้ใช้ไป' : THAI_MONTHS_SHORT[state.monthIndex] + ' ใช้ไป';
  var cmp = monthCompare(state.year, state.monthIndex, 'expense');
  $('homeCompare').hidden = !(cmp && cmp.ready);
  if (cmp && cmp.ready) setDeltaPill($('homeCompare'), cmp, 'expense');

  var container = $('dayList');
  var empty = $('homeEmpty');
  container.innerHTML = '';

  var days = (month && month.days) ? month.days : [];

  // ----- มุมมองรายการ / ปฏิทิน -----
  var view = homeView();
  var calHost = $('homeCalendar');
  var filterBar = $('dayFilterBar');
  var monthPrefix = state.year + '-' + String(state.monthIndex + 1).padStart(2, '0') + '-';
  if (state.selectedDay && state.selectedDay.indexOf(monthPrefix) !== 0) state.selectedDay = null;

  if (view === 'calendar') {
    calHost.hidden = false;
    calHost.innerHTML = buildCalendarHtml(state.year, state.monthIndex, {
      selected: state.selectedDay, marks: monthMarks(month)
    });
    calHost.querySelectorAll('.cal-cell[data-key]').forEach(function (c) {
      c.addEventListener('click', function () {
        // แตะวันเดิมซ้ำ = ยกเลิกเลือก กลับไปดูทั้งเดือน
        state.selectedDay = (state.selectedDay === c.dataset.key) ? null : c.dataset.key;
        renderHome();
      });
    });
    if (state.selectedDay) {
      var sel = state.selectedDay;
      days = days.filter(function (d) { return d.key === sel; });
      filterBar.hidden = false;
      $('dayFilterLabel').textContent = thaiDateLabel(sel);
    } else {
      filterBar.hidden = true;
    }
  } else {
    calHost.hidden = true;
    filterBar.hidden = true;
  }

  $('homeEmptyPig').hidden = !!days.length;
  if (!days.length) {
    empty.hidden = false;
    if (view === 'calendar' && state.selectedDay && month) {
      empty.textContent = 'ไม่มีรายการในวันนี้ — กดปุ่มดินสอ เพื่อบันทึกของวันที่เลือก';
    } else {
      empty.textContent = month
        ? 'ยังไม่มีรายการในเดือนนี้ กดปุ่มดินสอ เพื่อเริ่มบันทึก'
        : (isOnline() ? 'กำลังโหลดข้อมูลเดือนนี้...' : 'ยังไม่มีข้อมูลเดือนนี้ในเครื่อง ต่อเน็ตแล้วกด ⟳ เพื่อดึงข้อมูล');
    }
    return;
  }
  empty.hidden = true;

  // (v42) การ์ดต่อวัน: วันนี้กับเมื่อวานกางไว้ วันเก่ากว่านั้นพับเหลือบรรทัดเดียว แตะหัวการ์ดเพื่อกาง/พับ
  var yd = new Date(); yd.setDate(yd.getDate() - 1);
  var recentFrom = toDateStr(yd);
  var hasRecent = days.some(function (d) { return d.key >= recentFrom; });
  var isDayOpen = function (day, i) {
    if (days.length === 1) return true;
    if (dayOpen[day.key] !== undefined) return dayOpen[day.key];
    return day.key >= recentFrom || (!hasRecent && i === 0);
  };
  if (days.length > 2) {
    var bar = document.createElement('div');
    bar.className = 'day-tools';
    bar.innerHTML = '<b>รายการ</b><button type="button" id="dayAllBtn"></button>';
    container.appendChild(bar);
    bar.querySelector('button').addEventListener('click', function () {
      var open = !days.every(isDayOpen);
      days.forEach(function (d) { dayOpen[d.key] = open; });
      renderHome();
    });
  }
  var syncAllBtn = function () {
    if ($('dayAllBtn')) $('dayAllBtn').textContent = days.every(isDayOpen) ? 'พับทั้งหมด' : 'กางทั้งหมด';
  };
  syncAllBtn();

  days.forEach(function (day, dayIndex) {
    var group = document.createElement('div');
    group.className = 'day-group' + (day.key === todayStr() ? ' today' : '') + (isDayOpen(day, dayIndex) ? ' open' : '');

    var header = document.createElement('button');
    header.type = 'button';
    header.className = 'day-header';
    header.innerHTML = dayHeaderHtml(day);
    header.setAttribute('aria-expanded', String(isDayOpen(day, dayIndex)));
    header.addEventListener('click', function () {
      var open = !group.classList.contains('open');
      dayOpen[day.key] = open;
      if (open) fill();
      group.classList.toggle('open', open);
      header.setAttribute('aria-expanded', String(open));
      syncAllBtn();
    });
    group.appendChild(header);

    var card = document.createElement('div');
    card.className = 'tx-card';

    // (v43) วันที่พับอยู่ยังไม่ต้องสร้างแถว สร้างตอนกางครั้งแรก
    var filled = false;
    var fill = function () {
    if (filled) return;
    filled = true;
    day.items.slice().reverse().forEach(function (item) {
      var row = document.createElement('div');
      row.className = 'tx-row' + (item.pending ? ' pending' : '');
      var isTransfer = item.type === 'transfer';
      // มีหมายเหตุ = ใช้เป็นชื่อรายการ แล้วบอกหมวดไว้บรรทัดล่าง
      var title = isTransfer ? 'โอนเงิน' : (item.note || item.category);
      var sub = isTransfer ? item.account + ' → ' + item.toAccount + (item.note ? ' · ' + item.note : '')
        : (item.note ? item.category + ' · ' : '') + item.account;
      row.innerHTML =
        '<div class="tx-icon" style="--c:' + (isTransfer ? 'var(--transfer)' : catColor(item.type, item.category)) + '">' +
             iconHtml(isTransfer ? '🔁' : categoryIcon(item.type, item.category)) + '</div>' +
        '<div class="tx-info">' +
        '  <div class="tx-name">' + escapeHtml(title) + '</div>' +
        '  <div class="tx-account">' + (item.pending ? '<span class="pending-badge">รอซิงก์</span>' : '') + escapeHtml(sub) + '</div>' +
        '</div>' +
        '<div class="tx-amount ' + item.type + '">' + (item.type === 'expense' ? '−' : (item.type === 'income' ? '+' : '')) +
             escapeHtml(formatBaht(item.amount)) + '</div>';

      row.addEventListener('click', function () {
        if (item.pending) {
          showToast('รายการนี้ยังรอซิงก์อยู่ แก้ไขได้หลังซิงก์ขึ้นชีตแล้ว');
          return;
        }
        openTxModal({ item: item, dateStr: day.key });
      });

      card.appendChild(row);
    });
    };
    if (isDayOpen(day, dayIndex)) fill();

    group.appendChild(card);
    container.appendChild(group);
  });
}

// ===================== ปฏิทิน (เริ่มสัปดาห์วันอาทิตย์) =====================

var CAL_HEAD = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'];
var HOME_VIEW_KEY = 'moo-mee-tang-home-view';

function dateKey(y, m, d) {
  return y + '-' + String(m + 1).padStart(2, '0') + '-' + String(d).padStart(2, '0');
}

/** ย่อตัวเลขให้พอดีช่องปฏิทิน เช่น 1,250 / 12.5k / 125k */
function formatCompact(n) {
  n = Math.round(Number(n) || 0);
  if (n >= 100000) return Math.round(n / 1000) + 'k';
  if (n >= 10000) return (Math.round(n / 100) / 10).toString().replace(/\.0$/, '') + 'k';
  return n.toLocaleString('en-US');
}

/**
 * สร้างตารางปฏิทิน 1 เดือน
 * opts: { selected, marks: { 'yyyy-mm-dd': {income, expense} }, compact }
 */
function buildCalendarHtml(year, monthIndex, opts) {
  opts = opts || {};
  var first = new Date(year, monthIndex, 1).getDay();      // 0 = อาทิตย์ → ช่องแรก
  var days = new Date(year, monthIndex + 1, 0).getDate();
  var today = todayStr();
  var html = '<div class="cal-grid' + (opts.compact ? ' compact' : '') + '">';
  CAL_HEAD.forEach(function (h, i) {
    html += '<div class="cal-head' + (i === 0 ? ' sun' : (i === 6 ? ' sat' : '')) + '">' + h + '</div>';
  });
  for (var b = 0; b < first; b++) html += '<div class="cal-cell blank"></div>';
  for (var d = 1; d <= days; d++) {
    var key = dateKey(year, monthIndex, d);
    var dow = (first + d - 1) % 7;
    var mk = opts.marks && opts.marks[key];
    var cls = 'cal-cell' + (key === today ? ' today' : '') + (key === opts.selected ? ' selected' : '') +
      (dow === 0 ? ' sun' : '') + (mk ? ' has-data' : '') + (key > today ? ' future' : '');
    html += '<button type="button" class="' + cls + '" data-key="' + key + '"><span class="cal-num">' + d + '</span>';
    if (mk && !opts.compact) {
      if (mk.expense) html += '<span class="cal-amt exp">-' + formatCompact(mk.expense) + '</span>';
      if (mk.income) html += '<span class="cal-amt inc">+' + formatCompact(mk.income) + '</span>';
    } else if (mk && opts.compact) {
      html += '<span class="cal-dot"></span>';
    }
    html += '</button>';
  }
  return html + '</div>';
}

function monthMarks(month) {
  var marks = {};
  ((month && month.days) || []).forEach(function (day) {
    if ((day.items || []).length) marks[day.key] = { income: day.income, expense: day.expense };
  });
  return marks;
}

function homeView() {
  try { return localStorage.getItem(HOME_VIEW_KEY) || 'list'; } catch (e) { return 'list'; }
}

function setHomeView(v) {
  try { localStorage.setItem(HOME_VIEW_KEY, v); } catch (e) { /* ไม่เป็นไร */ }
  // เข้าโหมดปฏิทินในเดือนปัจจุบัน → เลือก "วันนี้" ไว้ให้เลย
  if (v === 'calendar' && !state.selectedDay) {
    var t = todayStr();
    if (t.indexOf(state.year + '-' + String(state.monthIndex + 1).padStart(2, '0')) === 0) state.selectedDay = t;
  }
  renderHome();
}

/** วันที่ตั้งต้นของรายการใหม่: วันที่เลือกในปฏิทิน (ถ้ามี) ไม่งั้นวันนี้ */
function defaultNewTxDate() {
  if (homeView() === 'calendar' && state.selectedDay && state.tab === 'home') return state.selectedDay;
  return todayStr();
}

function thaiDateLabel(str) {
  var d = parseDateStr(str);
  var label = THAI_DAYS_SHORT[d.getDay()] + ' ' + d.getDate() + ' ' + THAI_MONTHS_SHORT[d.getMonth()] + ' ' + (d.getFullYear() + 543);
  var t = todayStr();
  if (str === t) label += ' (วันนี้)';
  else {
    var y = new Date(); y.setDate(y.getDate() - 1);
    if (str === dateKey(y.getFullYear(), y.getMonth(), y.getDate())) label += ' (เมื่อวาน)';
  }
  return label;
}

// ----- ตัวเลือกวันที่ในฟอร์มรายการ (แทนปฏิทินของ iPhone ที่เริ่มวันจันทร์ตามการตั้งค่าเครื่อง) -----

var datePicker = { year: 0, monthIndex: 0 };

function setTxDate(str) {
  $('txDate').value = str;
  var d = parseDateStr(str);
  $('txDateBtn').textContent = str === todayStr() ? '📅 วันนี้' : '📅 ' + d.getDate() + ' ' + THAI_MONTHS_SHORT[d.getMonth()];
  $('txDateBtn').title = thaiDateLabel(str);
  $('txDatePicker').hidden = true;
  $('txDateBtn').classList.remove('open');
  if ($('txPanel')) setPadCollapsed(false);   // เลือกวันแล้ว เอาแป้นตัวเลขกลับมา
  updateScheduleHint();
}

function toggleDatePicker() {
  var pk = $('txDatePicker');
  if (!pk.hidden) { pk.hidden = true; $('txDateBtn').classList.remove('open'); setPadCollapsed(false); return; }
  var d = parseDateStr($('txDate').value || todayStr());
  datePicker.year = d.getFullYear();
  datePicker.monthIndex = d.getMonth();
  renderDatePicker();
  pk.hidden = false;
  setPadCollapsed(true);   // ย่อแป้นตัวเลข ให้เห็นปฏิทินเต็มเดือน
  if ($('txMiddle')) $('txMiddle').scrollTop = 0;
  $('txDateBtn').classList.add('open');
}

function renderDatePicker() {
  $('dpLabel').textContent = THAI_MONTHS_FULL[datePicker.monthIndex] + ' ' + (datePicker.year + 543);
  var grid = $('dpGrid');
  grid.innerHTML = buildCalendarHtml(datePicker.year, datePicker.monthIndex, {
    selected: $('txDate').value,
    compact: true,
    marks: monthMarks(state.months[monthKey(datePicker.year, datePicker.monthIndex)])
  });
  grid.querySelectorAll('.cal-cell[data-key]').forEach(function (c) {
    c.addEventListener('click', function () { setTxDate(c.dataset.key); });
  });
}

function shiftDatePicker(delta) {
  datePicker.monthIndex += delta;
  if (datePicker.monthIndex < 0) { datePicker.monthIndex = 11; datePicker.year--; }
  if (datePicker.monthIndex > 11) { datePicker.monthIndex = 0; datePicker.year++; }
  renderDatePicker();
}

/** ข้อมูลยืนยันตัวรายการ: เวลาบันทึก + ค่าเดิม — เซิร์ฟเวอร์ใช้หาแถวให้ถูกแม้แถวจะขยับไปแล้ว */
// ===================== หมายเหตุ: กัน Google Sheets แปลงเป็นวันที่/ตัวเลขเอง =====================
// เช่น พิมพ์ "7/11" (เซเว่น) ชีตจะเข้าใจว่าเป็นวันที่ 7 พ.ย. แล้วแอปอ่านกลับมาเป็น 2026-11-07
// ตอนส่งขึ้นชีต: ใส่ ' นำหน้าให้ชีตเก็บเป็นข้อความตรงตัว (เครื่องหมาย ' จะไม่แสดงในชีต)
function noteForSheet(note) {
  note = String(note || '');
  if (!note) return '';
  if (/^[\s\d\/\-\.:,+=%฿$()]+$/.test(note) || /^[=+\-@]/.test(note) || /^(true|false)$/i.test(note.trim())) return "'" + note;
  return note;
}
// หมายเหตุเก่าที่ชีตแปลงเป็นวันที่ไปแล้ว (อ่านกลับมาเป็น yyyy-mm-dd) → แสดงกลับเป็น วัน/เดือน เช่น 7/11
function cleanNote(note) {
  note = String(note || '');
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(note);
  if (m) return Number(m[3]) + '/' + Number(m[2]);
  if (note.charAt(0) === "'") return note.slice(1);
  return note;
}
function normalizeMonthNotes(month) {
  ((month && month.days) || []).forEach(function (d) {
    (d.items || []).forEach(function (it) { if (it.note) it.note = cleanNote(it.note); });
  });
  return month;
}
function txForSheet(tx) {
  var c = {};
  Object.keys(tx).forEach(function (k) { c[k] = tx[k]; });
  c.note = noteForSheet(tx.note);
  return c;
}

function expectedOf(item, dateStr) {
  return { key: item.key || '', type: item.type, category: item.category, amount: item.amount,
    account: item.account || '', dateStr: dateStr || item.dateStr || '' };
}

function confirmDeleteTx(item, where) {
  if (!confirm('ลบรายการนี้หรือไม่?')) return Promise.resolve(false);
  // where = { sheetName, monthKey, dateStr } ของเดือนที่รายการอยู่จริง (เช่นเปิดจากหน้าประวัติเดือนอื่น)
  var month = currentMonth();
  var sheetName = (where && where.sheetName) || (month && month.sheetName);
  if (!sheetName) return Promise.resolve(false);
  var key = (where && where.monthKey) || monthKey(state.year, state.monthIndex);

  return performWrite(
    'deleteTransaction',
    [sheetName, item.rowIndex, expectedOf(item, where && where.dateStr)],
    function () { deleteTransactionLocal(key, item.rowIndex); },
    'ลบรายการ ' + item.category
  ).then(function () { showToast('ลบรายการแล้ว'); return true; });
}

function renderAssets() {
  var data = state.assetsOverview || { total: 0, groups: [] };
  // คำนวณใหม่ในเครื่องเสมอ: รองรับข้อมูลจากเซิร์ฟเวอร์รุ่นเก่าที่ยังไม่รู้จักการเลือกรายตัว
  recomputeAssetTotals();
  $('assetsTotal').textContent = formatBaht(data.total);
  $('assetsGrandTotal').textContent = formatBaht(data.grandTotal);

  var TAG = { none: 'ไม่รวมยอด', some: 'รวมบางส่วน', all: '' };

  $('assetsByGroup').innerHTML = (data.groups || []).map(function (g) {
    var st = groupCountState(g);
    var note = st === 'all' ? '' : ' (' + TAG[st] + ')';
    return '<div class="asset-type-pill">' + escapeHtml(g.name + note) +
      ': <b>' + escapeHtml(formatBaht(g.subtotal)) + '</b></div>';
  }).join('');

  var list = $('assetList');
  list.innerHTML = '';

  (data.groups || []).forEach(function (g) {
    var block = document.createElement('div');
    block.className = 'asset-group-block';
    var st = groupCountState(g);

    var header = document.createElement('div');
    header.className = 'asset-group-header';
    header.innerHTML = '<span>' + escapeHtml(g.name) +
      (st === 'all' ? '' : '<span class="excluded-tag">' + TAG[st] + '</span>') + '</span>' +
      '<span>' + escapeHtml(formatBaht(g.subtotal)) + '</span>';
    block.appendChild(header);

    (g.assets || []).forEach(function (a, idx) {
      var counted = assetCounted(a, g);
      var card = document.createElement('div');
      // ป้าย "ไม่นับ" แสดงเฉพาะกลุ่มที่นับบางส่วน (ถ้าทั้งกลุ่มไม่นับ ป้ายที่หัวกลุ่มบอกแล้ว)
      card.className = 'asset-card' + (counted ? '' : ' not-counted');
      card.innerHTML =
        '<div class="asset-order-btns">' +
        '  <button class="order-btn up"' + (idx === 0 ? ' disabled' : '') + '>▲</button>' +
        '  <button class="order-btn down"' + (idx === g.assets.length - 1 ? ' disabled' : '') + '>▼</button>' +
        '</div>' +
        '<div class="asset-main">' +
        '  <div class="asset-icon">' + iconHtml(assetIcon(a)) + '</div>' +
        '  <div class="asset-name">' + escapeHtml(a.name) +
             (!counted && st === 'some' ? '<span class="excluded-tag small">ไม่นับ</span>' : '') + '</div>' +
        '  <div class="asset-balance">' + escapeHtml(formatBaht(a.balance)) + '</div>' +
        '</div>';

      card.querySelector('.asset-main').addEventListener('click', function () { openAssetHistory(a.name); });
      card.querySelector('.order-btn.up').addEventListener('click', function () { moveAssetLocalAndQueue(a, g, -1); });
      card.querySelector('.order-btn.down').addEventListener('click', function () { moveAssetLocalAndQueue(a, g, 1); });

      block.appendChild(card);
    });

    list.appendChild(block);
  });
  if (state.historyAsset && $('assetHistoryModal').classList.contains('open')) renderAssetHistory();
}

// ===================== ประวัติการใช้ของสินทรัพย์ (รายเดือน) =====================

/** แตะสินทรัพย์ = ดูว่าเดือนนี้เงินก้อนนี้ถูกใช้/รับ/โอนไปทำอะไรบ้าง */
function openAssetHistory(name) {
  state.historyAsset = name;
  state.historyYear = state.year;
  state.historyMonth = state.monthIndex;
  renderAssetHistory();
  $('historyScroll').scrollTop = 0;
  openModal('assetHistoryModal');
  ensureHistoryMonthLoaded();
}

function shiftHistoryMonth(delta) {
  var m = state.historyMonth + delta, y = state.historyYear;
  if (m < 0) { m = 11; y--; }
  if (m > 11) { m = 0; y++; }
  state.historyMonth = m; state.historyYear = y;
  renderAssetHistory();
  $('historyScroll').scrollTop = 0;
  ensureHistoryMonthLoaded();
}

function ensureHistoryMonthLoaded() {
  var y = state.historyYear, m = state.historyMonth;
  if (state.months[monthKey(y, m)] || !isOnline()) return;
  fetchMonth(y, m)
    .then(function () { if (state.historyYear === y && state.historyMonth === m) renderAssetHistory(); })
    .catch(function (err) { console.warn('fetch month failed', err); });
}

/** ผลของรายการหนึ่งต่อสินทรัพย์นี้: +เข้า / −ออก / 0 ไม่เกี่ยว */
function historyEffect(item, name) {
  var amt = Number(item.amount) || 0;
  if (item.type === 'transfer') {
    if (item.account === name && item.toAccount === name) return 0;
    if (item.account === name) return -amt;
    if (item.toAccount === name) return amt;
    return 0;
  }
  if (item.account !== name) return 0;
  return item.type === 'income' ? amt : -amt;
}

function renderAssetHistory() {
  var name = state.historyAsset;
  var found = findAssetLocal(name);
  if (!found) { closeModal('assetHistoryModal'); return; }
  var asset = found.asset;
  var y = state.historyYear, m = state.historyMonth;
  var month = state.months[monthKey(y, m)];

  $('historyIcon').innerHTML = iconHtml(assetIcon(asset));
  $('historyName').textContent = asset.name;
  $('historyBalance').textContent = 'คงเหลือตอนนี้ ' + formatBaht(asset.balance);
  $('historyMonthLabel').textContent = THAI_MONTHS_FULL[m] + ' ' + (y + 543);

  var inSum = 0, outSum = 0, count = 0;
  var list = $('historyList');
  list.innerHTML = '';

  ((month && month.days) || []).forEach(function (day) {
    var rows = [];
    (day.items || []).slice().reverse().forEach(function (item) {
      var eff = historyEffect(item, name);
      var involved = item.account === name || item.toAccount === name;
      if (!involved) return;
      if (eff > 0) inSum += eff; else outSum += -eff;
      count++;
      rows.push({ item: item, eff: eff });
    });
    if (!rows.length) return;

    var dayIn = 0, dayOut = 0;
    rows.forEach(function (r) { if (r.eff > 0) dayIn += r.eff; else dayOut += -r.eff; });

    var group = document.createElement('div');
    group.className = 'day-group';
    var header = document.createElement('div');
    header.className = 'day-header';
    header.innerHTML = '<span>' + escapeHtml(day.label || thaiDateLabel(day.key)) + '</span>' +
      '<span>' + (dayOut ? '−' + escapeHtml(formatBaht(dayOut)) : '') +
      (dayIn && dayOut ? ' · ' : '') + (dayIn ? '+' + escapeHtml(formatBaht(dayIn)) : '') + '</span>';
    group.appendChild(header);

    var card = document.createElement('div');
    card.className = 'tx-card';
    rows.forEach(function (r) {
      var item = r.item;
      var isTransfer = item.type === 'transfer';
      var title = isTransfer
        ? (item.account === name ? 'โอนออก → ' + item.toAccount : 'โอนเข้า ← ' + item.account)
        : item.category;
      var cls = isTransfer ? 'transfer' : item.type;
      var row = document.createElement('div');
      row.className = 'tx-row' + (item.pending ? ' pending' : '');
      row.innerHTML =
        '<div class="tx-icon">' + iconHtml(isTransfer ? '🔁' : categoryIcon(item.type, item.category)) + '</div>' +
        '<div class="tx-info">' +
        '  <div class="tx-cat ' + cls + '">' + escapeHtml(isTransfer ? 'โอนเงิน' : item.category) +
             (item.pending ? '<span class="pending-badge">รอซิงก์</span>' : '') + '</div>' +
        '  <div class="tx-account">' + escapeHtml(isTransfer ? title : (item.note || (item.type === 'income' ? 'รายรับ' : 'รายจ่าย'))) +
             (isTransfer && item.note ? ' · ' + escapeHtml(item.note) : '') + '</div>' +
        '</div>' +
        '<div class="tx-amount ' + (r.eff > 0 ? 'income' : (isTransfer ? 'transfer' : 'expense')) + '">' +
          (r.eff > 0 ? '+' : (r.eff < 0 ? '−' : '')) + escapeHtml(formatBaht(Number(item.amount) || 0)) + '</div>';
      row.addEventListener('click', function () {
        if (item.pending) { showToast('รายการนี้ยังรอซิงก์อยู่ แก้ไขได้หลังซิงก์ขึ้นชีตแล้ว'); return; }
        openTxModal({ item: item, dateStr: day.key, year: y, monthIndex: m });
      });
      card.appendChild(row);
    });
    group.appendChild(card);
    list.appendChild(group);
  });

  $('historyIn').textContent = '+' + formatBaht(inSum);
  $('historyOut').textContent = '−' + formatBaht(outSum);
  var net = inSum - outSum;
  var netEl = $('historyNet');
  netEl.textContent = (net > 0 ? '+' : (net < 0 ? '−' : '')) + formatBaht(Math.abs(net));
  netEl.style.color = net < 0 ? 'var(--red)' : (net > 0 ? 'var(--green)' : '');

  var empty = $('historyEmpty');
  if (count) { empty.hidden = true; }
  else {
    empty.hidden = false;
    empty.textContent = month
      ? 'เดือนนี้ยังไม่มีรายการของ ' + asset.name
      : (isOnline() ? 'กำลังโหลดข้อมูลเดือนนี้...' : 'ยังไม่มีข้อมูลเดือนนี้ในเครื่อง ต่อเน็ตแล้วลองใหม่');
  }
}

function moveAssetLocalAndQueue(asset, group, direction) {
  performWrite('moveAsset', [asset.name, direction], function () {
    var arr = group.assets;
    var i = arr.indexOf(asset);
    var j = i + direction;
    if (i < 0 || j < 0 || j >= arr.length) return;
    arr[i] = arr[j];
    arr[j] = asset;
    // สลับเลขลำดับให้ตรงกับที่เซิร์ฟเวอร์จะทำ
    var tmp = arr[i].order; arr[i].order = arr[j].order; arr[j].order = tmp;
  }, 'ย้ายลำดับ ' + asset.name);
}

/** ดึงรายการทีละรายการของเดือน (ประเภทที่เลือก, หรือเฉพาะหมวด) เรียงจากมากไปน้อย */
function monthItemsSorted(month, type, category) {
  var out = [];
  ((month && month.days) || []).forEach(function (day) {
    (day.items || []).forEach(function (it) {
      if (it.type !== type) return;
      if (category && (it.category || 'ไม่ระบุหมวดหมู่') !== category) return;
      out.push({ item: it, dateStr: day.key });
    });
  });
  out.sort(function (a, b) { return (Number(b.item.amount) || 0) - (Number(a.item.amount) || 0); });
  return out;
}

function shortThaiDate(str) {
  var d = parseDateStr(str);
  return THAI_DAYS_SHORT[d.getDay()] + ' ' + d.getDate() + ' ' + THAI_MONTHS_SHORT[d.getMonth()];
}

/** แถวรายการเดี่ยวในหน้าวิเคราะห์ (แตะเพื่อแก้ไข) */
function analysisItemRow(entry, rank) {
  var it = entry.item;
  var row = document.createElement('div');
  row.className = 'top-row' + (it.pending ? ' pending' : '');
  var sign = it.type === 'income' ? '+' : '-';
  row.innerHTML =
    (rank ? '<span class="top-rank r' + rank + '">' + rank + '</span>' : '') +
    '<div class="tx-icon">' + iconHtml(categoryIcon(it.type, it.category)) + '</div>' +
    '<div class="top-info">' +
    '  <div class="top-note">' + escapeHtml(it.note || it.category) + '</div>' +
    '  <div class="top-meta">' + escapeHtml(shortThaiDate(entry.dateStr) + ' · ' +
         (it.note ? it.category + ' · ' : '') + it.account) + '</div>' +
    '</div>' +
    '<div class="top-amount ' + it.type + '">' + sign + escapeHtml(formatBaht(it.amount)) + '</div>';
  row.addEventListener('click', function () {
    if (it.pending) { showToast('รายการนี้ยังรอซิงก์อยู่ แก้ไขได้หลังซิงก์ขึ้นชีตแล้ว'); return; }
    openTxModal({ item: it, dateStr: entry.dateStr });
  });
  return row;
}

/** ส่วน "จ่ายเยอะที่สุด" ใต้รายการหมวดหมู่ */
function renderTopItems(month, type) {
  var host = $('analysisTop');
  host.innerHTML = '';
  var all = monthItemsSorted(month, type);
  if (!all.length) { host.hidden = true; return; }
  host.hidden = false;
  var limit = state.topShowAll ? all.length : 10;
  var title = document.createElement('div');
  title.className = 'top-title';
  title.innerHTML = '<span>🏆 ' + (type === 'income' ? 'รับเข้ามากที่สุด' : 'จ่ายเยอะที่สุด') + '</span>' +
    '<span class="top-count">' + all.length + ' รายการ</span>';
  host.appendChild(title);
  var card = document.createElement('div');
  card.className = 'tx-card';
  all.slice(0, limit).forEach(function (e, i) { card.appendChild(analysisItemRow(e, i + 1)); });
  host.appendChild(card);
  if (all.length > 10) {
    var more = document.createElement('button');
    more.className = 'secondary-btn';
    more.textContent = state.topShowAll ? 'ย่อเหลือ 10 อันดับ' : 'ดูทั้งหมด ' + all.length + ' รายการ';
    more.addEventListener('click', function () { state.topShowAll = !state.topShowAll; renderAnalysis(); });
    host.appendChild(more);
  }
}

/** แตะแถวหมวดหมู่ = กาง/หุบ ดูรายการในหมวดนั้น เรียงจากมากไปน้อย */
function attachCategoryExpand(row, month, type, name) {
  row.classList.add('expandable');
  var key = type + '|' + name;
  var open = state.analysisOpenCat === key;
  row.classList.toggle('open', open);
  row.addEventListener('click', function () {
    state.analysisOpenCat = (state.analysisOpenCat === key) ? null : key;
    renderAnalysis();
  });
  if (!open) return null;
  var box = document.createElement('div');
  box.className = 'cat-items';
  monthItemsSorted(month, type, name).forEach(function (e) { box.appendChild(analysisItemRow(e)); });
  return box;
}

/** สีประจำหมวด: คงที่ตามลำดับในรายการหมวดหมู่ */
function catColor(type, name) {
  var list = state.categories[type] || [];
  for (var i = 0; i < list.length; i++) if (list[i].name === name) return PALETTE[i % PALETTE.length];
  return PALETTE[0];
}

var dayOpen = {};   // วันที่ผู้ใช้แตะกาง/พับเอง (จำไว้จนกว่าจะปิดแอป)
var THAI_DAYS_FULL = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัส', 'ศุกร์', 'เสาร์'];

/** หัวการ์ดของแต่ละวัน: ชื่อวัน · อีโมจิของรายการในวันนั้น (เห็นตอนพับ) · ยอดจ่ายรวม */
function dayHeaderHtml(day) {
  var d = parseDateStr(day.key), y = new Date();
  y.setDate(y.getDate() - 1);
  var full = THAI_DAYS_FULL[d.getDay()], date = d.getDate() + ' ' + THAI_MONTHS_SHORT[d.getMonth()];
  var rel = day.key === todayStr() ? 'วันนี้' : (day.key === toDateStr(y) ? 'เมื่อวาน' : '');
  var icons = [], items = (day.items || []).slice().reverse();
  items.forEach(function (it) {
    var h = iconHtml(it.type === 'transfer' ? '🔁' : categoryIcon(it.type, it.category));
    if (icons.indexOf(h) < 0) icons.push(h);
  });
  var shown = icons.slice(0, 3);
  var more = icons.length - shown.length;
  return '<span class="dh-name"><b>' + (rel || full) + '</b><small>' + (rel ? full + ' ' : '') + date +
      (day.income ? ' · <i>รับ ' + escapeHtml(formatBaht(day.income)) + '</i>' : '') + '</small></span>' +
    '<span class="dh-icons">' + shown.map(function (h) { return '<span>' + h + '</span>'; }).join('') + (more ? '<em>+' + more + '</em>' : '') + '</span>' +
    '<span class="dh-sum">' + (day.expense ? escapeHtml(formatBaht(day.expense)) : '') + '</span>' +
    '<svg viewBox="0 0 24 24" class="ln dh-chev"><path d="M6 9l6 6 6-6"/></svg>';
}

// ===================== (v40) เทียบกับเดือนที่แล้ว =====================
var prevTried = {};   // เดือนที่ลองดึงแล้ว ไม่ดึงซ้ำทุกครั้งที่วาดหน้า

/** เดือนปัจจุบันเทียบแค่ช่วงวันที่ 1 ถึงวันนี้ ของทั้งสองเดือน — เดือนที่จบแล้วเทียบทั้งเดือน */
function monthCompare(y, m, type) {
  var now = new Date();
  var diff = (y - now.getFullYear()) * 12 + (m - now.getMonth());
  var cur = state.months[monthKey(y, m)];
  if (diff > 0 || !cur) return null;
  var pd = new Date(y, m - 1, 1), py = pd.getFullYear(), pm = pd.getMonth();
  var prev = state.months[monthKey(py, pm)];
  var res = { isCurrent: diff === 0, cut: diff === 0 ? now.getDate() : 31, py: py, pm: pm,
    days: new Date(y, m + 1, 0).getDate(), prevDays: new Date(py, pm + 1, 0).getDate(), ready: false };
  if (!prev) {
    var k = monthKey(py, pm);
    if (booted && !prevTried[k] && isOnline()) {
      prevTried[k] = true;
      fetchMonth(py, pm).then(function () { renderCurrentTab(); })
        .catch(function (err) { console.warn('fetch previous month failed', err); });
    }
    return res;
  }
  var tally = function (month, cut) {
    var t = { sum: 0, daily: [], cats: {}, count: 0 };
    (month.days || []).forEach(function (d) {
      var n = Number(d.key.slice(8));
      (d.items || []).forEach(function (it) {
        if (it.type !== type) return;
        var a = Number(it.amount) || 0, c = it.category || 'ไม่ระบุหมวดหมู่';
        t.daily[n] = (t.daily[n] || 0) + a;
        t.count++;
        if (n > cut) return;
        t.sum += a; t.cats[c] = (t.cats[c] || 0) + a;
      });
    });
    return t;
  };
  res.cur = tally(cur, res.cut);
  res.prev = tally(prev, res.cut);
  res.delta = Math.round((res.cur.sum - res.prev.sum) * 100) / 100;
  res.ready = res.prev.count > 0;
  return res;
}

function setDeltaPill(el, cmp, type) {
  var d = cmp.delta, what = cmp.isCurrent ? 'เดือนที่แล้ว' : THAI_MONTHS_SHORT[cmp.pm];
  var good = type === 'income' ? d > 0 : d < 0;
  el.className = 'delta-pill ' + (d === 0 ? '' : (good ? 'good' : 'bad'));
  el.textContent = d === 0 ? 'เท่ากับ' + what
    : (d < 0 ? '↓ น้อยกว่า' : '↑ มากกว่า') + what + ' ' + formatBaht(Math.round(Math.abs(d)));
}

function cumulative(daily, upto) {
  var out = [0], s = 0;
  for (var i = 1; i <= upto; i++) { s += daily[i] || 0; out.push(s); }
  return out;
}

function renderCompareCard(cmp, type, total) {
  var host = $('compareCard');
  host.hidden = false;
  var income = type === 'income';
  var html = '<small>' + (income ? 'รับมา' : 'ใช้ไป') + (cmp && cmp.isCurrent ? 'ถึงวันที่ ' + cmp.cut : 'ทั้งเดือน') + '</small>' +
    '<div class="cmp-total">' + escapeHtml(formatBaht(total)) + '</div>';
  if (!cmp || !cmp.ready) { host.innerHTML = html + (cmp ? '<p class="cmp-none">ยังไม่มีข้อมูลเดือนก่อนให้เทียบ</p>' : ''); return; }
  var a = cumulative(cmp.cur.daily, Math.min(cmp.cut, cmp.days)), b = cumulative(cmp.prev.daily, cmp.prevDays);
  var span = Math.max(cmp.days, cmp.prevDays);
  var max = Math.max(a[a.length - 1], b[b.length - 1], 1) * 1.05;
  var X = function (i) { return (8 + i * 334 / span).toFixed(1); };
  var Y = function (v) { return (150 - v * 138 / max).toFixed(1); };
  var pts = function (arr) { return arr.map(function (v, i) { return X(i) + ',' + Y(v); }).join(' '); };
  var last = a.length - 1, lx = Number(X(last));
  html += '<div><span class="delta-pill" id="cmpPill"></span></div>' +
    '<svg viewBox="0 0 350 176" class="cmp-chart" role="img" aria-label="ยอดสะสมเดือนนี้เทียบกับเดือนก่อน">' +
    '<line x1="8" x2="342" y1="150" y2="150" class="ax"/>' +
    '<polyline points="' + pts(b) + '" class="l0"/>' +
    '<polygon points="' + X(0) + ',150 ' + pts(a) + ' ' + X(last) + ',150" class="ar"/>' +
    '<polyline points="' + pts(a) + '" class="l1"/>' +
    '<circle cx="' + X(last) + '" cy="' + Y(a[last]) + '" r="5" class="dot"/>' +
    (cmp.isCurrent && lx > 60 ? '<text x="8" y="170">1</text>' : '') +
    (cmp.isCurrent && lx < 290 ? '<text x="342" y="170" text-anchor="end">' + span + '</text>' : '') +
    (cmp.isCurrent ? '<text x="' + Math.min(318, Math.max(32, lx)) + '" y="170" text-anchor="middle">วันนี้ ' + cmp.cut + '</text>'
      : '<text x="8" y="170">1</text><text x="342" y="170" text-anchor="end">' + span + '</text>') +
    '</svg><div class="cmp-legend"><span><i></i>' + (cmp.isCurrent ? 'เดือนนี้' : THAI_MONTHS_SHORT[state.monthIndex]) +
    '</span><span><i class="p"></i>' + (cmp.isCurrent ? 'เดือนที่แล้ว' : THAI_MONTHS_SHORT[cmp.pm]) + '</span></div>';
  host.innerHTML = html;
  setDeltaPill($('cmpPill'), cmp, type);
}

// ===================== (v40) เพิ่มด่วน: กดดินสอค้าง =====================
var quickItems = [];
var quickGuard = 0;   // กันนิ้วที่เพิ่งยกจากการกดค้าง ไปโดนปุ่มในหน้าที่เพิ่งเปิด

/** หารายการที่จดบ่อยจากเดือนที่มีในเครื่อง: หมวด + บัญชี + หมายเหตุ เดียวกัน = รายการเดียวกัน ใช้ยอดที่จดช่วงหลัง */
function buildQuickItems() {
  var map = {}, accounts = {}, cats = {}, sched = {};
  allAssetsFlat().forEach(function (a) { accounts[a.name] = true; });
  (state.categories.expense || []).forEach(function (c) { cats[c.name] = true; });
  var keyOf = function (x) { return [x.category, x.account, cleanNote(x.note).trim().toLowerCase()].join('|'); };
  // รายการที่ตั้งให้บันทึกเองทุกเดือน/สัปดาห์อยู่แล้ว ไม่ต้องมาซ้ำในนี้
  (state.scheduled || []).forEach(function (x) { if (x.active && x.repeat !== 'once') sched[keyOf(x)] = true; });
  Object.keys(state.months).forEach(function (mk) {
    (state.months[mk].days || []).forEach(function (d) {
      (d.items || []).forEach(function (it) {
        var amt = Number(it.amount) || 0, k = keyOf(it);
        if (it.type !== 'expense' || amt <= 0 || !accounts[it.account] || !cats[it.category] || sched[k]) return;
        var e = map[k] || (map[k] = { category: it.category, account: it.account, note: '', count: 0, last: '', seen: [] });
        e.count++;
        e.seen.push({ d: d.key, a: amt });
        if (d.key >= e.last) { e.last = d.key; e.note = cleanNote(it.note).trim(); }
      });
    });
  });
  // จดแค่ครั้งเดียวยังไม่นับว่า "จดบ่อย"
  return Object.keys(map).filter(function (k) { return map[k].count >= 2; }).map(function (k) {
    var e = map[k];
    // ราคาขึ้นลงได้ จึงดูแค่ 5 ครั้งหลังสุด (เท่ากัน = เอาครั้งล่าสุด)
    var recent = e.seen.sort(function (x, y) { return y.d > x.d ? 1 : (y.d < x.d ? -1 : 0); }).slice(0, 5);
    var n = {}, best = null;
    recent.forEach(function (x) { n[x.a] = (n[x.a] || 0) + 1; });
    recent.forEach(function (x) { if (best === null || n[x.a] > n[best]) best = x.a; });
    e.amount = best;
    return e;
  }).sort(function (x, y) { return y.count - x.count || (y.last > x.last ? 1 : (y.last < x.last ? -1 : 0)); }).slice(0, 6);
}

function openQuickAdd() {
  quickItems = buildQuickItems();
  renderQuickList();
  openModal('quickModal');
}

function renderQuickList() {
  var host = $('quickList');
  host.innerHTML = quickItems.length ? '' : '<p class="empty-state">ยังไม่มีรายการที่จดบ่อย จดไปสักพักแล้วจะขึ้นมาให้เอง</p>';
  quickItems.forEach(function (q) {
    var row = document.createElement('div');
    row.className = 'qa-row';
    var label = q.note || q.category;
    row.innerHTML = '<button type="button" class="qa-main"><span class="tx-icon" style="--c:' + catColor('expense', q.category) + '">' +
      iconHtml(categoryIcon('expense', q.category)) + '</span><span class="tx-info"><span class="tx-name">' + escapeHtml(label) + '</span>' +
      '<span class="tx-account' + (q.saved ? ' saved' : '') + '">' +
      escapeHtml(q.saved ? 'บันทึกแล้ว' : (q.note ? q.category + ' · ' : '') + q.account) + '</span></span>' +
      '<b>' + escapeHtml(formatBaht(q.amount)) + '</b></button>' +
      (q.saved ? '<button type="button" class="qa-undo"' + (q.busy ? ' disabled' : '') + '>' + (q.busy ? 'รอสักครู่' : 'เลิกทำ') + '</button>'
        : '<button type="button" class="qa-add" aria-label="บันทึก ' + escapeHtml(label) + '">+</button>');
    row.querySelector('.qa-main').addEventListener('click', function () { if (!q.saved) openQuickInForm(q); });
    if (q.saved) row.querySelector('.qa-undo').addEventListener('click', function () { undoQuick(q); });
    else row.querySelector('.qa-add').addEventListener('click', function () { saveQuick(q); });
    host.appendChild(row);
  });
}

/** แตะชื่อรายการ = เปิดฟอร์มเต็มที่กรอกไว้ให้แล้ว เผื่อแก้ยอดก่อนบันทึก */
function openQuickInForm(q) {
  closeModal('quickModal');
  openTxModal(null, { type: 'expense' });
  setTxDate(todayStr());
  selectIfExists($('txCategory'), q.category);
  selectIfExists($('txAccount'), q.account);
  $('txAmount').value = String(q.amount);
  $('txNote').value = q.note;
  updateCalcPreview();
  renderTxPickers();
}

function saveQuick(q) {
  if (q.saved) return;
  var tx = { dateStr: todayStr(), type: 'expense', category: q.category, account: q.account, amount: q.amount, note: q.note };
  var d = new Date();
  state.year = d.getFullYear(); state.monthIndex = d.getMonth();
  q.saved = tx; q.uid = newUid();
  q.write = performWrite('addTransaction', [txForSheet(tx)], function () { addTransactionLocal(tx); }, 'บันทึก ' + q.category, q.uid);
  renderQuickList();
}

/** เลิกทำ: ยังไม่ได้ส่งขึ้นชีต = เอาออกจากคิว · ส่งไปแล้ว = รอผลก่อน แล้วสั่งลบแถวนั้น */
function undoQuick(q) {
  if (!q.saved || q.busy) return;
  q.busy = true;
  renderQuickList();
  var tx = q.saved;
  var finish = function (ok, msg) { q.busy = false; if (ok) q.saved = null; renderQuickList(); showToast(msg); };
  q.write
    .then(function () { return state.syncing ? state.syncPromise : null; })
    .then(function () { return outboxAll(); })
    .then(function (items) {
      var entry = items.filter(function (it) { return it.uid === q.uid; })[0];
      if (entry) {
        if (sentUids[q.uid]) { finish(false, 'ยังไม่ได้คำตอบจากชีต ลองเลิกทำอีกครั้งหลังซิงก์'); return; }
        return outboxDelete(entry.id).then(function () {
          removePendingLocal(tx);
          return persistLocalState();
        }).then(refreshOutboxCount).then(function () { renderSyncStatus(); renderCurrentTab(); finish(true, 'เลิกทำแล้ว'); });
      }
      var d = parseDateStr(tx.dateStr), mk = monthKey(d.getFullYear(), d.getMonth()), month = state.months[mk];
      var day = month && (month.days || []).filter(function (x) { return x.key === tx.dateStr; })[0];
      var hit = null;
      ((day && day.items) || []).forEach(function (it) {
        if (!it.pending && it.rowIndex && sameTx(it, tx) && (!hit || it.rowIndex > hit.rowIndex)) hit = it;
      });
      if (!hit) { finish(false, 'หารายการนี้ไม่เจอ ลองลบจากหน้าหลักแทน'); return; }
      return performWrite('deleteTransaction', [month.sheetName, hit.rowIndex, expectedOf(hit, tx.dateStr)],
        function () { deleteTransactionLocal(mk, hit.rowIndex); }, 'เลิกทำ ' + tx.category)
        .then(function () { finish(true, 'เลิกทำแล้ว'); });
    })
    .catch(function (err) { console.warn('undo failed', err); finish(false, 'เลิกทำไม่สำเร็จ ลองลบจากหน้าหลักแทน'); });
}

/** กดดินสอค้าง ~0.45 วิ = เพิ่มด่วน · แตะปกติ = ฟอร์มเต็มเหมือนเดิม */
function bindFabHold() {
  var slot = document.querySelector('.nav-add-slot');
  var timer = null, held = false, x0 = 0, y0 = 0;
  var cancel = function () { clearTimeout(timer); timer = null; };
  slot.addEventListener('pointerdown', function (e) {
    held = false; x0 = e.clientX; y0 = e.clientY; cancel();
    timer = setTimeout(function () { held = true; quickGuard = Infinity; openQuickAdd(); }, 450);
  });
  slot.addEventListener('pointermove', function (e) { if (Math.abs(e.clientX - x0) + Math.abs(e.clientY - y0) > 14) cancel(); });
  ['pointerup', 'pointercancel'].forEach(function (n) {
    window.addEventListener(n, function () { cancel(); if (quickGuard === Infinity) quickGuard = Date.now() + 350; });
  });
  slot.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  slot.addEventListener('click', function (e) {
    if (held) { held = false; e.stopPropagation(); e.preventDefault(); }
  }, true);
  $('quickModal').addEventListener('click', function (e) {
    if (Date.now() < quickGuard) { e.stopPropagation(); e.preventDefault(); }
  }, true);
}

// ===================== (v40) เลือกเดือน =====================
var pickYear = 0;
function openMonthPicker() {
  pickYear = state.year;
  renderMonthPicker();
  openModal('monthModal');
}
function renderMonthPicker() {
  var now = new Date();
  $('mpYear').textContent = 'พ.ศ. ' + (pickYear + 543);
  $('mpGrid').innerHTML = THAI_MONTHS_SHORT.map(function (n, i) {
    var cls = (pickYear === state.year && i === state.monthIndex ? 'selected' : '') +
      (pickYear === now.getFullYear() && i === now.getMonth() ? ' now' : '');
    return '<button type="button" class="' + cls + '" data-m="' + i + '">' + n + '</button>';
  }).join('');
  $('mpCalendar').hidden = state.tab !== 'home';
  $('mpCalendar').textContent = homeView() === 'calendar' ? 'ปิดปฏิทินรายวัน' : 'เปิดปฏิทินรายวัน';
}

function renderAnalysis() {
  var month = currentMonth();
  var host = $('chartHost');
  var listEl = $('analysisList');
  var emptyEl = $('analysisEmpty');
  var summaryAll = $('analysisSummaryAll');

  listEl.innerHTML = '';

  if (state.analysisType === 'all') {
    summaryAll.hidden = false;
    $('compareCard').hidden = true;
    $('analysisListHead').hidden = true;
    $('chartHead').hidden = true;
    var comb = computeAnalysisCombined(month);

    $('allIncomeTotal').textContent = formatBaht(comb.totalIncome);
    $('allExpenseTotal').textContent = formatBaht(comb.totalExpense);
    var netEl = $('allNetTotal');
    netEl.textContent = formatBaht(comb.net);
    netEl.style.color = comb.net >= 0 ? 'var(--green)' : 'var(--red)';

    host.innerHTML = renderBarsSvg([
      { label: 'รายได้', value: comb.totalIncome, color: 'var(--green)' },
      { label: 'ค่าใช้จ่าย', value: comb.totalExpense, color: 'var(--red)' }
    ]);

    if (!comb.categories.length) { host.innerHTML = ''; emptyEl.hidden = false; $('analysisTop').hidden = true; return; }
    emptyEl.hidden = true;

    comb.categories.forEach(function (c) {
      var color = c.type === 'income' ? 'var(--green)' : 'var(--red)';
      var sign = c.type === 'income' ? '+' : '-';
      var row = document.createElement('div');
      row.className = 'analysis-row';
      row.innerHTML =
        '<span class="color-dot" style="background:' + color + '"></span>' +
        '<span class="analysis-name">' + escapeHtml(c.name) + '</span>' +
        '<span class="analysis-amount" style="color:' + color + '">' +
        sign + escapeHtml(formatBaht(c.amount)) + '</span>';
      listEl.appendChild(row);
      var box = attachCategoryExpand(row, month, c.type, c.name);
      if (box) listEl.appendChild(box);
    });
    renderTopItems(month, 'expense');
    return;
  }

  summaryAll.hidden = true;
  var data = computeAnalysis(month, state.analysisType);
  var valueColor = state.analysisType === 'income' ? 'var(--green)' : 'var(--red)';
  host.innerHTML = data.categories.length ? renderDonutSvg(data.categories, data.total, 'รวม', valueColor) : '';
  $('chartHead').hidden = !data.categories.length;
  $('analysisListHead').hidden = !data.categories.length;
  $('compareCard').hidden = !data.categories.length;

  if (!data.categories.length) { emptyEl.hidden = false; $('analysisTop').hidden = true; return; }
  emptyEl.hidden = true;

  var type = state.analysisType;
  var cmp = monthCompare(state.year, state.monthIndex, type);
  var ready = cmp && cmp.ready;
  renderCompareCard(cmp, type, data.total);
  $('analysisListHead').innerHTML = '<b>' + (ready ? 'เทียบทีละหมวด' : 'แยกตามหมวด') + '</b>' + (ready
    ? '<span>กับ' + (cmp.isCurrent ? 'วันที่ 1–' + Math.min(cmp.cut, cmp.prevDays) + ' ' : '') + THAI_MONTHS_SHORT[cmp.pm] + '</span>' : '');

  var rows = data.categories.slice();
  // หมวดที่เดือนก่อนมีแต่เดือนนี้ไม่มี ก็ต้องโชว์ ไม่งั้นผลต่างรวมกันไม่ลงตัว
  if (ready) Object.keys(cmp.prev.cats).forEach(function (n) {
    if (!data.categories.some(function (c) { return c.name === n; })) rows.push({ name: n, amount: 0, percent: 0, color: 'var(--border)', gone: true });
  });
  var top = data.categories[0].amount || 1;
  rows.forEach(function (c) {
    var row = document.createElement('div');
    row.className = 'analysis-row';
    var delta = '';
    if (ready) {
      var dv = Math.round((cmp.cur.cats[c.name] || 0) - (cmp.prev.cats[c.name] || 0));
      delta = '<span class="an-delta ' + (dv === 0 ? '' : ((type === 'income' ? dv > 0 : dv < 0) ? 'good' : 'bad')) + '">' +
        (dv === 0 ? 'เท่าเดิม' : (dv > 0 ? '+' : '−') + Math.abs(dv).toLocaleString('en-US')) + '</span>';
    }
    row.innerHTML =
      '<span class="tx-icon" style="--c:' + c.color + '">' + iconHtml(categoryIcon(type, c.name)) + '</span>' +
      '<span class="an-mid"><span class="an-line"><span class="analysis-name">' + escapeHtml(c.name) + '</span>' +
      '<span class="analysis-percent">' + escapeHtml(String(c.percent)) + '%</span>' +
      '<b>' + escapeHtml(formatBaht(c.amount)) + '</b></span>' +
      '<span class="an-bar"><i style="width:' + Math.max(c.amount ? 2 : 0, c.amount / top * 100).toFixed(1) + '%;background:' + c.color + '"></i></span></span>' + delta;
    listEl.appendChild(row);
    if (c.gone) return;
    var box = attachCategoryExpand(row, month, type, c.name);
    if (box) listEl.appendChild(box);
  });
  renderTopItems(month, state.analysisType);
}

// ===================== หน้าเพิ่มเติม: เมนูไอคอน =====================

var MORE_MENU = [
  { label: 'เพิ่มด่วน', icon: 'quick', action: function () { openQuickAdd(); } },
  { label: 'หมวดหมู่', icon: 'categories', page: 'categories' },
  { label: 'บัญชี', icon: 'accounts', tab: 'assets' },
  { label: 'โอนเงิน', icon: 'transfer', action: function () { openTxModal(null); setTxType('transfer'); applyLastAccounts('transfer'); renderTxPickers(); } },
  { label: 'ล่วงหน้า', icon: 'schedule', page: 'scheduled' },
  { label: 'จัดการกลุ่ม', icon: 'groups', action: function () { renderGroupsManageUI(); openModal('groupsModal'); } },
  { label: 'การวิเคราะห์', icon: 'analysis', tab: 'analysis' },
  { label: 'ธีมสี', icon: 'theme', page: 'theme' },
  { label: 'การตั้งค่า', icon: 'settings', page: 'settings' },
  { label: 'ซิงก์ข้อมูล', icon: 'sync', page: 'sync' },
  { label: 'เกี่ยวกับ', icon: 'about', page: 'about' }
];

function renderMoreMenu() {
  var el = $('moreMenu');
  var icons = window.MMT_ICONS || {};
  el.innerHTML = MORE_MENU.map(function (m, i) {
    var badge = (m.page === 'sync' && state.outboxCount) ? '<span class="menu-badge">' + state.outboxCount + '</span>' : '';
    return '<button class="menu-tile" data-i="' + i + '">' + badge +
      '<span class="menu-icon">' + (icons[m.icon] || '') + '</span><span class="menu-label">' + escapeHtml(m.label) + '</span></button>';
  }).join('');
  el.querySelectorAll('.menu-tile').forEach(function (b) {
    b.addEventListener('click', function () {
      var m = MORE_MENU[Number(b.dataset.i)];
      if (m.page) openMorePage(m.page);
      else if (m.tab) switchTab(m.tab);
      else if (m.action) m.action();
    });
  });
}

function openMorePage(name) {
  state.morePage = name;
  $('moreMenu').hidden = !!name;
  $('moreHello').hidden = !!name;
  document.querySelectorAll('.more-page').forEach(function (p) { p.hidden = p.dataset.page !== name; });
  if (name === 'sync') renderConnInfo();
  if (name === 'scheduled') renderScheduledList();
  if (name === 'settings') {
    $('hapticsToggle').checked = prefOn(HAPTICS_KEY);
    $('mascotToggle').checked = prefOn(MASCOT_KEY);
  }
  scrollMainTop();
}

/** เลื่อนเนื้อหากลับขึ้นบนสุด (ตอนนี้เนื้อหาเลื่อนในกล่อง main ไม่ใช่ทั้งหน้า) */
function scrollMainTop() {
  var m = document.querySelector('#app main');
  if (m) m.scrollTop = 0;
  window.scrollTo(0, 0);
}

function renderMore() {
  renderMoreMenu();
  openMorePage(state.morePage || null);
  renderCategoryTiles('incomeCatList', 'income');
  renderCategoryTiles('expenseCatList', 'expense');
  renderThemes();
  $('appVersion').textContent = APP_VERSION;
  renderSyncStatus();
}

function renderCategoryTiles(elId, type) {
  var el = $(elId);
  var list = state.categories[type] || [];
  el.innerHTML = list.map(function (c, i) {
    return '<button class="cat-tile" data-i="' + i + '">' +
      '<span class="cat-icon">' + iconHtml(c.icon || categoryIcon(type, '')) + '</span>' +
      '<span class="cat-name">' + escapeHtml(c.name) + '</span></button>';
  }).join('') +
    '<button class="cat-tile add" data-add="1"><span class="cat-icon">＋</span><span class="cat-name">เพิ่ม</span></button>';

  el.querySelectorAll('.cat-tile').forEach(function (btn) {
    btn.addEventListener('click', function () {
      if (btn.dataset.add) openCategoryModal(type, null);
      else openCategoryModal(type, list[Number(btn.dataset.i)]);
    });
  });
}

function renderThemes() {
  var el = $('themeList');
  if (!el) return;
  var cur = currentThemeId();
  el.innerHTML = THEMES.map(function (t) {
    return '<button class="theme-opt' + (t.id === cur ? ' selected' : '') + '" data-id="' + t.id + '">' +
      '<div class="theme-swatch" style="background:' + t.dots[0] + '">' +
      t.dots.slice(1).map(function (d) { return '<i style="background:' + d + '"></i>'; }).join('') +
      '</div><div class="theme-name"><span>' + escapeHtml(t.name) + '</span><span>' + (t.id === cur ? '✓' : '') + '</span></div></button>';
  }).join('');
  el.querySelectorAll('.theme-opt').forEach(function (btn) {
    btn.addEventListener('click', function () {
      try { localStorage.setItem(THEME_KEY, btn.dataset.id); } catch (e) { /* ไม่เป็นไร */ }
      applyTheme(btn.dataset.id);
      renderCurrentTab();
    });
  });
}

// ----- เรียงลำดับหมวดหมู่ -----
// ขยับในหน้าต่างได้หลายครั้ง แล้วกด "บันทึกลำดับ" ทีเดียว → ส่งขึ้นชีตเป็นคำสั่งเดียว

var reorderEdit = { type: 'expense', list: [] };

function openReorderModal(type) {
  reorderEdit.type = type;
  reorderEdit.list = (state.categories[type] || []).slice();
  $('reorderModalTitle').textContent = 'เรียงลำดับหมวด' + (type === 'income' ? 'รายรับ' : 'รายจ่าย');
  renderReorderList();
  openModal('reorderModal');
}

function renderReorderList() {
  var list = reorderEdit.list;
  var el = $('reorderList');
  el.innerHTML = list.map(function (c, i) {
    return '<div class="reorder-row">' +
      '<span class="reorder-num">' + (i + 1) + '</span>' +
      '<span class="cat-icon">' + iconHtml(c.icon || categoryIcon(reorderEdit.type, '')) + '</span>' +
      '<span class="reorder-name">' + escapeHtml(c.name) + '</span>' +
      '<button class="order-btn big" data-i="' + i + '" data-d="-1"' + (i === 0 ? ' disabled' : '') + ' aria-label="เลื่อนขึ้น">▲</button>' +
      '<button class="order-btn big" data-i="' + i + '" data-d="1"' + (i === list.length - 1 ? ' disabled' : '') + ' aria-label="เลื่อนลง">▼</button>' +
      '</div>';
  }).join('');
  el.querySelectorAll('.order-btn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var i = Number(btn.dataset.i), j = i + Number(btn.dataset.d);
      if (j < 0 || j >= list.length) return;
      var tmp = list[i]; list[i] = list[j]; list[j] = tmp;
      renderReorderList();
    });
  });
}

function saveReorder() {
  var type = reorderEdit.type;
  var names = reorderEdit.list.map(function (c) { return c.name; });
  var before = (state.categories[type] || []).map(function (c) { return c.name; });
  if (names.join('\u0000') === before.join('\u0000')) { closeModal('reorderModal'); return; }

  performWrite('reorderCategories', [type, names], function () {
    state.categories[type] = reorderEdit.list.slice();
  }, 'เรียงลำดับหมวดหมู่').then(function () {
    closeModal('reorderModal');
    showToast('บันทึกลำดับแล้ว');
  });
}

// ----- หน้าต่างเพิ่ม/แก้ไขหมวดหมู่ -----

var categoryEdit = { type: 'expense', original: null, icon: '' };

function openCategoryModal(type, cat) {
  categoryEdit.type = type;
  categoryEdit.original = cat ? cat.name : null;
  categoryEdit.icon = (cat && cat.icon) || (type === 'income' ? '💵' : '🧾');

  var label = type === 'income' ? 'รายรับ' : 'รายจ่าย';
  $('categoryModalTitle').textContent = cat ? 'แก้ไขหมวด' + label : 'เพิ่มหมวด' + label;
  $('categoryNameInput').value = cat ? cat.name : '';
  $('deleteCategoryBtn').hidden = !cat;
  $('categoryRenameNote').hidden = true;
  renderIconPicker();
  openModal('categoryModal');
}

function renderIconPicker() {
  $('categoryIconPreview').innerHTML = iconHtml(categoryEdit.icon);
  renderIconChooser($('iconPicker'), ICON_LIBRARY, categoryEdit.icon, function (ic) {
    categoryEdit.icon = ic;
    $('categoryIconPreview').innerHTML = iconHtml(ic);
    var input = $('iconPicker').querySelector('.icon-emoji-input');
    if (!isImgIcon(ic) && input && input.value) showToast('เลือกไอคอน ' + ic + ' แล้ว');
  });
}

/** เปลี่ยนชื่อหมวดในข้อมูลที่เก็บในเครื่อง (ให้ตรงกับที่เซิร์ฟเวอร์ทำกับรายการเก่าทุกเดือน) */
function renameCategoryLocal(type, oldName, newName) {
  Object.keys(state.months).forEach(function (k) {
    (state.months[k].days || []).forEach(function (d) {
      (d.items || []).forEach(function (it) {
        if (it.type === type && it.category === oldName) it.category = newName;
      });
    });
  });
}

function saveCategory() {
  var type = categoryEdit.type;
  var name = $('categoryNameInput').value.trim();
  var icon = categoryEdit.icon;
  var old = categoryEdit.original;
  if (!name) { showToast('กรุณาใส่ชื่อหมวดหมู่'); return; }

  var list = state.categories[type] || (state.categories[type] = []);
  var clash = list.some(function (c) { return c.name === name && c.name !== old; });
  if (clash) { showToast('มีหมวดหมู่ชื่อนี้อยู่แล้ว'); return; }

  if (!old) {
    performWrite('addCategory', [type, name, icon], function () {
      list.push({ name: name, icon: icon });
    }, 'เพิ่มหมวดหมู่ ' + name).then(function () {
      closeModal('categoryModal');
      showToast('เพิ่มหมวดหมู่แล้ว');
    });
    return;
  }

  performWrite('updateCategory', [type, old, name, icon], function () {
    list.forEach(function (c) { if (c.name === old) { c.name = name; c.icon = icon; } });
    if (name !== old) renameCategoryLocal(type, old, name);
  }, 'แก้ไขหมวดหมู่ ' + old).then(function () {
    closeModal('categoryModal');
    showToast(name !== old ? 'แก้ไขแล้ว — เปลี่ยนชื่อในรายการเก่าให้ด้วย' : 'แก้ไขหมวดหมู่แล้ว');
  });
}

function deleteCategoryFromModal() {
  var type = categoryEdit.type, name = categoryEdit.original;
  if (!name) return;
  if (!confirm('ลบหมวดหมู่ "' + name + '" หรือไม่?\n(รายการเก่าที่เคยบันทึกไว้ยังอยู่ครบ)')) return;
  performWrite('deleteCategory', [type, name], function () {
    state.categories[type] = (state.categories[type] || []).filter(function (c) { return c.name !== name; });
  }, 'ลบหมวดหมู่ ' + name).then(function () {
    closeModal('categoryModal');
    showToast('ลบหมวดหมู่แล้ว');
  });
}

// ===================== ฟอร์มเพิ่มรายการ =====================

function populateCategorySelect() {
  var type = getCurrentTxType();
  var list = state.categories[type] || [];
  var sel = $('txCategory');
  if (!sel) return;
  sel.innerHTML = list.length
    ? list.map(function (c) {
        return '<option value="' + escapeHtml(c.name) + '">' +
          escapeHtml(iconText(c.icon)) + ' ' + escapeHtml(c.name) + '</option>';
      }).join('')
    : '<option value="">— เพิ่มหมวดหมู่ในแท็บเพิ่มเติมก่อน —</option>';
  sel.selectedIndex = 0;
}

function allAssetsFlat() {
  var out = [];
  (state.assetsOverview.groups || []).forEach(function (g) {
    (g.assets || []).forEach(function (a) { out.push(a); });
  });
  return out;
}

function populateAccountSelect() {
  var assets = allAssetsFlat();
  var html = assets.length
    ? assets.map(function (a) {
        return '<option value="' + escapeHtml(a.name) + '">' +
          escapeHtml(iconText(assetIcon(a)) + ' ' + a.name + '  ·  ' + formatBaht(a.balance)) + '</option>';
      }).join('')
    : '<option value="">— เพิ่มสินทรัพย์ในแท็บสินทรัพย์ก่อน —</option>';
  ['txAccount', 'txToAccount'].forEach(function (id) {
    var sel = $(id);
    if (!sel) return;
    sel.innerHTML = html;
    sel.selectedIndex = 0;
  });
  // ปลายทางเริ่มต้นไม่ให้ซ้ำกับต้นทาง
  if (assets.length > 1 && $('txToAccount')) $('txToAccount').selectedIndex = 1;
}

function getCurrentTxType() {
  var active = document.querySelector('#txTypeSegment .seg-btn.active');
  return active ? active.dataset.type : 'expense';
}

/** เปิด/ปิดหน้าต่างแบบเลื่อนขึ้นจากด้านล่าง (ปิด = เลื่อนลงก่อนแล้วค่อยหาย) */
function openModal(id) {
  var el = $(id);
  clearTimeout(el._closeTimer);
  // (v44) เริ่มจากสถานะ "ซ่อน" จริง ๆ แล้วค่อยเผยออกมา — เดิม iPhone วาดหน้าต่างเต็มจอแวบหนึ่งก่อนเริ่มเลื่อน
  var fresh = !el.classList.contains('open');
  if (fresh) el.classList.add('pre');
  el.classList.remove('closing');
  el.classList.add('open');
  if (fresh) { void el.offsetHeight; el.classList.remove('pre'); }
}
function closeModal(id) {
  var el = $(id);
  if (!el.classList.contains('open')) return;
  // ปิดคีย์บอร์ดที่ค้างอยู่ แล้วดึงหน้ากลับที่เดิม (กันตำแหน่งแตะเพี้ยนหลังปิดหน้าบันทึก)
  var act = document.activeElement;
  if (act && el.contains(act) && act.blur) act.blur();
  setTimeout(settleViewport, 60);
  el.classList.add('closing');
  clearTimeout(el._closeTimer);
  el._closeTimer = setTimeout(function () { el.classList.remove('open', 'closing'); }, 150);
  if (id === 'txModal') hideCalc();
}

// ===================== เครื่องคิดเลขในช่องจำนวนเงิน =====================

var CALC_OPS = '+−×÷';

/** คำนวณนิพจน์ เช่น "120+35×2" → 190 (คูณ/หารก่อน บวก/ลบทีหลัง) คืน NaN ถ้าไม่ถูกต้อง */
function calcEval(str) {
  str = String(str || '').replace(/,/g, '').replace(/\s/g, '').replace(/\*/g, '×').replace(/\//g, '÷').replace(/-/g, '−');
  if (!str) return NaN;
  if (CALC_OPS.indexOf(str.slice(-1)) >= 0) str = str.slice(0, -1);   // ลงท้ายด้วยเครื่องหมาย → ตัดทิ้ง
  var nums = [], ops = [], cur = '';
  for (var i = 0; i < str.length; i++) {
    var c = str[i];
    if (CALC_OPS.indexOf(c) >= 0) {
      if (cur === '') return NaN;
      nums.push(parseFloat(cur)); ops.push(c); cur = '';
    } else if (/[0-9.]/.test(c)) cur += c;
    else return NaN;
  }
  if (cur === '' || cur === '.') return NaN;
  nums.push(parseFloat(cur));
  if (nums.some(isNaN)) return NaN;
  // คูณ/หารก่อน
  var n2 = [nums[0]], o2 = [];
  for (var j = 0; j < ops.length; j++) {
    if (ops[j] === '×') n2[n2.length - 1] *= nums[j + 1];
    else if (ops[j] === '÷') { if (nums[j + 1] === 0) return NaN; n2[n2.length - 1] /= nums[j + 1]; }
    else { o2.push(ops[j]); n2.push(nums[j + 1]); }
  }
  var r = n2[0];
  for (var k = 0; k < o2.length; k++) r = (o2[k] === '+') ? r + n2[k + 1] : r - n2[k + 1];
  return Math.round(r * 100) / 100;
}

function calcPress(key) {
  var input = $('txAmount');
  var v = input.value;
  var last = v.slice(-1);
  var curNum = v.split(/[+−×÷]/).pop();
  if (/^[0-9]$/.test(key)) {
    if (/\.\d\d$/.test(curNum)) return;              // ทศนิยมได้แค่ 2 ตำแหน่ง
    if (curNum === '0') v = v.slice(0, -1);              // ไม่ให้มี 0 นำหน้า เช่น 05
    v += key;
  } else if (key === '.') {
    if (curNum.indexOf('.') >= 0) return;
    v += (curNum === '' ? '0.' : '.');
  } else if (CALC_OPS.indexOf(key) >= 0) {
    if (!v) return;
    v = (CALC_OPS.indexOf(last) >= 0 || last === '.') ? v.slice(0, -1) + key : v + key;
  } else if (key === '⌫') {
    v = v.slice(0, -1);
  } else if (key === 'C') {
    v = '';
  } else if (key === '=' || key === 'ok') {
    var r = calcEval(v);
    if (isFinite(r)) v = String(r);
    if (key === 'ok') { input.value = v; updateCalcPreview(); hideCalc(); return; }
  }
  input.value = v;
  updateCalcPreview();
}

function updateCalcPreview() {
  var v = $('txAmount').value;
  var hasOp = /[+−×÷]/.test(v.slice(0, -1)) || (/[+−×÷]/.test(v) && !/[+−×÷]$/.test(v));
  var r = calcEval(v);
  $('calcPreview').textContent = (hasOp && isFinite(r)) ? '= ' + formatBaht(r) : '';
}

// แผงเครื่องคิดเลขแสดงตลอดในหน้าบันทึกแบบเต็มจอ (เหมือนแอปบันทึกเงินทั่วไป)
function showCalc() { /* แสดงอยู่แล้ว */ }
function hideCalc() { /* ไม่ซ่อน */ }

// ===================== หน้าบันทึก: ไทล์หมวดหมู่ + ชิปบัญชี + หน้าต่างเลือกบัญชี =====================

function assetByName(name) {
  var f = findAssetLocal(name);
  return f ? f.asset : null;
}

function acctHtml(name, small) {
  var a = assetByName(name);
  if (!name) return '<span class="acct-name">เลือกบัญชี</span>';
  return '<span class="acct-icon">' + iconHtml(a ? assetIcon(a) : '💰') + '</span>' +
    '<span class="acct-text"><span class="acct-name">' + escapeHtml(name) + '</span>' +
    (a ? '<span class="acct-bal">' + escapeHtml(formatBaht(a.balance)) + '</span>' : '') + '</span>';
}

function renderTxCatGrid() {
  var sel = $('txCategory'), grid = $('txCatGrid');
  if (!sel || !grid) return;
  var type = getCurrentTxType();
  grid.innerHTML = [].map.call(sel.options, function (o) {
    if (!o.value) return '<div class="tx-cat-empty">' + escapeHtml(o.textContent) + '</div>';
    return '<button type="button" class="tx-cat' + (o.value === sel.value ? ' selected' : '') + '" data-v="' + escapeHtml(o.value) + '">' +
      '<span class="cat-icon">' + iconHtml(categoryIcon(type, o.value)) + '</span>' +
      '<span class="cat-name">' + escapeHtml(o.value) + '</span></button>';
  }).join('');
  grid.querySelectorAll('.tx-cat').forEach(function (b) {
    b.addEventListener('click', function () {
      sel.value = b.dataset.v;
      renderTxCatGrid();
      setPadCollapsed(false);   // เลือกหมวดแล้ว ขั้นต่อไปคือใส่จำนวนเงิน
    });
  });
}

/** ย่อ/ขยายแป้นตัวเลข — ย่อแล้วจะเห็นหมวด/บัญชีด้านบนได้เต็ม ๆ */
function setPadCollapsed(on) {
  var p = $('txPanel');
  if (!p) return;
  p.classList.toggle('pad-collapsed', !!on);
  $('padToggleText').textContent = on ? 'แสดงแป้นตัวเลข' : 'ซ่อนแป้นตัวเลข';
}

function renderTxAccounts() {
  if (!$('txAccountBtn')) return;
  var from = $('txAccount').value, to = $('txToAccount').value;
  $('txAccountBtn').innerHTML = acctHtml(from);
  $('fromAcctCard').innerHTML = '<span class="acct-cap">จากบัญชี</span>' + acctHtml(from);
  $('toAcctCard').innerHTML = '<span class="acct-cap">ไปบัญชี</span>' + acctHtml(to);
}

function renderTxPickers() { renderTxCatGrid(); renderTxAccounts(); }

var acctPickTarget = 'txAccount';
function openAccountPicker(selectId) {
  acctPickTarget = selectId;
  var cur = $(selectId).value;
  var type = getCurrentTxType();
  $('accountPickerTitle').textContent = selectId === 'txToAccount' ? 'โอนไปบัญชี' : (type === 'transfer' ? 'โอนจากบัญชี' : 'เลือกบัญชี');
  var html = '';
  (state.assetsOverview.groups || []).forEach(function (g) {
    if (!(g.assets || []).length) return;
    html += '<div class="acct-group">' + escapeHtml(g.name) + '</div>';
    g.assets.forEach(function (a) {
      html += '<button type="button" class="acct-row' + (a.name === cur ? ' selected' : '') + '" data-v="' + escapeHtml(a.name) + '">' +
        '<span class="acct-icon">' + iconHtml(assetIcon(a)) + '</span><span class="acct-name">' + escapeHtml(a.name) + '</span>' +
        '<span class="acct-bal">' + escapeHtml(formatBaht(a.balance)) + '</span><span class="acct-check">' + (a.name === cur ? '✓' : '') + '</span></button>';
    });
  });
  $('accountPickerList').innerHTML = html || '<div class="empty-state">ยังไม่มีสินทรัพย์ เพิ่มได้ที่แท็บสินทรัพย์</div>';
  $('accountPickerList').querySelectorAll('.acct-row').forEach(function (b) {
    b.addEventListener('click', function () {
      var sel = $(acctPickTarget);
      selectIfExists(sel, b.dataset.v);
      renderTxAccounts();
      closeModal('accountPickerModal');
    });
  });
  openModal('accountPickerModal');
}

// ===================== จำบัญชีที่ใช้ล่าสุด (เฉพาะเครื่องนี้) =====================

var LAST_TX_KEY = 'moo-mee-tang-last-tx';
function loadLastTx() { try { return JSON.parse(localStorage.getItem(LAST_TX_KEY)) || {}; } catch (e) { return {}; } }
function saveLastTx(tx) {
  var last = loadLastTx();
  if (tx.type === 'transfer') { last.transferFrom = tx.account; last.transferTo = tx.toAccount; }
  else last.account = tx.account;
  try { localStorage.setItem(LAST_TX_KEY, JSON.stringify(last)); } catch (e) { /* ไม่เป็นไร */ }
}
/** เลือกบัญชีที่จำไว้ (ถ้ายังมีอยู่) */
function selectIfExists(sel, value) {
  if (!value) return;
  if ([].some.call(sel.options, function (o) { return o.value === value; })) sel.value = value;
}
function applyLastAccounts(type) {
  var last = loadLastTx();
  var preset = txPresetAccount;
  if (type === 'transfer') {
    selectIfExists($('txAccount'), preset || last.transferFrom || last.account);
    if (!preset || last.transferTo !== preset) selectIfExists($('txToAccount'), last.transferTo);
  } else {
    selectIfExists($('txAccount'), preset || last.account);
  }
}

var txSaving = false;       // กำลังบันทึกอยู่ (กันกดซ้ำ)
var txPresetAccount = null; // บัญชีที่ตั้งไว้ให้ตอนเปิดฟอร์มจากหน้าประวัติสินทรัพย์
var txEdit = null;   // null = เพิ่มรายการใหม่, ไม่ใช่ null = กำลังแก้ไขรายการเดิม

/** สลับรายจ่าย/รายรับ: เปลี่ยนสีฟอร์ม และรายการหมวดหมู่ให้ตรงประเภท */
function setTxType(type) {
  document.querySelectorAll('#txTypeSegment .seg-btn').forEach(function (b) {
    b.classList.toggle('active', b.dataset.type === type);
  });
  var modal = $('txModal');
  modal.classList.toggle('type-expense', type === 'expense');
  modal.classList.toggle('type-income', type === 'income');
  modal.classList.toggle('type-transfer', type === 'transfer');
  var isTransfer = type === 'transfer';
  $('txCategoryRow').hidden = isTransfer;
  $('txToAccountRow').hidden = !isTransfer;
  $('txAccountLabel').textContent = isTransfer ? 'จากบัญชี' : 'บัญชี/สินทรัพย์';
  if (!isTransfer) populateCategorySelect();
  renderTxPickers();
}

function selectOrAdd(sel, value, label) {
  if (!value) return;
  var exists = [].some.call(sel.options, function (o) { return o.value === value; });
  if (!exists) {
    var o = document.createElement('option');
    o.value = value; o.textContent = label || value;
    sel.appendChild(o);
  }
  sel.value = value;
}

/** edit = { item, dateStr } เพื่อแก้ไขรายการเดิม หรือไม่ส่งอะไรมาเพื่อเพิ่มรายการใหม่ */
function openTxModal(edit, opts) {
  opts = opts || {};
  // เปิดจากหน้าประวัติของสินทรัพย์ = ตั้งบัญชีเป็นสินทรัพย์นั้นให้เลย
  txPresetAccount = opts.account || null;
  var ey = (edit && edit.year != null) ? edit.year : state.year;
  var em = (edit && edit.monthIndex != null) ? edit.monthIndex : state.monthIndex;
  txEdit = (edit && edit.item) ? {
    item: edit.item,
    dateStr: edit.dateStr,
    sheetName: (state.months[monthKey(ey, em)] || {}).sheetName,
    monthKey: monthKey(ey, em)
  } : null;

  $('receiptStatus').textContent = '';
  if (!opts.keepSlip) slipSession = null;
  clearSlipMarks();
  renderSlipBanner();
  $('txModalTitle').textContent = txEdit ? 'แก้ไขรายการ' : 'เพิ่มรายการ';
  $('saveTxBtn').textContent = 'บันทึก';
  $('deleteTxBtn').hidden = !txEdit;
  setPadCollapsed(false);
  state.txRepeat = 'once';
  setRepeatSeg('txRepeatSeg', 'once');
  $('txRepeatRow').hidden = !!txEdit;

  if (txEdit) {
    var it = txEdit.item;
    setTxType(it.type);
    populateAccountSelect();
    setTxDate(txEdit.dateStr);
    $('txAmount').value = it.amount;
    $('txNote').value = it.note || '';
    // หมวด/บัญชีที่ถูกลบไปแล้วก็ยังแสดงค่าเดิมให้ ไม่เปลี่ยนเองโดยไม่รู้ตัว
    if (it.type !== 'transfer') selectOrAdd($('txCategory'), it.category, iconText(categoryIcon(it.type, it.category)) + ' ' + it.category);
    selectOrAdd($('txAccount'), it.account);
    if (it.type === 'transfer') selectOrAdd($('txToAccount'), it.toAccount);
  } else {
    // กดดินสอ = เริ่มที่ "รายจ่าย" เสมอ แต่บัญชีจำจากครั้งล่าสุด
    var startType = opts.type || 'expense';
    setTxType(startType);
    populateAccountSelect();
    applyLastAccounts(startType);
    setTxDate(defaultNewTxDate());
    $('txAmount').value = '';
    $('txNote').value = '';
  }
  updateCalcPreview();
  $('txDatePicker').hidden = true;
  renderTxPickers();
  $('txMiddle').scrollTop = 0;
  openModal('txModal');
}

function saveTransaction() {
  var amount = calcEval($('txAmount').value);
  if (!isFinite(amount) || amount <= 0) { showToast('กรุณาระบุจำนวนเงิน'); showCalc(); return; }
  $('txAmount').value = String(amount);
  var type = getCurrentTxType();
  var category = type === 'transfer' ? 'โอนเงิน' : $('txCategory').value;
  if (!category) { showToast('กรุณาเลือกหมวดหมู่'); return; }

  var tx = {
    dateStr: $('txDate').value || todayStr(),
    type: type,
    category: category,
    account: $('txAccount').value,
    amount: amount,
    note: $('txNote').value
  };
  if (type === 'transfer') {
    tx.toAccount = $('txToAccount').value;
    if (!tx.account || !tx.toAccount) { showToast('กรุณาเลือกบัญชีต้นทางและปลายทาง'); return; }
    if (tx.account === tx.toAccount) { showToast('บัญชีต้นทางและปลายทางต้องไม่ซ้ำกัน'); return; }
  }

  // กันกดบันทึกซ้ำ (แตะรัว ๆ ตอนเครื่องยังบันทึกไม่เสร็จ) จนได้รายการซ้ำหลายรอบ
  if (txSaving) return;
  txSaving = true;
  $('saveTxBtn').disabled = true;
  var release = function () { txSaving = false; $('saveTxBtn').disabled = false; };

  var saveFailed = function (err) { console.warn('save failed', err); showToast('⚠️ บันทึกลงเครื่องไม่สำเร็จ ลองใหม่อีกครั้ง'); };

  // เด้งไปเดือนของรายการที่เพิ่ง [บันทึก] เพื่อให้เห็นผลทันทีถ้าบันทึกย้อนเดือน
  var d = parseDateStr(tx.dateStr);

  if (txEdit) {
    var ed = txEdit;
    saveLastTx(tx);
    state.year = d.getFullYear();
    state.monthIndex = d.getMonth();
    txEdit = null;
    closeModal('txModal');
    performWrite('updateTransaction', [ed.sheetName, ed.item.rowIndex, expectedOf(ed.item, ed.dateStr), txForSheet(tx)], function () {
      deleteTransactionLocal(ed.monthKey, ed.item.rowIndex);
      addTransactionLocal(tx);
    }, 'แก้ไข ' + ed.item.category).then(function () {
      showToast(isOnline() ? 'แก้ไขรายการแล้ว' : 'แก้ไขในเครื่องแล้ว จะซิงก์ให้เมื่อมีเน็ต');
    }).catch(saveFailed).then(release, release);
    return;
  }

  var rep = state.txRepeat || 'once';
  var isFuture = tx.dateStr > todayStr();
  if (rep !== 'once' || isFuture) {
    saveLastTx(tx);
    var sched = {
      id: 's-' + newUid(), type: tx.type, account: tx.account, toAccount: tx.toAccount || '',
      category: tx.category, amount: tx.amount, note: tx.note || '', repeat: rep, active: true,
      anchorDay: d.getDate(),
      nextDate: isFuture ? tx.dateStr : scheduleNextAfter(tx.dateStr, rep, d.getDate())
    };
    var label = (tx.type === 'transfer' ? 'โอน ' + tx.account + ' → ' + tx.toAccount : tx.category);
    var p = performWrite('addScheduled', [sched], function () { applyScheduledLocal('addScheduled', [sched]); }, 'ตั้งล่วงหน้า ' + label);
    if (!isFuture) {
      // วันแรกเป็นวันนี้/ย้อนหลัง → บันทึกรอบแรกเลย แล้วรอบถัดไปค่อยอัตโนมัติ
      state.year = d.getFullYear(); state.monthIndex = d.getMonth();
      p = p.then(function () {
        return performWrite('addTransaction', [txForSheet(tx)], function () { addTransactionLocal(tx); }, 'บันทึก ' + label);
      });
    }
    p.then(function () {
      closeModal('txModal');
      showToast(isFuture
        ? '⏰ ตั้งไว้แล้ว จะบันทึกให้วันที่ ' + thaiDateLabel(sched.nextDate)
        : '🔁 บันทึกแล้ว รอบถัดไป ' + thaiDateLabel(sched.nextDate));
    }).then(release, release);
    return;
  }

  state.year = d.getFullYear();
  state.monthIndex = d.getMonth();
  saveLastTx(tx);
  if (homeView() === 'calendar') state.selectedDay = tx.dateStr;
  dayOpen[tx.dateStr] = true;   // บันทึกลงวันไหน กางวันนั้นให้เห็นรายการ

  closeModal('txModal');   // (v44) ปิดเลย ส่วนการบันทึกทำต่อเบื้องหลัง
  performWrite('addTransaction', [txForSheet(tx)], function () { addTransactionLocal(tx); },
    tx.type === 'transfer' ? 'โอน ' + tx.account + ' → ' + tx.toAccount : 'บันทึก ' + tx.category
  ).then(function () {
    var what = tx.type === 'transfer' ? 'โอนเงินแล้ว' : 'บันทึกรายการแล้ว';
    showToast(isOnline() ? what : 'บันทึกลงเครื่องแล้ว จะซิงก์ให้เมื่อมีเน็ต');
    if (slipSession) afterSlipSaved(tx);
  }).catch(saveFailed).then(release, release);
}

// ===================== อ่านสลิป / ใบเสร็จ ด้วย Gemini =====================
// รูปถูกย่อในเครื่องก่อนส่ง → Apps Script → Gemini อ่าน → กรอกฟอร์มให้ ผู้ใช้ตรวจแล้วกดบันทึกเอง
// ระบบจำว่า ร้าน/ผู้รับ ไหนใช้บัญชี/หมวดอะไร (ชีต "กฎอ่านสลิป") ครั้งต่อไปกรอกแม่นขึ้น
var slipSession = null;   // { items:[{file,url,status,data,saved}], idx }

function fileToJpegBase64(file, maxSide) {
  return new Promise(function (resolve, reject) {
    var url = URL.createObjectURL(file);
    var img = new Image();
    img.onload = function () {
      var w = img.naturalWidth, h = img.naturalHeight;
      var sc = Math.min(1, maxSide / Math.max(w, h));
      var c = document.createElement('canvas');
      c.width = Math.round(w * sc); c.height = Math.round(h * sc);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      resolve({ b64: c.toDataURL('image/jpeg', 0.85).split(',')[1], url: url });
    };
    img.onerror = function () { reject(new Error('เปิดรูปไม่ได้')); };
    img.src = url;
  });
}

function openSlipSheet() {
  if (txEdit) { showToast('อ่านสลิปใช้ได้ตอนเพิ่มรายการใหม่'); return; }
  // ใช้ Gemini แบบฟรี (ไม่ผูกบัตร) → แจ้งเรื่องความเป็นส่วนตัวครั้งแรกครั้งเดียว
  if (!lsGet('mmt-slip-consent')) {
    var ok = confirm('หมูจะส่งรูปสลิปไปให้ Gemini (แบบฟรี) อ่าน\n\n' +
      '• Google อาจนำรูปไปใช้ปรับปรุงโมเดล และอาจมีคนตรวจดู (ไม่ผูกกับบัญชีของเรา)\n' +
      '• สลิปมีชื่อและเลขบัญชีบางส่วน\n' +
      '• แอปไม่เก็บรูปไว้ที่ไหน เก็บแค่ยอด/วันที่/ร้านที่กรอกลงชีต\n\nตกลงใช้งานไหม?');
    if (!ok) return;
    lsSet('mmt-slip-consent', '1');
  }
  openModal('slipSheet');
}

function handleSlipFiles(fileList) {
  var files = [].slice.call(fileList || []).filter(function (f) { return /^image\//.test(f.type) || /\.(heic|jpe?g|png)$/i.test(f.name); });
  if (!files.length) return;
  if (!isOnline()) { showToast('อ่านสลิปต้องใช้เน็ต — ตอนนี้ออฟไลน์ กรอกเองได้เลย'); return; }
  if (files.length > 20) { files = files.slice(0, 20); showToast('อ่านได้ครั้งละ 20 รูป'); }
  slipSession = { idx: 0, items: files.map(function (f) { return { file: f, status: 'reading', data: null, url: '' }; }) };
  var cats = state.categories || {};
  var hints = { categories: {
    expense: (cats.expense || []).map(function (c) { return c.name; }),
    income: (cats.income || []).map(function (c) { return c.name; })
  } };
  var session = slipSession;
  // อ่านพร้อมกันทีละ 3 รูป
  var queue = session.items.slice(), running = 0;
  function pump() {
    while (running < 3 && queue.length) {
      (function (item) {
        running++;
        fileToJpegBase64(item.file, 1400).then(function (r) {
          item.url = r.url;
          if (session === slipSession) renderSlipBanner();
          return apiPost({ action: 'readSlip', args: [r.b64, 'image/jpeg', hints] });
        }).then(function (res) {
          item.status = (res && res.success && res.slip && res.slip.isSlip !== false) ? 'done' : 'error';
          item.data = res && res.slip;
          item.error = res && !res.success ? (res.message || 'อ่านไม่สำเร็จ') : (res && res.slip && res.slip.isSlip === false ? 'รูปนี้ไม่เหมือนสลิป/ใบเสร็จ' : '');
        }).catch(function (err) {
          item.status = 'error'; item.error = err.message || String(err);
        }).then(function () {
          running--;
          if (session === slipSession && session.items[session.idx] === item) applySlipToForm(item);
          else if (session === slipSession) renderSlipBanner();
          pump();
        });
      })(queue.shift());
    }
  }
  pump();
  showSlipItem(0);
}

function showSlipItem(i) {
  var s = slipSession;
  if (!s) return;
  s.idx = i;
  openTxModal(null, { keepSlip: true });
  var item = s.items[i];
  if (item.status !== 'reading') applySlipToForm(item);
  else renderSlipBanner();
}

function slipRemaining() {
  if (!slipSession) return 0;
  return slipSession.items.filter(function (it) { return !it.saved && !it.skipped; }).length;
}

function nextSlipIndex() {
  var s = slipSession;
  for (var j = 1; j <= s.items.length; j++) {
    var k = (s.idx + j) % s.items.length;
    if (!s.items[k].saved && !s.items[k].skipped) return k;
  }
  return -1;
}

function renderSlipBanner() {
  var b = $('slipBanner');
  var s = slipSession;
  if (!s) { b.hidden = true; return; }
  var item = s.items[s.idx];
  b.hidden = false;
  b.className = 'slip-banner ' + item.status;
  $('slipThumb').src = item.url || '';
  $('slipThumb').style.visibility = item.url ? 'visible' : 'hidden';
  var n = s.items.length;
  var head = n > 1 ? 'สลิป ' + (s.idx + 1) + ' จาก ' + n + ' · ' : '';
  if (item.status === 'reading') {
    $('slipTitle').textContent = head + '🐷 กำลังอ่านสลิป...';
    $('slipSub').textContent = 'ระหว่างนี้เลือกหมวด / พิมพ์หมายเหตุไปก่อนได้';
    $('slipPig').src = 'img/pig-think.png';
  } else if (item.status === 'error') {
    $('slipTitle').textContent = head + '😅 อ่านสลิปนี้ไม่ได้';
    $('slipSub').textContent = (item.error || '') + ' — กรอกเองได้เลย';
    $('slipPig').src = 'img/pig-sit.png';
  } else {
    $('slipTitle').textContent = head + '✅ อ่านสลิปแล้ว';
    $('slipSub').textContent = item.needAccount ? 'เลือกบัญชี/กระเป๋าที่จ่ายด้วย แล้วกดบันทึก' : 'ตรวจช่องที่มี ✨ แล้วกดบันทึก — แก้ได้ทุกช่อง';
    $('slipPig').src = 'img/pig-cheer.png';
  }
  $('slipBar').hidden = item.status !== 'reading';
  $('slipSkipBtn').hidden = n < 2;
}

// ---------- จับคู่กับบัญชี / หมวด ----------
function slipNorm(t) {
  return String(t || '').toLowerCase()
    .replace(/payment\s*to|บริษัท|จำกัด|\(มหาชน\)|มหาชน|นางสาว|นาย|นาง|ร้าน|co\.?,?\s*ltd\.?|public company limited/g, '')
    .replace(/[\s\.\,\-\(\)\/_:'"]+/g, '').slice(0, 30);
}
function slipRule(kind, key) {
  if (!key) return null;
  var list = state.slipRules || [];
  for (var i = 0; i < list.length; i++) if (list[i].kind === kind && list[i].key === key) return list[i];
  return null;
}
function assetExists(name) { return !!name && allAssetsFlat().some(function (a) { return a.name === name; }); }
function categoryExists(type, name) {
  return !!name && ((state.categories || {})[type] || []).some(function (c) { return c.name === name; });
}
/** หมายเหตุในสลิปตรงกับชื่อสินทรัพย์ไหม เช่น "โปะบ้าน" → "เงินโปะบ้าน", "ข้าว" → "เงินซื้อข้าว" */
function assetFromMemo(memo) {
  var m = slipNorm(memo).replace(/^เงิน/, '');
  if (m.length < 2) return '';
  var hit = '';
  allAssetsFlat().forEach(function (a) {
    var n = slipNorm(a.name).replace(/^เงิน(ซื้อ)?/, '');
    if (!hit && n.length >= 2 && (m === n || m.indexOf(n) >= 0 || n.indexOf(m) >= 0)) hit = a.name;
  });
  return hit;
}

function suggestFromSlip(sl) {
  var out = { filled: {} };
  var payeeKey = slipNorm(sl.merchant || sl.toName);
  var pr = slipRule('payee', payeeKey);
  var fromR = slipRule('acct', sl.fromAccountLast4);
  var toR = slipRule('acct', sl.toAccountLast4);
  var multiFrom = fromR && fromR.account === '*';

  // ประเภท
  var type = (pr && pr.type) || '';
  if (!type && toR && toR.account && toR.account !== '*') type = 'transfer';
  if (!type) type = ['expense', 'income', 'transfer'].indexOf(sl.suggestedType) >= 0 ? sl.suggestedType : 'expense';
  out.type = type;

  // บัญชีที่จ่าย
  var acc = '';
  var memoAcc = assetFromMemo(sl.memo);
  if (memoAcc && (multiFrom || !fromR)) acc = memoAcc;
  if (!acc && pr && assetExists(pr.account)) acc = pr.account;
  if (!acc && fromR && !multiFrom && assetExists(fromR.account)) acc = fromR.account;
  var cat = '';
  if (type !== 'transfer') {
    cat = (pr && categoryExists(type, pr.category)) ? pr.category : (categoryExists(type, sl.suggestedCategory) ? sl.suggestedCategory : '');
  }
  if (!acc && multiFrom && cat) {
    var cr = slipRule('cat', sl.fromAccountLast4 + '|' + cat);
    if (cr && assetExists(cr.account)) acc = cr.account;
  }
  out.account = acc;
  out.needAccount = !acc;
  out.category = cat;

  // ปลายทาง (โอน)
  if (type === 'transfer') {
    var to = '';
    if (pr && assetExists(pr.toAccount)) to = pr.toAccount;
    if (!to && toR && toR.account !== '*' && assetExists(toR.account)) to = toR.account;
    out.toAccount = to;
  }
  out.amount = sl.amount > 0 ? sl.amount : null;
  out.date = sl.date && sl.date <= todayStr() ? sl.date : '';
  var who = sl.merchant || sl.toName || '';
  out.note = [sl.memo, who && who !== sl.memo ? who : ''].filter(Boolean).join(' · ');
  return out;
}

function markFromSlip(el, on) { if (el) el.classList.toggle('from-slip', !!on); }

function applySlipToForm(item) {
  renderSlipBanner();
  if (item.status !== 'done' || !item.data) return;
  var sug = suggestFromSlip(item.data);
  item.needAccount = sug.needAccount;
  item.suggest = sug;
  setTxType(sug.type);
  populateAccountSelect();
  if (sug.account) selectIfExists($('txAccount'), sug.account);
  if (sug.type === 'transfer' && sug.toAccount) selectIfExists($('txToAccount'), sug.toAccount);
  if (sug.category) selectIfExists($('txCategory'), sug.category);
  if (sug.amount) $('txAmount').value = String(sug.amount);
  if (sug.note) $('txNote').value = sug.note;
  if (sug.date) setTxDate(sug.date);
  updateCalcPreview();
  renderTxPickers();
  markFromSlip(document.querySelector('#txPanel .amount-box'), !!sug.amount);
  markFromSlip(document.querySelector('#txPanel .note-box'), !!sug.note);
  markFromSlip($('txDateBtn'), !!sug.date);
  markFromSlip($('txAccountBtn'), !!sug.account);
  markFromSlip($('fromAcctCard'), !!sug.account);
  markFromSlip($('toAcctCard'), !!sug.toAccount);
  $('txAccountBtn').classList.toggle('need-pick', !!sug.needAccount);
  $('fromAcctCard').classList.toggle('need-pick', !!sug.needAccount);
  var selTile = document.querySelector('#txCatGrid .tx-cat.active, #txCatGrid .tx-cat.selected');
  if (selTile && sug.category) selTile.classList.add('from-slip');
  renderSlipBanner();
}

function clearSlipMarks() {
  document.querySelectorAll('#txModal .from-slip, #txModal .need-pick').forEach(function (el) {
    el.classList.remove('from-slip'); el.classList.remove('need-pick');
  });
}

/** หลังกดบันทึกรายการจากสลิป: จำกฎ แล้วไปสลิปถัดไป */
function afterSlipSaved(tx) {
  var s = slipSession;
  if (!s) return;
  var item = s.items[s.idx];
  item.saved = true;
  if (item.data) learnFromSlip(item.data, tx);
  var next = nextSlipIndex();
  if (next >= 0) {
    setTimeout(function () { if (slipSession === s) showSlipItem(next); }, 350);
  } else {
    if (s.items.length > 1) setTimeout(function () { showToast('🐷 บันทึกครบทุกสลิปแล้ว'); }, 600);
    slipSession = null;
  }
}

function learnFromSlip(sl, tx) {
  var rules = [];
  var payeeKey = slipNorm(sl.merchant || sl.toName);
  if (payeeKey) rules.push({ kind: 'payee', key: payeeKey, type: tx.type, account: tx.account,
    toAccount: tx.toAccount || '', category: tx.type === 'transfer' ? '' : tx.category });
  var acctRule = function (last4, account) {
    if (!last4 || !account) return;
    var cur = slipRule('acct', last4);
    var val = (cur && cur.account && cur.account !== account) ? '*' : account;   // เคยใช้หลายบัญชี = บัญชีนี้มีหลายกระเป๋า
    if (!cur || cur.account !== val) rules.push({ kind: 'acct', key: last4, account: val });
    if (val === '*' && tx.type !== 'transfer' && tx.category) {
      rules.push({ kind: 'cat', key: last4 + '|' + tx.category, account: account });
    }
  };
  acctRule(sl.fromAccountLast4, tx.account);
  // เลขปลายทางของ "จ่ายบิล" มักเป็นเลขอ้างอิงที่เปลี่ยนทุกครั้ง — จำเฉพาะโอน/เติมเงินเข้าบัญชีตัวเอง
  if (tx.type === 'transfer' && (sl.docType === 'transfer' || sl.docType === 'topup')) acctRule(sl.toAccountLast4, tx.toAccount);
  if (!rules.length) return;
  performWrite('learnSlipRules', [rules], function () { applySlipRulesLocal(rules); }, 'จำกฎอ่านสลิป');
}

function applySlipRulesLocal(rules) {
  var list = state.slipRules = state.slipRules || [];
  rules.forEach(function (r) {
    var cur = null;
    for (var i = 0; i < list.length; i++) if (list[i].kind === r.kind && list[i].key === r.key) cur = list[i];
    if (cur) Object.assign(cur, r); else list.push(Object.assign({ count: 1 }, r));
  });
}

// ===================== สินทรัพย์และกลุ่ม =====================

function populateGroupSelects(selectedGroup) {
  var groups = state.assetsOverview.groups || [];
  var opts = groups.map(function (g) {
    return '<option value="' + escapeHtml(g.name) + '">' + escapeHtml(g.name) + '</option>';
  }).join('');

  var addSel = $('assetGroupSelect');
  if (addSel) {
    addSel.innerHTML = opts + '<option value="__new__">+ สร้างกลุ่มใหม่...</option>';
    addSel.selectedIndex = 0;
  }
  var moveSel = $('editAssetGroupSelect');
  if (moveSel) {
    moveSel.innerHTML = opts;
    if (selectedGroup) moveSel.value = selectedGroup;
  }
}

function saveAsset() {
  var name = $('assetName').value.trim();
  var groupSel = $('assetGroupSelect').value;
  var group = (groupSel === '__new__') ? $('assetNewGroupName').value.trim() : groupSel;
  var initial = parseFloat($('assetInitialBalance').value) || 0;

  if (!name) { showToast('กรุณาระบุชื่อสินทรัพย์'); return; }
  if (!group) { showToast('กรุณาระบุกลุ่ม'); return; }
  if (findAssetLocal(name)) { showToast('มีสินทรัพย์ชื่อนี้อยู่แล้ว'); return; }

  var icon = state.newAssetIcon || '';
  var args = icon ? [name, group, icon] : [name, group];
  performWrite('addAsset', args, function () {
    var g = findGroupLocal(group);
    if (!g) {
      g = { name: group, includeInTotal: true, subtotal: 0, assets: [] };
      state.assetsOverview.groups.push(g);
    }
    var maxOrder = (g.assets || []).reduce(function (m, a) { return Math.max(m, a.order || 0); }, 0);
    g.assets.push({ name: name, group: group, balance: 0, order: maxOrder + 1, icon: icon, include: null });
    recomputeAssetTotals();
  }, 'เพิ่มสินทรัพย์ ' + name)
    .then(function () {
      if (initial !== 0) {
        return performWrite('setAssetBalance', [name, initial], function () {
          var found = findAssetLocal(name);
          if (found) { found.asset.balance = initial; recomputeAssetTotals(); }
        }, 'ตั้งยอด ' + name);
      }
    })
    .then(function () {
      $('assetName').value = '';
      $('assetNewGroupName').value = '';
      $('assetInitialBalance').value = '';
      state.newAssetIcon = '';
      closeModal('assetModal');
      showToast('เพิ่มสินทรัพย์แล้ว');
    });
}

function openEditBalanceModal(asset, group) {
  state.editingAssetName = asset.name;
  $('editBalanceTitle').textContent = 'จัดการ: ' + asset.name;
  $('editBalanceValue').value = asset.balance;
  $('editAssetName').value = asset.name;
  $('assetRenameNote').hidden = true;
  $('editAssetIconBtn').innerHTML = iconHtml(assetIcon(asset));
  renderAssetIncludeControl();
  populateGroupSelects(group ? group.name : asset.group);
  openModal('editBalanceModal');
}

/** สวิตช์ "นับใน เงินที่ใช้ได้" ของสินทรัพย์ที่กำลังแก้ */
function renderAssetIncludeControl() {
  var found = findAssetLocal(state.editingAssetName);
  if (!found) return;
  var counted = assetCounted(found.asset, found.group);
  $('editAssetInclude').checked = counted;
  var followsGroup = !(found.asset.include === true || found.asset.include === false);
  $('editAssetIncludeHint').textContent = followsGroup
    ? 'ตอนนี้ทำตามกลุ่ม "' + found.group.name + '" (' + (found.group.includeInTotal ? 'นับ' : 'ไม่นับ') + ')'
    : 'เลือกแยกจากกลุ่ม "' + found.group.name + '" (กลุ่ม' + (found.group.includeInTotal ? 'นับ' : 'ไม่นับ') + ')';
}

function setAssetIncludeHandler(checked) {
  var name = state.editingAssetName;
  var found = findAssetLocal(name);
  if (!found) return;
  // ถ้าตรงกับค่าของกลุ่ม ให้กลับไป "ทำตามกลุ่ม" — สวิตช์กลุ่มจะยังคุมตัวนี้ได้ในภายหลัง
  var value = (checked === !!found.group.includeInTotal) ? null : checked;
  performWrite('setAssetIncludeInTotal', [name, value], function () {
    var f = findAssetLocal(name);
    if (f) { f.asset.include = value; recomputeAssetTotals(); }
  }, 'ตั้งค่านับยอด ' + name).then(function () {
    renderAssetIncludeControl();
    showToast(checked ? 'นับ ' + name + ' ในเงินที่ใช้ได้แล้ว' : 'ไม่นับ ' + name + ' ในเงินที่ใช้ได้แล้ว');
  });
}

// ----- ตัวเลือกไอคอน (หน้าต่างแยก ใช้กับสินทรัพย์) -----

var iconPickerCallback = null;

function openIconPicker(title, current, library, onPick) {
  $('iconPickerTitle').textContent = title;
  renderIconChooser($('iconPickerModalBody'), library, current, function (ic) {
    closeModal('iconPickerModal');
    onPick(ic);
  });
  openModal('iconPickerModal');
}

function changeAssetIcon() {
  var name = state.editingAssetName;
  var found = findAssetLocal(name);
  if (!found) return;
  openIconPicker('ไอคอนของ ' + name, assetIcon(found.asset), ASSET_ICON_LIBRARY, function (ic) {
    $('editAssetIconBtn').innerHTML = iconHtml(ic);
    performWrite('setAssetIcon', [name, ic], function () {
      var f = findAssetLocal(name);
      if (f) f.asset.icon = ic;
    }, 'เปลี่ยนไอคอน ' + name).then(function () { showToast('เปลี่ยนไอคอนแล้ว'); });
  });
}

function renameAssetLocal(oldName, newName) {
  if (state.historyAsset === oldName) state.historyAsset = newName;
  var found = findAssetLocal(oldName);
  if (found) found.asset.name = newName;
  Object.keys(state.months).forEach(function (k) {
    (state.months[k].days || []).forEach(function (d) {
      (d.items || []).forEach(function (it) {
        if (it.account === oldName) it.account = newName;
        if (it.toAccount === oldName) it.toAccount = newName;
      });
    });
  });
  var last = loadLastTx(), changed = false;
  ['account', 'transferFrom', 'transferTo'].forEach(function (k) { if (last[k] === oldName) { last[k] = newName; changed = true; } });
  if (changed) { try { localStorage.setItem(LAST_TX_KEY, JSON.stringify(last)); } catch (e) { /* ไม่เป็นไร */ } }
}

function saveEditBalance() {
  var val = parseFloat($('editBalanceValue').value);
  if (isNaN(val)) { showToast('กรุณาระบุตัวเลข'); return; }
  var oldName = state.editingAssetName;
  var newName = $('editAssetName').value.trim();
  if (!newName) { showToast('กรุณาใส่ชื่อสินทรัพย์'); return; }
  if (newName !== oldName && findAssetLocal(newName)) { showToast('มีสินทรัพย์ชื่อนี้อยู่แล้ว'); return; }
  var found = findAssetLocal(oldName);
  var balanceChanged = !found || Math.abs((Number(found.asset.balance) || 0) - val) > 0.001;

  var chain = Promise.resolve();
  if (newName !== oldName) {
    chain = performWrite('renameAsset', [oldName, newName], function () {
      renameAssetLocal(oldName, newName);
    }, 'เปลี่ยนชื่อ ' + oldName);
    state.editingAssetName = newName;
  }
  var name = newName;
  if (!balanceChanged) {
    chain.then(function () {
      closeModal('editBalanceModal');
      showToast(newName !== oldName ? 'เปลี่ยนชื่อแล้ว — รายการเก่าเปลี่ยนตามให้ด้วย' : 'ไม่มีอะไรเปลี่ยน');
    });
    return;
  }

  chain.then(function () {
    return performWrite('setAssetBalance', [name, val], function () {
      var f = findAssetLocal(name);
      if (f) { f.asset.balance = val; recomputeAssetTotals(); }
    }, 'ปรับยอด ' + name);
  }).then(function () {
    closeModal('editBalanceModal');
    showToast(newName !== oldName ? 'บันทึกชื่อและยอดแล้ว' : 'ปรับยอดแล้ว');
  });
}

function moveAssetGroupHandler() {
  var newGroup = $('editAssetGroupSelect').value;
  var name = state.editingAssetName;

  performWrite('moveAssetToGroup', [name, newGroup], function () {
    var found = findAssetLocal(name);
    if (!found) return;
    found.group.assets = found.group.assets.filter(function (a) { return a.name !== name; });
    var dest = findGroupLocal(newGroup);
    if (!dest) {
      dest = { name: newGroup, includeInTotal: true, subtotal: 0, assets: [] };
      state.assetsOverview.groups.push(dest);
    }
    var maxOrder = (dest.assets || []).reduce(function (m, a) { return Math.max(m, a.order || 0); }, 0);
    found.asset.group = newGroup;
    found.asset.order = maxOrder + 1;
    dest.assets.push(found.asset);
    recomputeAssetTotals();
  }, 'ย้ายกลุ่ม ' + name).then(function () {
    closeModal('editBalanceModal');
    showToast('ย้ายกลุ่มแล้ว');
  });
}

function deleteAssetHandler() {
  if (!confirm('ลบสินทรัพย์นี้หรือไม่? (ประวัติรายการเดิมในชีตรายเดือนจะยังอยู่)')) return;
  var name = state.editingAssetName;

  performWrite('deleteAsset', [name], function () {
    var found = findAssetLocal(name);
    if (!found) return;
    found.group.assets = found.group.assets.filter(function (a) { return a.name !== name; });
    recomputeAssetTotals();
  }, 'ลบสินทรัพย์ ' + name).then(function () {
    closeModal('editBalanceModal');
    showToast('ลบสินทรัพย์แล้ว');
  });
}

function renderGroupsManageUI() {
  var groups = state.assetsOverview.groups || [];
  var el = $('groupsManageList');

  el.innerHTML = groups.map(function (g, idx) {
    var list = g.assets || [];
    var st = groupCountState(g);
    var n = list.filter(function (a) { return assetCounted(a, g); }).length;
    return '<div class="group-row" data-name="' + escapeHtml(g.name) + '">' +
      '<div class="group-order-btns">' +
      '  <button class="order-btn up"' + (idx === 0 ? ' disabled' : '') + '>▲</button>' +
      '  <button class="order-btn down"' + (idx === groups.length - 1 ? ' disabled' : '') + '>▼</button>' +
      '</div>' +
      '<div class="group-name">' + escapeHtml(g.name) +
        (st === 'some' ? '<div class="group-sub">นับ ' + n + ' จาก ' + list.length + ' รายการ</div>' : '') + '</div>' +
      '<label class="switch"><input type="checkbox" class="include-toggle"' +
        (g.includeInTotal ? ' checked' : '') + '><span class="switch-slider"></span></label>' +
      '<button class="group-delete" aria-label="ลบกลุ่ม">🗑</button>' +
      '</div>';
  }).join('');

  el.querySelectorAll('.group-row').forEach(function (row) {
    var name = row.dataset.name;

    row.querySelector('.order-btn.up').addEventListener('click', function () { moveGroupAndQueue(name, -1); });
    row.querySelector('.order-btn.down').addEventListener('click', function () { moveGroupAndQueue(name, 1); });

    row.querySelector('.include-toggle').addEventListener('change', function (e) {
      var checked = e.target.checked;
      performWrite('setAssetGroupIncludeInTotal', [name, checked], function () {
        var g = findGroupLocal(name);
        if (g) {
          g.includeInTotal = checked;
          // สวิตช์กลุ่ม = ตั้งทั้งกลุ่ม: ล้างค่าที่เคยเลือกแยกรายตัว (ตรงกับที่เซิร์ฟเวอร์ทำ)
          (g.assets || []).forEach(function (a) { a.include = null; });
          recomputeAssetTotals();
        }
      }, 'ตั้งค่ารวมยอดกลุ่ม ' + name).then(renderGroupsManageUI);
    });

    row.querySelector('.group-delete').addEventListener('click', function () {
      var g = findGroupLocal(name);
      if (g && (g.assets || []).length) {
        showToast('ยังมีสินทรัพย์อยู่ในกลุ่มนี้ กรุณาย้ายออกก่อนลบกลุ่ม');
        return;
      }
      if (!confirm('ลบกลุ่ม "' + name + '" หรือไม่?')) return;
      performWrite('deleteAssetGroup', [name], function () {
        state.assetsOverview.groups = state.assetsOverview.groups.filter(function (x) { return x.name !== name; });
        recomputeAssetTotals();
      }, 'ลบกลุ่ม ' + name).then(function () {
        showToast('ลบกลุ่มแล้ว');
        renderGroupsManageUI();
      });
    });
  });
}

function moveGroupAndQueue(name, direction) {
  performWrite('moveAssetGroup', [name, direction], function () {
    var arr = state.assetsOverview.groups;
    var i = arr.findIndex(function (g) { return g.name === name; });
    var j = i + direction;
    if (i < 0 || j < 0 || j >= arr.length) return;
    var tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
  }, 'ย้ายลำดับกลุ่ม ' + name).then(renderGroupsManageUI);
}

// ===================== แท็บและเดือน =====================

function switchTab(tab) {
  if (tab === 'more') state.morePage = null;   // แตะแท็บเพิ่มเติม = กลับมาที่เมนูเสมอ
  if (state.tab !== tab) scrollMainTop();
  state.tab = tab;
  document.querySelectorAll('.nav-btn').forEach(function (b) {
    b.classList.toggle('active', b.dataset.tab === tab);
  });
  document.querySelectorAll('.tab-panel').forEach(function (p) { p.classList.remove('active'); });
  $('tab-' + tab).classList.add('active');
  $('monthNav').hidden = !(tab === 'home' || tab === 'analysis');
  // (v44) ข้อมูลไม่เปลี่ยนตั้งแต่วาดครั้งก่อน = โชว์ของเดิมได้เลย ไม่ต้องสร้างใหม่ทั้งหน้า
  if (tab === 'more' || tabStamp[tab] !== dataStamp + '|' + todayStr()) renderTabNow();
}

function goToMonth(y, m) {
  state.year = y;
  state.monthIndex = m;
  renderCurrentTab();

  // เดือนที่ยังไม่มีในเครื่อง — ถ้าออนไลน์ก็ดึงมาให้เลย แล้วเก็บไว้ดูออฟไลน์ได้ในอนาคต
  var key = monthKey(state.year, state.monthIndex);
  if (!state.months[key] && isOnline()) {
    fetchMonth(state.year, state.monthIndex)
      .then(function () { renderCurrentTab(); })
      .catch(function (err) { console.warn('fetch month failed', err); });
  }
}

// ===================== ผูกปุ่มทั้งหมด =====================

function bindEvents() {
  document.querySelectorAll('.nav-btn').forEach(function (btn) {
    // (v44) สลับแท็บตั้งแต่นิ้วแตะ ไม่รอยกนิ้ว · click ที่ตามมาของนิ้วเดิมไม่ต้องทำซ้ำ
    var downAt = 0;
    btn.addEventListener('pointerdown', function (e) {
      if (e.button) return;
      downAt = Date.now();
      switchTab(btn.dataset.tab);
    });
    btn.addEventListener('click', function () {
      if (Date.now() - downAt > 1500) switchTab(btn.dataset.tab);
      downAt = 0;
    });
  });

  on('closeAssetHistoryBtn', 'click', function () { closeModal('assetHistoryModal'); });
  on('historyAddBar', 'click', function (e) {
    var b = e.target.closest('[data-add-type]');
    if (!b || !state.historyAsset) return;
    openTxModal(null, { type: b.dataset.addType, account: state.historyAsset });
  });
  on('historyPrevBtn', 'click', function () { shiftHistoryMonth(-1); });
  on('historyNextBtn', 'click', function () { shiftHistoryMonth(1); });
  on('historyManageBtn', 'click', function () {
    var f = findAssetLocal(state.historyAsset);
    if (f) openEditBalanceModal(f.asset, f.group);
  });
  on('monthNav', 'click', openMonthPicker);
  on('mpPrev', 'click', function () { pickYear--; renderMonthPicker(); });
  on('mpNext', 'click', function () { pickYear++; renderMonthPicker(); });
  on('mpGrid', 'click', function (e) {
    var b = e.target.closest('[data-m]');
    if (b) { closeModal('monthModal'); scrollMainTop(); goToMonth(pickYear, Number(b.dataset.m)); }
  });
  on('mpToday', 'click', function () {
    var n = new Date();
    closeModal('monthModal'); scrollMainTop(); goToMonth(n.getFullYear(), n.getMonth());
  });
  on('mpCalendar', 'click', function () {
    closeModal('monthModal');
    setHomeView(homeView() === 'calendar' ? 'list' : 'calendar');
  });
  on('homeCompare', 'click', function () {
    state.analysisType = 'expense';
    tabStamp.analysis = null;
    document.querySelectorAll('#analysisSegment .seg-btn').forEach(function (b) { b.classList.toggle('active', b.dataset.type === 'expense'); });
    switchTab('analysis');
  });
  on('quickFullBtn', 'click', function () { closeModal('quickModal'); openTxModal(null); });
  bindFabHold();
  on('syncBtn', 'click', function () { fullSync({ notify: true }); });
  on('syncStatus', 'click', function () { if (state.failedWrites && state.failedWrites.length) reviewFailedWrites(); });
  on('forceSyncBtn', 'click', function () { fullSync({ notify: true }); });
  on('resetConnectionBtn', 'click', resetConnection);
  on('txRepeatSeg', 'click', function (e) {
    var b = e.target.closest('button[data-rep]'); if (!b) return;
    state.txRepeat = b.dataset.rep; setRepeatSeg('txRepeatSeg', state.txRepeat); updateScheduleHint();
  });
  on('schedRepeatSeg', 'click', function (e) {
    var b = e.target.closest('button[data-rep]'); if (!b) return;
    setRepeatSeg('schedRepeatSeg', b.dataset.rep);
  });
  on('closeSchedModalBtn', 'click', function () { closeModal('schedModal'); });
  on('saveSchedBtn', 'click', saveSchedModal);
  on('deleteSchedBtn', 'click', deleteSchedModal);
  on('addScheduledBtn', 'click', function () {
    var t = new Date(); t.setDate(t.getDate() + 1);
    openTxModal(null);
    setTxDate(toDateStr(t));
    state.txRepeat = 'monthly'; setRepeatSeg('txRepeatSeg', 'monthly'); updateScheduleHint();
  });
  on('copyConnUrlBtn', 'click', function () { var c = loadConnection(); if (c) copyText(c.url, 'ลิงก์'); });
  on('copyConnTokenBtn', 'click', function () { var c = loadConnection(); if (c) copyText(c.token, 'โทเค็น'); });

  on('fabAdd', 'click', function (e) { e.stopPropagation(); openTxModal(null); });
  // แตะพื้นที่ว่างรอบปุ่มดินสอในแถบล่าง = กดดินสอ
  document.querySelector('.nav-add-slot').addEventListener('click', function (e) {
    if (e.target.closest('#fabAdd')) return;
    openTxModal(null);
  });
  // กด "เสร็จ" บนคีย์บอร์ดตอนพิมพ์หมายเหตุ = ปิดคีย์บอร์ด (ไม่บันทึกทันที กันเผลอ)
  on('txNote', 'keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } });
  on('deleteTxBtn', 'click', function () {
    if (!txEdit) return;
    confirmDeleteTx(txEdit.item, { sheetName: txEdit.sheetName, monthKey: txEdit.monthKey, dateStr: txEdit.dateStr }).then(function (done) {
      if (done) { txEdit = null; closeModal('txModal'); }
    });
  });
  on('closeModalBtn', 'click', function () { closeModal('txModal'); });
  on('padToggle', 'click', function () { setPadCollapsed(!$('txPanel').classList.contains('pad-collapsed')); });
  on('txAmount', 'focus', function () { setPadCollapsed(false); });
  document.querySelector('#txPanel .amount-box').addEventListener('click', function () { setPadCollapsed(false); });
  // เลื่อนดูหมวด/บัญชีด้านบน = ย่อแป้นตัวเลขให้อัตโนมัติ
  (function () {
    var mid = $('txMiddle'), y0 = null;
    mid.addEventListener('touchstart', function (e) { y0 = e.touches[0].clientY; }, { passive: true });
    mid.addEventListener('touchmove', function (e) {
      if (y0 !== null && Math.abs(e.touches[0].clientY - y0) > 12) { setPadCollapsed(true); y0 = null; }
    }, { passive: true });
    mid.addEventListener('wheel', function () { setPadCollapsed(true); }, { passive: true });
  })();
  on('saveTxBtn', 'click', saveTransaction);
  on('slipBtn', 'click', openSlipSheet);
  on('slipSheetCancel', 'click', function () { closeModal('slipSheet'); });
  on('slipFromLibrary', 'click', function () { closeModal('slipSheet'); $('slipPickInput').click(); });
  on('slipFromCamera', 'click', function () { closeModal('slipSheet'); $('receiptInput').click(); });
  on('slipPickInput', 'change', function (e) { handleSlipFiles(e.target.files); e.target.value = ''; });
  on('receiptInput', 'change', function (e) { handleSlipFiles(e.target.files); e.target.value = ''; });
  on('slipSkipBtn', 'click', function () {
    var s = slipSession; if (!s) return;
    s.items[s.idx].skipped = true;
    var next = nextSlipIndex();
    if (next >= 0) showSlipItem(next); else { slipSession = null; closeModal('txModal'); showToast('ข้ามสลิปที่เหลือแล้ว'); }
  });

  on('txTypeSegment', 'click', function (e) {
    var btn = e.target.closest('.seg-btn');
    if (!btn) return;
    setTxType(btn.dataset.type);
    if (!txEdit) applyLastAccounts(btn.dataset.type);
    renderTxPickers();
  });

  on('analysisSegment', 'click', function (e) {
    var btn = e.target.closest('.seg-btn');
    if (!btn) return;
    state.analysisType = btn.dataset.type;
    document.querySelectorAll('#analysisSegment .seg-btn').forEach(function (b) {
      b.classList.toggle('active', b === btn);
    });
    renderAnalysis();
  });

  on('addAssetBtn', 'click', function () {
    populateGroupSelects();
    $('newGroupNameRow').hidden = true;
    state.newAssetIcon = '';
    $('newAssetIconBtn').textContent = '💰';
    openModal('assetModal');
  });
  on('newAssetIconBtn', 'click', function () {
    var guess = state.newAssetIcon || defaultAssetIcon({ name: $('assetName').value, group: $('assetGroupSelect').value });
    openIconPicker('เลือกไอคอนสินทรัพย์', guess, ASSET_ICON_LIBRARY, function (ic) {
      state.newAssetIcon = ic;
      $('newAssetIconBtn').innerHTML = iconHtml(ic);
    });
  });
  // ยังไม่ได้เลือกไอคอนเอง → แสดงไอคอนที่เดาจากชื่อ/กลุ่มให้เห็นก่อน
  ['assetName', 'assetGroupSelect'].forEach(function (id) {
    on(id, id === 'assetName' ? 'input' : 'change', function () {
      if (!state.newAssetIcon) {
        $('newAssetIconBtn').textContent = defaultAssetIcon({ name: $('assetName').value, group: $('assetGroupSelect').value });
      }
    });
  });
  on('editAssetIconBtn', 'click', changeAssetIcon);
  on('editAssetInclude', 'change', function (e) { setAssetIncludeHandler(e.target.checked); });
  on('closeIconPickerBtn', 'click', function () { closeModal('iconPickerModal'); });

  // เรียงลำดับหมวดหมู่
  document.querySelectorAll('[data-reorder]').forEach(function (btn) {
    btn.addEventListener('click', function () { openReorderModal(btn.dataset.reorder); });
  });
  document.querySelectorAll('[data-back]').forEach(function (b) {
    b.addEventListener('click', function () { openMorePage(null); });
  });
  on('hapticsToggle', 'change', function (e) { setPref(HAPTICS_KEY, e.target.checked); if (e.target.checked) haptic(); });
  on('mascotToggle', 'change', function (e) { setPref(MASCOT_KEY, e.target.checked); applyMascot(); });

  // หมูโผล่ที่ขอบบนของทุกหน้าต่าง: ย้ายเนื้อหาไปไว้ในกล่องที่เลื่อนได้ แล้ววางหมูไว้เหนือกล่อง
  // (ถ้าวางในกล่องที่เลื่อนได้ตรง ๆ หมูจะโดนตัดขอบ)
  document.querySelectorAll('.modal').forEach(function (m) {
    if (m.querySelector('.modal-scroll') || m.dataset.noWrap) return;
    var scroll = document.createElement('div');
    scroll.className = 'modal-scroll';
    while (m.firstChild) scroll.appendChild(m.firstChild);
    var pig = document.createElement('img');
    pig.className = 'modal-pig mascot mascot-tap';
    pig.src = 'img/pig-peek.png';
    pig.alt = '';
    m.appendChild(pig);
    m.appendChild(scroll);
  });
  // แตะหมู → หมูเด้ง
  document.addEventListener('click', function (e) {
    var pig = e.target.closest && e.target.closest('.mascot-tap');
    if (!pig) return;
    pig.classList.remove('boing'); void pig.offsetWidth; pig.classList.add('boing');
  });

  // เครื่องคิดเลข
  on('calcPad', 'click', function (e) {
    var b = e.target.closest('button[data-k]');
    if (b) calcPress(b.dataset.k);
  });
  on('txAmount', 'input', updateCalcPreview);
  on('txAccountBtn', 'click', function () { openAccountPicker('txAccount'); });
  on('fromAcctCard', 'click', function () { openAccountPicker('txAccount'); });
  on('toAcctCard', 'click', function () { openAccountPicker('txToAccount'); });
  on('closeAccountPickerBtn', 'click', function () { closeModal('accountPickerModal'); });
  on('saveTxTopBtn', 'click', saveTransaction);
  ['txAccount', 'txToAccount', 'txCategory'].forEach(function (id) { on(id, 'change', renderTxPickers); });
  on('editAssetName', 'input', function () {
    $('assetRenameNote').hidden = $('editAssetName').value.trim() === state.editingAssetName;
  });

  on('closeReorderModalBtn', 'click', function () { closeModal('reorderModal'); });
  on('saveReorderBtn', 'click', saveReorder);

  // ปฏิทินหน้าหลัก + ตัวเลือกวันที่ในฟอร์ม
  on('clearDayFilterBtn', 'click', function () { state.selectedDay = null; renderHome(); });
  on('txDateBtn', 'click', toggleDatePicker);
  on('dpPrev', 'click', function () { shiftDatePicker(-1); });
  on('dpNext', 'click', function () { shiftDatePicker(1); });
  on('dpToday', 'click', function () { setTxDate(todayStr()); });
  on('dpYesterday', 'click', function () {
    var y = new Date(); y.setDate(y.getDate() - 1);
    setTxDate(dateKey(y.getFullYear(), y.getMonth(), y.getDate()));
  });
  on('closeAssetModalBtn', 'click', function () { closeModal('assetModal'); });
  on('saveAssetBtn', 'click', saveAsset);
  on('assetGroupSelect', 'change', function (e) {
    $('newGroupNameRow').hidden = (e.target.value !== '__new__');
  });

  on('closeEditBalanceBtn', 'click', function () { closeModal('editBalanceModal'); });
  on('saveEditBalanceBtn', 'click', saveEditBalance);
  on('moveGroupBtn', 'click', moveAssetGroupHandler);
  on('deleteAssetBtn', 'click', deleteAssetHandler);

  on('manageGroupsBtn', 'click', function () {
    renderGroupsManageUI();
    openModal('groupsModal');
  });
  on('closeGroupsModalBtn', 'click', function () { closeModal('groupsModal'); });
  on('addGroupBtn', 'click', function () {
    var input = $('newGroupName');
    var name = input.value.trim();
    if (!name) return;
    if (findGroupLocal(name)) { showToast('มีกลุ่มนี้อยู่แล้ว'); return; }
    performWrite('addAssetGroup', [name, true], function () {
      state.assetsOverview.groups.push({ name: name, includeInTotal: true, subtotal: 0, assets: [] });
    }, 'เพิ่มกลุ่ม ' + name).then(function () {
      input.value = '';
      showToast('เพิ่มกลุ่มแล้ว');
      renderGroupsManageUI();
    });
  });

  on('closeCategoryModalBtn', 'click', function () { closeModal('categoryModal'); });
  on('saveCategoryBtn', 'click', saveCategory);
  on('deleteCategoryBtn', 'click', deleteCategoryFromModal);
  on('categoryNameInput', 'input', function () {
    var changed = categoryEdit.original && $('categoryNameInput').value.trim() !== categoryEdit.original;
    $('categoryRenameNote').hidden = !changed;
  });

  document.querySelectorAll('.modal-overlay').forEach(function (ov) {
    ov.addEventListener('click', function (e) { if (e.target === ov) closeModal(ov.id); });
  });

  // กลับมามีเน็ตเมื่อไร ส่งคิวที่ค้างให้ทันที
  window.addEventListener('online', function () {
    renderSyncStatus();
    showToast('กลับมาออนไลน์แล้ว กำลังซิงก์...');
    fullSync();
  });
  window.addEventListener('offline', renderSyncStatus);

  // กลับมาเปิดแอปอีกครั้ง (สลับจากแอปอื่น) ก็ซิงก์ให้สดเสมอ
  document.addEventListener('visibilitychange', function () {
    if (document.hidden && snapTimer) saveSnapNow();
    if (booted && !document.hidden && isOnline()) checkForChanges();
  });
  // เปิดแอปค้างไว้ = เช็กของใหม่ (เช่นจากตังค์กัน) ให้เองเป็นระยะ
  setInterval(function () {
    if (!document.hidden && isOnline() && !state.syncing && !state.checking) checkForChanges();
  }, CHECK_EVERY_MS);
}

// ===================== เริ่มระบบ =====================

function loadFromLocal() {
  return Promise.all([
    kvGet('categories'),
    kvGet('assetsOverview'),
    kvGet('lastSync'),
    idbRun('months', 'readonly', function (s) { return s.getAll(); }),
    refreshOutboxCount(),
    kvGet('scheduled'),
    kvGet('slipRules'),
    kvGet('failedWrites')
  ]).then(function (res) {
    if (res[7]) state.failedWrites = res[7];
    if (res[5]) state.scheduled = res[5];
    if (res[6]) state.slipRules = res[6];
    if (res[0]) state.categories = res[0];
    if (res[1]) state.assetsOverview = res[1];
    if (res[2]) state.lastSync = res[2];
    (res[3] || []).forEach(function (row) { state.months[row.key] = normalizeMonthNotes(row.value); });
  });
}

// ===================== หน้าเชื่อมต่อครั้งแรก =====================

function showSetupScreen() {
  $('setupScreen').hidden = false;
  $('app').hidden = true;

  var msg = $('setupMessage');
  var btn = $('setupSaveBtn');

  btn.addEventListener('click', function () {
    var url = $('setupUrl').value.trim();
    var token = $('setupToken').value.replace(/\s+/g, '');

    msg.className = 'setup-message';
    var urlError = validateApiUrl(url);
    if (urlError) { msg.textContent = urlError; msg.classList.add('error'); return; }
    if (!token) { msg.textContent = 'กรุณาวางโทเค็นลับ'; msg.classList.add('error'); return; }
    if (!isOnline()) {
      msg.textContent = 'ต้องต่อเน็ตตอนเชื่อมต่อครั้งแรก เพื่อตรวจว่าลิงก์และโทเค็นถูกต้อง';
      msg.classList.add('error');
      return;
    }

    CONFIG.API_URL = url;
    CONFIG.API_TOKEN = token;
    btn.disabled = true;
    msg.textContent = 'กำลังทดสอบการเชื่อมต่อ...';

    apiGet('ping')
      .then(function () {
        saveConnection(url, token);
        msg.textContent = 'เชื่อมต่อสำเร็จ กำลังเปิดแอป...';
        msg.classList.add('ok');
        setTimeout(function () { location.reload(); }, 600);
      })
      .catch(function (err) {
        CONFIG.API_URL = '';
        CONFIG.API_TOKEN = '';
        btn.disabled = false;
        msg.textContent = 'เชื่อมต่อไม่สำเร็จ: ' + (err.message || err);
        msg.classList.add('error');
      });
  });
}

/** แสดง/คัดลอก ลิงก์และโทเค็นของเครื่องนี้ ไว้ไปตั้งค่าแอปอื่นที่จะเชื่อมกับหมูมีตัง */
function renderConnInfo() {
  var c = loadConnection();
  if (!$('connUrlView')) return;
  $('connUrlView').textContent = c ? c.url.replace(/^https:\/\/script\.google\.com\/macros\/s\/(.{6}).*(.{6}\/exec)$/, '…/s/$1…$2') : '—';
  $('connTokenView').textContent = c ? c.token.slice(0, 4) + '••••••••' + c.token.slice(-4) : '—';
}
function copyText(text, label) {
  var done = function () { showToast('คัดลอก' + label + 'แล้ว'); };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(done, function () { fallbackCopy(text) ? done() : showToast('คัดลอกไม่ได้'); });
  } else if (fallbackCopy(text)) done(); else showToast('คัดลอกไม่ได้');
}
function fallbackCopy(text) {
  var t = document.createElement('textarea');
  t.value = text; t.setAttribute('readonly', ''); t.style.position = 'fixed'; t.style.opacity = '0';
  document.body.appendChild(t); t.select(); t.setSelectionRange(0, text.length);
  var ok = false; try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
  document.body.removeChild(t);
  return ok;
}

/** ล้างการเชื่อมต่อ + ข้อมูลในเครื่อง แล้วกลับไปหน้าเชื่อมต่อ (ข้อมูลในชีตไม่กระทบ) */
function resetConnection() {
  var warn = state.outboxCount
    ? 'มี ' + state.outboxCount + ' รายการที่ยังไม่ได้ซิงก์ขึ้นชีต ถ้าตัดการเชื่อมต่อตอนนี้รายการเหล่านั้นจะหายไป\n\nยืนยันตัดการเชื่อมต่อหรือไม่?'
    : 'ตัดการเชื่อมต่อและล้างข้อมูลที่เก็บในเครื่องนี้?\n(ข้อมูลใน Google Sheet ไม่หาย)';
  if (!confirm(warn)) return;

  clearConnection();
  if (db) { try { db.close(); } catch (e) { /* ไม่เป็นไร */ } }
  var req = indexedDB.deleteDatabase(DB_NAME);
  var done = function () { location.reload(); };
  req.onsuccess = done;
  req.onerror = done;
  req.onblocked = done;
}

function init() {
  var conn = loadConnection();
  if (!conn) {
    showSetupScreen();
    return;
  }
  CONFIG.API_URL = conn.url;
  CONFIG.API_TOKEN = conn.token;
  var opening = openDb();          // ปลุกฐานข้อมูลก่อนเลย ระหว่างนั้นวาดหน้าจอไปพลาง
  var snap = restoreSnap();
  $('app').hidden = false;

  bindEvents();
  if (snap) { renderSyncStatus(); renderCurrentTab(); }
  setTxDate(todayStr());
  $('appVersion').textContent = APP_VERSION;

  opening
    .then(loadFromLocal)
    .then(function () {
      booted = true;
      // แสดงข้อมูลที่มีในเครื่องทันที (ไม่ต้องรอเน็ต) แล้วค่อยซิงก์เบื้องหลัง
      renderSyncStatus();
      if (snapString() !== snap) { renderCurrentTab(); saveSnapSoon(); }   // เหมือนที่วาดไปแล้ว = ไม่ต้องวาดซ้ำ
      bootDone();
      state.dataVersion = lsGet('mmt-data-ver') || '';
      if (isOnline()) checkForChanges();
    })
    .catch(function (err) {
      console.error('init failed', err);
      showToast('เริ่มระบบไม่สำเร็จ: ' + (err.message || err));
    });
}

// ลงทะเบียน service worker เพื่อให้เปิดแอปได้ตอนไม่มีเน็ต
if ('serviceWorker' in navigator) {
  window.addEventListener('load', function () {
    var hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.register('service-worker.js', { updateViaCache: 'none' })
      .then(function (reg) {
        // ตรวจหาเวอร์ชันใหม่หลังเปิดแอปสักครู่ และทุกครั้งที่สลับกลับมาที่แอป
        // (แอปบนหน้าจอโฮมของ iPhone มักเปิดต่อจากเดิม ไม่ได้โหลดหน้าใหม่ จึงต้องสั่งตรวจเอง)
        var check = function () { reg.update().catch(function () { /* ออฟไลน์ ไม่เป็นไร */ }); };
        setTimeout(check, 3000);
        document.addEventListener('visibilitychange', function () { if (!document.hidden) check(); });
      })
      .catch(function (err) { console.warn('service worker registration failed', err); });
    // มีเวอร์ชันใหม่ติดตั้งเสร็จ → โหลดหน้าใหม่ 1 ครั้งให้เห็นของใหม่ทันที ไม่ต้องปิด-เปิดแอปเอง
    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (!hadController || window.__mmtReloaded) return;
      window.__mmtReloaded = true;
      location.reload();
    });
  });
}

window.addEventListener('DOMContentLoaded', init);
