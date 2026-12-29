// Kas Keluarga v2 — Supabase realtime + laporan pembukuan
const MONTHS = ['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'];
const DEFAULT_CATS = ['Belanja Dapur/Sembako','Listrik, Air, Gas','Cicilan/Tagihan','Pendidikan Anak','Kesehatan','Transportasi','Hiburan/Lain-lain'];

let db = null;
try{ db = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY); }catch(e){ console.error(e); }

const pad = n => String(n).padStart(2,'0');
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`; };
let period = localStorage.getItem('kas_period') || todayStr().slice(0,7);
let user = localStorage.getItem('kas_user') || 'Suami';
let tab = 'anggaran', online = false;
// isian form disimpan supaya tidak hilang saat ada update realtime
let forms = { tx:{}, ef:{} }, filterCat = '';
const formDate = () => period === todayStr().slice(0,7) ? todayStr() : period+'-01';
const savedIn = p => sum(S.ef.filter(e=>e.ef_date.startsWith(p)));
function keep(name){ document.querySelectorAll('[data-f]').forEach(el=>el.addEventListener('input',()=>{ forms[name][el.dataset.f] = el.value; })); }
const opts = (list, sel) => list.map(o=>`<option ${o===sel?'selected':''}>${esc(o)}</option>`).join('');
let S = { income:[], categories:[], transactions:[], ef:[], allIncome:[], allTx:[] };

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const rp = n => (n<0?'-':'') + 'Rp' + Math.abs(Math.round(Number(n)||0)).toLocaleString('id-ID');
const sum = (a, f = x => x.amount) => a.reduce((s,x)=>s+Number(f(x)||0),0);
const label = p => { const [y,m] = p.split('-').map(Number); return `${MONTHS[m-1]} ${y}`; };
const shift = (p,d) => { const [y,m] = p.split('-').map(Number); const t = new Date(y, m-1+d, 1); return `${t.getFullYear()}-${pad(t.getMonth()+1)}`; };

// ---------- DATA ----------
async function run(query){ const {data,error} = await query; if(error) throw error; return data || []; }
// Supabase membatasi jumlah baris per permintaan, jadi diambil bertahap
async function fetchAll(table){
  let out = [];
  for(let from=0;;from+=1000){
    const rows = await run(db.from(table).select('*').order('id').range(from, from+999));
    out = out.concat(rows);
    if(rows.length < 1000) return out;
  }
}
async function load(){
  const [allIncome, allTx, categories, ef] = await Promise.all([
    fetchAll('income'), fetchAll('transactions'),
    run(db.from('categories').select('*').eq('period', period).order('created_at')),
    run(db.from('emergency_fund').select('*').order('ef_date',{ascending:false})),
  ]);
  S = { allIncome, allTx, categories, ef,
    income: allIncome.filter(i=>i.period===period),
    transactions: allTx.filter(t=>t.period===period).sort((a,b)=>b.tx_date.localeCompare(a.tx_date)) };
}
async function refresh(){ await load(); render(); }
async function save(query){
  try{ await run(query); await refresh(); return true; }
  catch(e){ alert('Gagal menyimpan: ' + e.message); return false; }
}
async function copyPrevious(){
  const prev = shift(period,-1);
  try{
    const inc = S.allIncome.filter(i=>i.period===prev);
    const cats = await run(db.from('categories').select('*').eq('period', prev));
    if(inc.length && !S.income.length) await run(db.from('income').insert(inc.map(i=>({period, label:i.label, amount:i.amount}))));
    if(!S.categories.length) await run(db.from('categories').insert(cats.length
      ? cats.map(c=>({period, name:c.name, budget:c.budget}))
      : DEFAULT_CATS.map(name=>({period, name, budget:0}))));
    await refresh();
  }catch(e){ alert('Gagal menyalin: ' + e.message); }
}

// ---------- TAMPILAN ----------
const stat = (l,v,cls='') => `<div class="stat ${cls}"><div class="label">${l}</div><div class="value">${v}</div></div>`;
const table = (head, rows, foot='') => `<div class="table-wrap"><table><thead><tr>${head.map(h=>`<th>${h}</th>`).join('')}</tr></thead><tbody>${rows}</tbody>${foot?`<tfoot>${foot}</tfoot>`:''}</table></div>`;
const num = v => `<td class="num ${v<0?'minus':''}">${rp(v)}</td>`;
const title = t => `<h2 class="section-title">${t}</h2>`;
const field = (l, html) => `<div class="field"><label>${l}</label>${html}</div>`;

function render(){
  const income = sum(S.income), spent = sum(S.transactions), bal = income - spent - savedIn(period);
  const tabs = [['anggaran','Amplop Anggaran'],['transaksi','Transaksi'],['laporan','Laporan'],['tabungan','Tabungan']];
  document.getElementById('app').innerHTML = `
    <header>
      <div class="brand"><div class="brand-mark">K</div><div><h1>Kas Keluarga</h1><div class="tagline">Sinkron realtime — suami &amp; istri lihat data yang sama</div></div></div>
      <div class="header-right">
        <div class="status-box"><span>${online?'Realtime aktif':'Menyambungkan…'}</span><div class="status-dot ${online?'':'off'}"></div></div>
        <div class="user-box">Mencatat sebagai <select id="user">${['Suami','Istri'].map(n=>`<option ${n===user?'selected':''}>${n}</option>`).join('')}</select></div>
      </div>
    </header>
    <div class="month-switch"><button id="prev">‹</button><div class="month-label">${label(period)}</div><button id="next">›</button></div>
    ${!S.categories.length && !S.income.length ? '<div class="copy-prompt"><span>Bulan ini belum ada anggaran/pemasukan.</span><button class="btn-primary" id="copy">Salin dari bulan sebelumnya</button></div>' : ''}
    <div class="stats">${stat('Total Pemasukan',rp(income))}${stat('Total Pengeluaran',rp(spent))}${stat('Sisa Saldo',rp(bal),bal<0?'negative':'positive')}${stat('Total Tabungan',rp(sum(S.ef)))}</div>
    <div class="tabs">${tabs.map(([k,l])=>`<button class="tab-btn ${tab===k?'active':''}" data-tab="${k}">${l}</button>`).join('')}</div>
    <div id="panel"></div>`;
  on('#user','change',e=>{ user = e.target.value; localStorage.setItem('kas_user',user); });
  const go = async d => { period = shift(period,d); forms = {tx:{},ef:{}}; localStorage.setItem('kas_period',period); await refresh(); };
  on('#prev','click',()=>go(-1)); on('#next','click',()=>go(1)); on('#copy','click',copyPrevious);
  on('[data-tab]','click',e=>{ tab = e.target.dataset.tab; render(); });
  ({anggaran, transaksi, laporan, tabungan})[tab](document.getElementById('panel'));
}
function on(sel, ev, fn){ document.querySelectorAll(sel).forEach(el=>el.addEventListener(ev,fn)); }

function anggaran(panel){
  panel.innerHTML = `${title('Amplop Anggaran')}<div class="envelopes">${S.categories.map(c=>{
    const used = sum(S.transactions.filter(t=>t.category===c.name)), b = Number(c.budget||0);
    const pct = b>0 ? Math.min(100,used/b*100) : (used>0?100:0);
    return `<div class="envelope"><button class="x" data-delcat="${c.id}">✕</button>
      <input class="name" value="${esc(c.name)}" data-name="${c.id}">
      <div class="envelope-row"><span>Terpakai</span><b>${rp(used)}</b></div>
      <div class="bar-track"><div class="bar-fill ${used>b&&b>0?'over':''}" style="width:${pct}%"></div></div>
      <div class="envelope-row"><span>Sisa</span><b>${rp(b-used)}</b></div>
      <div class="envelope-row">Anggaran bulanan</div><input type="number" min="0" value="${b}" data-budget="${c.id}"></div>`;
  }).join('')}<button class="add-envelope" id="addcat">+ Tambah Kategori</button></div>
  ${title('Pemasukan')}<div class="card">${S.income.map(i=>`<div class="income-row">
    <input type="text" value="${esc(i.label)}" data-ilabel="${i.id}"><input type="number" min="0" value="${Number(i.amount)}" data-iamount="${i.id}"><button class="x" data-delinc="${i.id}">✕</button></div>`).join('')}
    <button class="btn-primary" id="addinc">+ Tambah sumber pemasukan</button></div>`;
  const find = (list,id) => list.find(x=>String(x.id)===id);
  on('[data-name]','change',async e=>{
    const c = find(S.categories,e.target.dataset.name), name = e.target.value.trim();
    if(!name || name===c.name){ e.target.value = c.name; return; }
    if(await save(db.from('transactions').update({category:name}).eq('period',period).eq('category',c.name)))
      await save(db.from('categories').update({name}).eq('id',c.id));
  });
  on('[data-budget]','change',e=>save(db.from('categories').update({budget:Number(e.target.value)||0}).eq('id',e.target.dataset.budget)));
  on('[data-delcat]','click',e=>confirm('Hapus kategori ini? Transaksinya tetap tersimpan.') && save(db.from('categories').delete().eq('id',e.target.dataset.delcat)));
  on('#addcat','click',()=>{ const name = (prompt('Nama kategori baru:')||'').trim(); if(name) save(db.from('categories').insert({period,name,budget:0})); });
  on('[data-ilabel]','change',e=>save(db.from('income').update({label:e.target.value}).eq('id',e.target.dataset.ilabel)));
  on('[data-iamount]','change',e=>save(db.from('income').update({amount:Number(e.target.value)||0}).eq('id',e.target.dataset.iamount)));
  on('[data-delinc]','click',e=>confirm('Hapus pemasukan ini?') && save(db.from('income').delete().eq('id',e.target.dataset.delinc)));
  on('#addinc','click',()=>save(db.from('income').insert({period,label:'Sumber baru',amount:0})));
}

function transaksi(panel){
  const f = forms.tx;
  const cats = [...new Set([...S.categories.map(c=>c.name), ...(f.category?[f.category]:[])])];
  panel.innerHTML = `${title(f.id?'Edit Transaksi':'Tambah Transaksi')}<div class="card form-grid">
    ${field('Tanggal',`<input type="date" data-f="date" id="date" value="${esc(f.date||formDate())}">`)}
    ${field('Keterangan',`<input data-f="desc" id="desc" placeholder="Beli sayur, dll" value="${esc(f.desc)}">`)}
    ${field('Kategori',`<select data-f="category" id="cat">${opts(cats,f.category)}</select>`)}
    ${field('Jumlah (Rp)',`<input type="number" data-f="amount" id="amount" min="0" value="${esc(f.amount)}">`)}
    <div class="actions"><button class="btn-primary" id="add">${f.id?'Simpan Perubahan':'+ Simpan'}</button>${f.id?'<button class="btn-primary" id="cancel">Batal</button>':''}</div></div>
    ${title('Riwayat Transaksi')}${table(['Tanggal','Keterangan','Kategori','Oleh','Jumlah',''],
      S.transactions.map(t=>`<tr><td>${esc(t.tx_date)}</td><td>${esc(t.description||'-')}</td><td><span class="cat-tag">${esc(t.category)}</span></td><td>${esc(t.by_user||'-')}</td>${num(t.amount)}<td style="white-space:nowrap"><button class="x" data-edit="${t.id}" title="Edit">✎ Edit</button> <button class="x" data-deltx="${t.id}" title="Hapus">✕</button></td></tr>`).join(''),
      `<tr><td colspan="4">Total Pengeluaran</td>${num(sum(S.transactions))}<td></td></tr>`)}`;
  keep('tx');
  on('#add','click',async ()=>{
    const v = id => document.getElementById(id).value;
    const date = v('date') || formDate(), category = v('cat'), amount = Number(v('amount'))||0;
    if(!category) return alert('Buat kategori dulu di tab Amplop Anggaran.');
    if(amount<=0) return alert('Isi jumlah pengeluaran terlebih dahulu.');
    const previous = period, draft = forms.tx, id = draft.id;
    period = date.slice(0,7); forms.tx = {};
    const row = {period, tx_date:date, description:v('desc').trim(), category, amount};
    const ok = await save(id ? db.from('transactions').update(row).eq('id',id) : db.from('transactions').insert({...row, by_user:user}));
    if(!ok){ period = previous; forms.tx = draft; render(); }
  });
  on('#cancel','click',()=>{ forms.tx = {}; render(); });
  on('[data-edit]','click',e=>{
    const t = S.transactions.find(x=>String(x.id)===e.target.dataset.edit);
    forms.tx = {id:t.id, date:t.tx_date, desc:t.description||'', category:t.category, amount:t.amount};
    render(); window.scrollTo({top:0,behavior:'smooth'});
  });
  on('[data-deltx]','click',e=>confirm('Hapus transaksi ini?') && save(db.from('transactions').delete().eq('id',e.target.dataset.deltx)));
}

// ---------- LAPORAN ----------
function filterBar(){
  const names = [...new Set([...S.categories.map(c=>c.name), ...S.transactions.map(t=>t.category)])];
  if(filterCat && !names.includes(filterCat)) names.push(filterCat);
  return `<div class="card">${field('Filter kategori',`<select id="filter"><option value="">Semua kategori</option>${opts(names,filterCat)}</select>`)}</div>
    <div class="actions"><button class="btn-primary" id="csv">Unduh CSV</button><button class="btn-primary" id="print">Cetak / PDF</button></div>`;
}
function downloadCsv(name, rows){
  // awalan ' mencegah teks dijalankan sebagai rumus di Excel
  const cell = v => { let s = String(v ?? ''); if(typeof v==='string' && /^[=+\-@]/.test(s)) s = "'"+s; return `"${s.replace(/"/g,'""')}"`; };
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\ufeff'+rows.map(r=>r.map(cell).join(',')).join('\r\n')],{type:'text/csv'}));
  a.download = name; a.click();
}
function bindReportBar(csv){
  on('#filter','change',e=>{ filterCat = e.target.value; render(); });
  on('#print','click',()=>window.print());
  on('#csv','click',csv);
}
// arus kas bulan ini: pemasukan, pengeluaran, setor/tarik tabungan
function ledger(){
  let saldo = 0;
  const moves = [
    ...S.transactions.map(t=>({date:t.tx_date, text:t.description||t.category, cat:t.category, who:t.by_user, out:Number(t.amount), inn:0})),
    ...S.ef.filter(e=>e.ef_date.startsWith(period)).map(e=>{ const n = Number(e.amount); return {date:e.ef_date, text:e.description||(n<0?'Tarik tabungan':'Setor tabungan'), cat:'Tabungan', who:e.by_user, out:n>0?n:0, inn:n<0?-n:0}; }),
  ].sort((a,b)=>a.date.localeCompare(b.date));
  return [...S.income.map(i=>({date:'', text:i.label, cat:'Pemasukan', who:'', inn:Number(i.amount), out:0})), ...moves]
    .map(r=>({...r, saldo: saldo += r.inn - r.out}));
}
function laporanKategori(panel){
  const tx = S.transactions.filter(t=>t.category===filterCat).sort((a,b)=>a.tx_date.localeCompare(b.tx_date));
  const all = S.allTx.filter(t=>t.category===filterCat);
  const budget = sum(S.categories.filter(c=>c.name===filterCat), c=>c.budget), used = sum(tx);
  const periods = [...new Set(all.map(t=>t.period))].sort();
  panel.innerHTML = `${filterBar()}
    ${title(esc(filterCat)+' — '+label(period))}<div class="stats">${stat('Anggaran',rp(budget))}${stat('Terpakai',rp(used))}${stat('Sisa',rp(budget-used),budget-used<0?'negative':'positive')}${stat('Jumlah transaksi',tx.length)}</div>
    ${title('Rincian Transaksi')}${table(['Tanggal','Keterangan','Oleh','Jumlah'],
      tx.map(t=>`<tr><td>${esc(t.tx_date)}</td><td>${esc(t.description||'-')}</td><td>${esc(t.by_user||'-')}</td>${num(t.amount)}</tr>`).join(''),
      `<tr><td colspan="3">Total</td>${num(used)}</tr>`)}
    ${title('Per Bulan')}${table(['Bulan','Transaksi','Total'],
      periods.map(p=>{ const a = all.filter(t=>t.period===p); return `<tr><td>${label(p)}</td><td class="num">${a.length}</td>${num(sum(a))}</tr>`; }).join(''),
      `<tr><td>Total</td><td class="num">${all.length}</td>${num(sum(all))}</tr>`)}`;
  bindReportBar(()=>downloadCsv(`kas-${period}-kategori.csv`, [['Tanggal','Keterangan','Kategori','Oleh','Jumlah'],
    ...tx.map(t=>[t.tx_date,t.description,t.category,t.by_user,Number(t.amount)]), ['','TOTAL','','',used]]));
}

