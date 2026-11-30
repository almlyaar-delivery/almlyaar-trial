// Almlyaar trial server. No dependencies. State is kept in memory and saved to data.json.
const http = require('http'), fs = require('fs'), path = require('path');
const PORT = process.env.PORT || 3000;
const FILE = path.join(__dirname, 'data.json');
const PUB = path.join(__dirname, 'public');
const seed = () => ({
  seq: 1,
  companies: [
    { id: 'c1', name: { ar: 'الأمانة للنقل الثقيل', en: 'Al Amana Heavy Transport', ur: 'الامانہ ہیوی ٹرانسپورٹ' } },
    { id: 'c2', name: { ar: 'نجمة الخليج', en: 'Gulf Star Logistics', ur: 'گلف اسٹار لاجسٹکس' } },
    { id: 'c3', name: { ar: 'الصقر للشحن', en: 'Al Saqr Cargo', ur: 'الصقر کارگو' } }],
  vehicles: [
    { id: 'v1', c: 'c1', type: 'pickup', plate: 'AJ 11204', driver: 'd1' },
    { id: 'v2', c: 'c1', type: 'heavy', plate: 'AJ 55871', driver: 'd2' },
    { id: 'v3', c: 'c2', type: 'medium', plate: 'DXB 40317', driver: 'd3' },
    { id: 'v4', c: 'c2', type: 'lowbed', plate: 'DXB 77120', driver: 'd4' },
    { id: 'v5', c: 'c3', type: 'medium', plate: 'SHJ 23690', driver: 'd5' },
    { id: 'v6', c: 'c3', type: 'pickup', plate: 'SHJ 90412', driver: 'd6' }],
  drivers: [
    { id: 'd1', name: 'Yusuf' }, { id: 'd2', name: 'Imran' }, { id: 'd3', name: 'Salem' },
    { id: 'd4', name: 'Rashid' }, { id: 'd5', name: 'Bilal' }, { id: 'd6', name: 'Hamza' }],
  orders: []
});
let S; try { S = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { S = seed(); }
let t = null; const save = () => { clearTimeout(t); t = setTimeout(() => { try { fs.writeFileSync(FILE, JSON.stringify(S)); } catch {} }, 300); };
const TYPES = ['pickup', 'medium', 'heavy', 'lowbed'];
const NEXT = { accepted: 'enroute', enroute: 'arrived', arrived: 'loaded', loaded: 'delivered' };
const clean = (s, n = 200) => String(s == null ? '' : s).replace(/[<>]/g, '').slice(0, n);
function route(m, u, b) {
  const O = id => S.orders.find(o => o.id === id);
  if (m === 'GET' && u === '/api/state') return S;
  if (m === 'POST' && u === '/api/reset') { S = seed(); save(); return S; }
  if (m === 'POST' && u === '/api/orders') {
    if (!TYPES.includes(b.vehicleType)) throw [400, 'bad vehicle type'];
    const o = { id: 'o' + (S.seq++), kind: clean(b.kind, 20), from: clean(b.from), to: clean(b.to), load: clean(b.load, 500),
      workers: Math.max(0, Math.min(20, +b.workers || 0)), floor: Math.max(0, Math.min(100, +b.floor || 0)), lift: !!b.lift,
      when: clean(b.when, 60), vehicleType: b.vehicleType, status: 'new', quotes: [], chosen: null, vehicle: null, created: Date.now() };
    S.orders.push(o); save(); return o;
  }
  let r = u.match(/^\/api\/orders\/(o\d+)\/(\w+)$/);
  if (m === 'POST' && r) {
    const o = O(r[1]); if (!o) throw [404, 'no order']; const a = r[2];
    if (a === 'quote') {
      if (o.status !== 'new' && o.status !== 'quoted') throw [409, 'closed'];
      const price = Math.round(+b.price); if (!(price > 0 && price < 1e6)) throw [400, 'bad price'];
      if (!S.companies.some(c => c.id === b.company)) throw [400, 'bad company'];
      const q = o.quotes.find(x => x.company === b.company);
      if (q) q.price = price; else o.quotes.push({ company: b.company, price });
      o.status = 'quoted';
    } else if (a === 'choose') {
      if (o.status !== 'quoted') throw [409, 'no quotes']; if (!o.quotes.some(q => q.company === b.company)) throw [400, 'no quote'];
      o.chosen = b.company; o.status = 'chosen';
    } else if (a === 'assign') {
      if (o.status !== 'chosen') throw [409, 'not chosen']; const v = S.vehicles.find(v => v.id === b.vehicle);
      if (!v || v.c !== o.chosen || v.type !== o.vehicleType) throw [400, 'bad vehicle'];
      if (S.orders.some(x => x.vehicle === v.id && !['delivered', 'cancelled'].includes(x.status))) throw [409, 'vehicle busy'];
      o.vehicle = v.id; o.status = 'assigned';
    } else if (a === 'accept') { if (o.status !== 'assigned') throw [409, 'not assigned']; o.status = 'accepted';
    } else if (a === 'decline') { if (o.status !== 'assigned') throw [409, 'not assigned']; o.vehicle = null; o.status = 'chosen';
    } else if (a === 'advance') { if (!NEXT[o.status]) throw [409, 'cannot advance']; o.status = NEXT[o.status];
    } else if (a === 'cancel') { if (['delivered', 'cancelled', 'loaded'].includes(o.status)) throw [409, 'too late']; o.status = 'cancelled'; o.vehicle = null;
    } else throw [404, 'no action'];
    save(); return o;
  }
  throw [404, 'not found'];
}
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.css': 'text/css' };
http.createServer((req, res) => {
  const u = req.url.split('?')[0];
  if (u.startsWith('/api/')) {
    let d = ''; req.on('data', c => { d += c; if (d.length > 1e5) req.destroy(); });
    req.on('end', () => {
      let code = 200, out;
      try { out = route(req.method, u, d ? JSON.parse(d) : {}); } catch (e) { code = Array.isArray(e) ? e[0] : 400; out = { error: Array.isArray(e) ? e[1] : 'bad request' }; }
      res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(out));
    }); return;
  }
  const f = path.join(PUB, u === '/' ? 'index.html' : path.normalize(u).replace(/^(\.\.[\/\\])+/, ''));
  if (!f.startsWith(PUB)) { res.writeHead(403); return res.end(); }
  fs.readFile(f, (e, data) => { if (e) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); res.end(data); });
}).listen(PORT, () => console.log('Almlyaar trial on http://localhost:' + PORT));