function laporan(panel){
  if(filterCat) return laporanKategori(panel);
  const tx = [...S.transactions].sort((a,b)=>a.tx_date.localeCompare(b.tx_date));
  const income = sum(S.income), spent = sum(tx), saved = savedIn(period);
  const prevSpent = sum(S.allTx.filter(t=>t.period===shift(period,-1)));
  const [y,m] = period.split('-').map(Number);
  const now = todayStr(), cur = now.slice(0,7);
  const days = period===cur ? Number(now.slice(8)) : period<cur ? new Date(y,m,0).getDate() : 0;
  const biggest = tx.reduce((a,t)=>!a||Number(t.amount)>Number(a.amount)?t:a, null);
  const group = key => tx.reduce((o,t)=>{ (o[t[key]||'-'] ||= []).push(t); return o; }, Object.create(null));
  const byCat = group('category'), byUser = group('by_user'), byDay = group('tx_date');
  const names = [...new Set([...S.categories.map(c=>c.name), ...Object.keys(byCat)])];
  const budgetOf = n => sum(S.categories.filter(c=>c.name===n), c=>c.budget);
  const totalBudget = sum(S.categories, c=>c.budget);
  const pct = (a,b) => b>0 ? (a/b*100).toFixed(1)+'%' : '-';
  const periods = [...new Set([...[...S.allIncome, ...S.allTx].map(x=>x.period), ...S.ef.map(e=>e.ef_date.slice(0,7))])].sort();
  const book = ledger(), totalIn = sum(book,r=>r.inn), totalOut = sum(book,r=>r.out);

  panel.innerHTML = `
    ${filterBar()}
    ${title('Ringkasan ' + label(period))}<div class="stats">
      ${stat('Pengeluaran dari pemasukan',pct(spent,income))}
      ${stat('Rata-rata per hari',days?rp(spent/days):'-')}
      ${stat('Jumlah transaksi',tx.length)}
      ${stat('Pengeluaran terbesar',biggest?rp(biggest.amount)+'<br><small>'+esc(biggest.description||biggest.category)+'</small>':'-')}
      ${stat('Selisih dengan bulan lalu',(spent>prevSpent?'+':'')+rp(spent-prevSpent),spent>prevSpent?'negative':'positive')}
      ${stat('Tabungan bulan ini',rp(saved))}
      ${stat('Sisa setelah tabungan',rp(income-spent-saved),income-spent-saved<0?'negative':'positive')}
      ${stat('Total pengeluaran semua bulan',rp(sum(S.allTx)))}
    </div>
    ${title('Per Kategori')}${table(['Kategori','Anggaran','Terpakai','Sisa','% Terpakai','Transaksi'],
      names.map(n=>{ const a = byCat[n]||[], b = budgetOf(n); return `<tr><td>${esc(n)}</td>${num(b)}${num(sum(a))}${num(b-sum(a))}<td class="num">${pct(sum(a),b)}</td><td class="num">${a.length}</td></tr>`; }).join(''),
      `<tr><td>Total</td>${num(totalBudget)}${num(spent)}${num(totalBudget-spent)}<td class="num">${pct(spent,totalBudget)}</td><td class="num">${tx.length}</td></tr>`)}
    ${title('Per Orang')}${table(['Oleh','Transaksi','Total'],
      Object.entries(byUser).map(([n,a])=>`<tr><td>${esc(n)}</td><td class="num">${a.length}</td>${num(sum(a))}</tr>`).join(''))}
    ${title('Per Hari')}${table(['Tanggal','Transaksi','Total'],
      Object.entries(byDay).map(([d,a])=>`<tr><td>${esc(d)}</td><td class="num">${a.length}</td>${num(sum(a))}</tr>`).join(''))}
    ${title('Buku Kas')}${table(['Tanggal','Uraian','Masuk','Keluar','Saldo'],
      book.map(r=>`<tr><td>${esc(r.date||'-')}</td><td>${esc(r.text)}</td>${r.inn?num(r.inn):'<td></td>'}${r.out?num(r.out):'<td></td>'}${num(r.saldo)}</tr>`).join(''),
      `<tr><td colspan="2">Total</td>${num(totalIn)}${num(totalOut)}${num(totalIn-totalOut)}</tr>`)}
    ${title('Rekap Semua Bulan')}${table(['Bulan','Pemasukan','Pengeluaran','Tabungan','Sisa'],
      periods.map(p=>{ const i = sum(S.allIncome.filter(x=>x.period===p)), o = sum(S.allTx.filter(x=>x.period===p)), t = savedIn(p); return `<tr><td>${label(p)}</td>${num(i)}${num(o)}${num(t)}${num(i-o-t)}</tr>`; }).join(''),
      `<tr><td>Total</td>${num(sum(S.allIncome))}${num(sum(S.allTx))}${num(sum(S.ef))}${num(sum(S.allIncome)-sum(S.allTx)-sum(S.ef))}</tr>`)}`;

  bindReportBar(()=>downloadCsv(`kas-${period}.csv`, [['Tanggal','Uraian','Kategori','Oleh','Masuk','Keluar','Saldo'],
    ...book.map(r=>[r.date,r.text,r.cat,r.who,r.inn||'',r.out||'',r.saldo]), ['','TOTAL','','',totalIn,totalOut,totalIn-totalOut]]));
}

function tabungan(panel){
  const f = forms.ef, rows = S.ef, total = sum(rows);
  const periods = [...new Set(rows.map(e=>e.ef_date.slice(0,7)))].sort();
  let running = 0;
  const recap = periods.map(p=>{
    const a = rows.filter(e=>e.ef_date.startsWith(p)).map(e=>Number(e.amount));
    const inn = a.filter(n=>n>0).reduce((x,y)=>x+y,0), out = -a.filter(n=>n<0).reduce((x,y)=>x+y,0);
    running += inn - out;
    return `<tr><td>${label(p)}</td>${num(inn)}${num(out)}${num(running)}</tr>`;
  }).join('');
  panel.innerHTML = `${title(f.id?'Edit Catatan Tabungan':'Setor / Tarik Tabungan')}<div class="card form-grid">
    ${field('Tanggal',`<input type="date" data-f="date" id="date" value="${esc(f.date||formDate())}">`)}
    ${field('Jenis',`<select data-f="type" id="type">${opts(['Setor','Tarik'],f.type)}</select>`)}
    ${field('Keterangan',`<input data-f="desc" id="desc" placeholder="Tabungan bulanan" value="${esc(f.desc)}">`)}
    ${field('Jumlah (Rp)',`<input type="number" data-f="amount" id="amount" min="0" value="${esc(f.amount)}">`)}
    <div class="actions"><button class="btn-primary" id="add">${f.id?'Simpan Perubahan':'+ Simpan'}</button>${f.id?'<button class="btn-primary" id="cancel">Batal</button>':''}</div></div>
    ${title('Rekap per Bulan')}${table(['Bulan','Setor','Tarik','Saldo Tabungan'], recap)}
    ${title('Riwayat Tabungan')}${table(['Tanggal','Keterangan','Oleh','Jumlah',''],
      rows.map(e=>`<tr><td>${esc(e.ef_date)}</td><td>${esc(e.description||(e.amount<0?'Tarik':'Setor'))}</td><td>${esc(e.by_user||'-')}</td>${num(e.amount)}<td style="white-space:nowrap"><button class="x" data-edit="${e.id}">✎ Edit</button> <button class="x" data-delef="${e.id}">✕</button></td></tr>`).join(''),
      `<tr><td colspan="3">Total Tabungan</td>${num(total)}<td></td></tr>`)}`;
  keep('ef');
  on('#add','click',async ()=>{
    const v = id => document.getElementById(id).value;
    let amount = Number(v('amount'))||0;
    if(amount<=0) return alert('Isi jumlah terlebih dahulu.');
    if(v('type')==='Tarik') amount = -amount;
    const draft = forms.ef, id = draft.id;
    const row = {ef_date:v('date')||formDate(), description:v('desc').trim(), amount};
    forms.ef = {};
    const ok = await save(id ? db.from('emergency_fund').update(row).eq('id',id) : db.from('emergency_fund').insert({...row, by_user:user}));
    if(!ok){ forms.ef = draft; render(); }
  });
  on('#cancel','click',()=>{ forms.ef = {}; render(); });
  on('[data-edit]','click',e=>{
    const r = rows.find(x=>String(x.id)===e.target.dataset.edit);
    forms.ef = {id:r.id, date:r.ef_date, type:r.amount<0?'Tarik':'Setor', desc:r.description||'', amount:Math.abs(r.amount)};
    render(); window.scrollTo({top:0,behavior:'smooth'});
  });
  on('[data-delef]','click',e=>confirm('Hapus catatan ini?') && save(db.from('emergency_fund').delete().eq('id',e.target.dataset.delef)));
}

// ---------- MULAI ----------
let timer = null;
async function init(){
  try{
    await refresh();
    const ch = db.channel('kas-keluarga-changes');
    ['income','categories','transactions','emergency_fund'].forEach(t=>
      ch.on('postgres_changes',{event:'*',schema:'public',table:t},()=>{ clearTimeout(timer); timer = setTimeout(refresh,250); }));
    ch.subscribe(s=>{ online = s==='SUBSCRIBED'; render(); });
  }catch(e){
    console.error(e);
    document.getElementById('app').innerHTML = `<div class="config-warning"><b>Gagal memuat data dari Supabase.</b><br>${esc(e.message)}<br>Cek config.js dan pastikan tabel sudah dibuat.</div>`;
  }
}
init();
