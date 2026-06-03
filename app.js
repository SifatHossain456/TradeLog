// ── Config ────────────────────────────────────────────────────
const STORAGE_KEY = 'tradelog_v1';

const COIN_IDS = {
  BTC:'bitcoin', ETH:'ethereum', SOL:'solana', BNB:'binancecoin',
  MATIC:'matic-network', AVAX:'avalanche-2', ARB:'arbitrum', OP:'optimism',
  LINK:'chainlink', UNI:'uniswap', AAVE:'aave', GMX:'gmx',
  DOGE:'dogecoin', PEPE:'pepe', WIF:'dogwifcoin', SUI:'sui',
  APT:'aptos', INJ:'injective-protocol', TIA:'celestia', JTO:'jito-governance-token',
};

const ASSET_COLORS = [
  '#5b6ef5','#00d084','#ff4757','#f59e0b','#22d3ee',
  '#a78bfa','#fb923c','#f472b6','#34d399','#60a5fa',
];

// ── State ─────────────────────────────────────────────────────
let trades      = [];
let livePrices  = {};
let sortKey     = 'entryDate';
let sortDir     = -1;
let filterAsset = '';
let filterDir   = '';
let filterStatus= '';
let searchQuery = '';
let deleteTargetId = null;

// Charts
let equityChart, winLossChart, monthlyChart, assetChart;

// ── Storage ───────────────────────────────────────────────────
function load()  { try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]'); } catch { return []; } }
function save()  { localStorage.setItem(STORAGE_KEY, JSON.stringify(trades)); }

// ── P&L Calc ──────────────────────────────────────────────────
function calcPnL(t) {
  const exit = t.status === 'open' ? (livePrices[t.asset.toUpperCase()] || null) : t.exitPrice;
  if (!exit || !t.entryPrice || !t.qty) return null;
  const raw = t.direction === 'long'
    ? (exit - t.entryPrice) * t.qty
    : (t.entryPrice - exit) * t.qty;
  return raw - (t.fees || 0);
}

function calcPnLPct(t) {
  const pnl = calcPnL(t);
  if (pnl === null) return null;
  const cost = t.entryPrice * t.qty;
  return cost ? (pnl / cost * 100) : 0;
}

// ── Stats ─────────────────────────────────────────────────────
function calcStats() {
  const closed = trades.filter(t => t.status === 'closed');
  const open   = trades.filter(t => t.status === 'open');

  const pnls    = closed.map(t => calcPnL(t)).filter(v => v !== null);
  const wins    = pnls.filter(v => v > 0);
  const losses  = pnls.filter(v => v < 0);
  const totalPnL = pnls.reduce((s,v) => s + v, 0);

  const openPnLs = open.map(t => calcPnL(t)).filter(v => v !== null);
  const unrealized = openPnLs.reduce((s,v) => s + v, 0);

  const winRate     = pnls.length ? (wins.length / pnls.length * 100) : 0;
  const avgWin      = wins.length  ? wins.reduce((s,v) => s+v, 0)  / wins.length  : 0;
  const avgLoss     = losses.length? losses.reduce((s,v) => s+v, 0) / losses.length : 0;
  const grossProfit = wins.reduce((s,v) => s+v, 0);
  const grossLoss   = Math.abs(losses.reduce((s,v) => s+v, 0));
  const profitFactor = grossLoss ? (grossProfit / grossLoss) : (grossProfit > 0 ? Infinity : 0);
  const totalFees   = trades.reduce((s,t) => s + (t.fees||0), 0);
  const bestTrade   = pnls.length ? Math.max(...pnls) : 0;
  const worstTrade  = pnls.length ? Math.min(...pnls) : 0;

  return { closed, open, pnls, wins, losses, totalPnL, unrealized, winRate,
           avgWin, avgLoss, profitFactor, totalFees, bestTrade, worstTrade };
}

// ── Format helpers ────────────────────────────────────────────
const fmt = n => new Intl.NumberFormat('en-US', { style:'currency', currency:'USD', maximumFractionDigits:2 }).format(n);
const fmtCompact = n => {
  const abs = Math.abs(n);
  const s = n < 0 ? '-' : '';
  if (abs >= 1e6) return s + '$' + (abs/1e6).toFixed(2) + 'M';
  if (abs >= 1e3) return s + '$' + (abs/1e3).toFixed(1) + 'K';
  return fmt(n);
};
const fmtDate  = d => d ? new Date(d).toLocaleDateString('en-US', { month:'short', day:'numeric', year:'2-digit' }) : '—';
const pnlClass = v => v === null ? '' : v > 0 ? 'pnl-positive' : v < 0 ? 'pnl-negative' : 'pnl-zero';
const pnlSign  = v => v > 0 ? '+' : '';

// ── Render stats cards ────────────────────────────────────────
function renderStats() {
  const s = calcStats();
  const netPnL = s.totalPnL + s.unrealized;

  const cards = [
    {
      label: 'Net P&L',
      value: fmtCompact(netPnL),
      cls: netPnL >= 0 ? 'green' : 'red',
      sub: s.unrealized !== 0 ? `${pnlSign(s.unrealized)}${fmtCompact(s.unrealized)} unrealized` : `${s.closed.length} closed trades`,
      accent: true,
    },
    {
      label: 'Win Rate',
      value: s.pnls.length ? s.winRate.toFixed(1) + '%' : '—',
      cls: s.winRate >= 50 ? 'green' : 'red',
      sub: `${s.wins.length}W / ${s.losses.length}L`,
    },
    {
      label: 'Profit Factor',
      value: s.profitFactor === Infinity ? '∞' : s.profitFactor.toFixed(2),
      cls: s.profitFactor >= 1 ? 'green' : 'red',
      sub: 'Gross profit / gross loss',
    },
    {
      label: 'Avg Win / Loss',
      value: s.avgWin ? fmtCompact(s.avgWin) : '—',
      cls: 'green',
      sub: s.avgLoss ? `Avg loss: ${fmtCompact(s.avgLoss)}` : 'No losses yet',
    },
    {
      label: 'Best Trade',
      value: s.pnls.length ? fmtCompact(s.bestTrade) : '—',
      cls: 'green',
      sub: 'Worst: ' + (s.pnls.length ? fmtCompact(s.worstTrade) : '—'),
    },
    {
      label: 'Open Positions',
      value: s.open.length,
      cls: s.open.length > 0 ? 'gold' : '',
      sub: `${trades.length} total · ${fmtCompact(s.totalFees)} fees`,
    },
  ];

  document.getElementById('statsGrid').innerHTML = cards.map(c => `
    <div class="stat-card ${c.accent ? 'accent' : ''}">
      <div class="stat-label">${c.label}</div>
      <div class="stat-value ${c.cls || ''}">${c.value}</div>
      <div class="stat-sub">${c.sub}</div>
    </div>`).join('');
}

// ── Charts ────────────────────────────────────────────────────
const chartDefaults = {
  plugins: { legend: { labels: { color:'#4d6a88', font:{ size:11, family:'Inter' }, boxWidth:10, padding:14 } } },
  scales: {
    x: { ticks:{ color:'#4d6a88', font:{size:10,family:'Inter'} }, grid:{ color:'#19304a' }, border:{display:false} },
    y: { ticks:{ color:'#4d6a88', font:{size:10,family:'Inter'} }, grid:{ color:'#19304a' }, border:{display:false} },
  },
};

function renderEquityChart() {
  const closed = trades.filter(t => t.status === 'closed' && t.exitDate)
    .sort((a,b) => new Date(a.exitDate) - new Date(b.exitDate));

  let cum = 0;
  const labels = [], data = [];
  closed.forEach(t => {
    const pnl = calcPnL(t);
    if (pnl === null) return;
    cum += pnl;
    labels.push(fmtDate(t.exitDate));
    data.push(parseFloat(cum.toFixed(2)));
  });

  const totalPnL = cum;
  const color = totalPnL >= 0 ? '#00d084' : '#ff4757';
  document.getElementById('equityTotal').textContent = (totalPnL >= 0 ? '+' : '') + fmtCompact(totalPnL);
  document.getElementById('equityTotal').style.color = color;

  if (equityChart) equityChart.destroy();
  const ctx = document.getElementById('equityChart').getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, 240);
  grad.addColorStop(0, totalPnL >= 0 ? 'rgba(0,208,132,.25)' : 'rgba(255,71,87,.25)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');

  equityChart = new Chart(ctx, {
    type: 'line',
    data: {
      labels: labels.length ? labels : [''],
      datasets: [{
        data: data.length ? data : [0],
        borderColor: color, borderWidth: 2,
        backgroundColor: grad, fill: true,
        tension: 0.3, pointRadius: data.length <= 20 ? 3 : 0,
        pointBackgroundColor: color,
      }]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: ctx => ' ' + fmt(ctx.parsed.y) } } },
      scales: {
        x: { ticks:{ color:'#4d6a88', font:{size:10}, maxTicksLimit:8 }, grid:{color:'#19304a'}, border:{display:false} },
        y: { ticks:{ color:'#4d6a88', font:{size:10}, callback: v => fmtCompact(v) }, grid:{color:'#19304a'}, border:{display:false} },
      }
    }
  });
}

function renderWinLossChart() {
  const s = calcStats();
  if (winLossChart) winLossChart.destroy();
  winLossChart = new Chart(document.getElementById('winLossChart'), {
    type: 'doughnut',
    data: {
      labels: ['Wins', 'Losses', 'Open'],
      datasets: [{ data: [s.wins.length, s.losses.length, s.open.length], backgroundColor: ['#00d084','#ff4757','#f59e0b'], borderWidth: 2, borderColor: '#0c1828', hoverOffset: 6 }]
    },
    options: {
      cutout: '60%', responsive: true, maintainAspectRatio: false,
      plugins: { legend: { position:'bottom', labels:{ color:'#4d6a88', font:{size:11,family:'Inter'}, boxWidth:10, padding:12 } } }
    }
  });
}

function renderMonthlyChart() {
  const closed = trades.filter(t => t.status === 'closed' && t.exitDate);

  // Build month range from earliest to latest trade (min 6 months)
  const months = {};
  if (closed.length) {
    const dates   = closed.map(t => new Date(t.exitDate));
    const minDate = new Date(Math.min(...dates));
    const maxDate = new Date(Math.max(...dates));
    // Ensure at least 6 months shown
    if ((maxDate - minDate) / (1000*60*60*24*30) < 6) {
      minDate.setMonth(maxDate.getMonth() - 5);
    }
    const cur = new Date(minDate.getFullYear(), minDate.getMonth(), 1);
    const end = new Date(maxDate.getFullYear(), maxDate.getMonth(), 1);
    while (cur <= end) {
      const k = cur.toLocaleDateString('en-US', { month:'short', year:'2-digit' });
      months[k] = 0;
      cur.setMonth(cur.getMonth() + 1);
    }
  } else {
    const now = new Date();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      months[d.toLocaleDateString('en-US', { month:'short', year:'2-digit' })] = 0;
    }
  }

  closed.forEach(t => {
    const pnl = calcPnL(t);
    if (pnl === null) return;
    const k = new Date(t.exitDate).toLocaleDateString('en-US', { month:'short', year:'2-digit' });
    if (months[k] !== undefined) months[k] += pnl;
  });
  const labels = Object.keys(months);
  const data   = Object.values(months).map(v => parseFloat(v.toFixed(2)));
  const colors = data.map(v => v >= 0 ? '#00d084' : '#ff4757');

  if (monthlyChart) monthlyChart.destroy();
  monthlyChart = new Chart(document.getElementById('monthlyChart'), {
    type: 'bar',
    data: { labels, datasets: [{ data, backgroundColor: colors, borderRadius: 6, borderSkipped: false }] },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend:{ display:false }, tooltip:{ callbacks:{ label: ctx => ' '+fmt(ctx.parsed.y) } } },
      scales: {
        x: { ticks:{color:'#4d6a88',font:{size:10}}, grid:{display:false}, border:{display:false} },
        y: { ticks:{color:'#4d6a88',font:{size:10},callback: v=>fmtCompact(v)}, grid:{color:'#19304a'}, border:{display:false} },
      }
    }
  });
}

function renderAssetChart() {
  const map = {};
  trades.forEach(t => {
    const pnl = calcPnL(t);
    if (pnl === null) return;
    map[t.asset.toUpperCase()] = (map[t.asset.toUpperCase()] || 0) + Math.abs(pnl);
  });
  const labels = Object.keys(map);
  const data   = Object.values(map).map(v => parseFloat(v.toFixed(2)));
  const colors = labels.map((_, i) => ASSET_COLORS[i % ASSET_COLORS.length]);

  if (assetChart) assetChart.destroy();
  assetChart = new Chart(document.getElementById('assetChart'), {
    type: 'doughnut',
    data: { labels, datasets: [{ data, backgroundColor: colors, borderWidth: 2, borderColor: '#0c1828', hoverOffset: 6 }] },
    options: {
      cutout: '55%', responsive: true, maintainAspectRatio: false,
      plugins: { legend:{ position:'bottom', labels:{ color:'#4d6a88',font:{size:11,family:'Inter'},boxWidth:10,padding:10 } } }
    }
  });
}

// ── Trade Table ───────────────────────────────────────────────
function getFilteredTrades() {
  return trades
    .filter(t => {
      if (filterAsset  && t.asset.toUpperCase() !== filterAsset) return false;
      if (filterDir    && t.direction !== filterDir) return false;
      if (filterStatus && t.status   !== filterStatus) return false;
      if (searchQuery  && !t.notes?.toLowerCase().includes(searchQuery.toLowerCase()) &&
                          !t.asset?.toLowerCase().includes(searchQuery.toLowerCase()) &&
                          !t.exchange?.toLowerCase().includes(searchQuery.toLowerCase())) return false;
      return true;
    })
    .sort((a, b) => {
      let va = a[sortKey], vb = b[sortKey];
      if (sortKey === 'pnl') { va = calcPnL(a) ?? -Infinity; vb = calcPnL(b) ?? -Infinity; }
      if (typeof va === 'string') return va.localeCompare(vb) * sortDir;
      return ((va ?? 0) - (vb ?? 0)) * sortDir;
    });
}

function renderTable() {
  const filtered = getFilteredTrades();
  const tbody = document.getElementById('tradeBody');
  const empty = document.getElementById('emptyState');
  document.getElementById('tradeCount').textContent = `${filtered.length} trade${filtered.length !== 1 ? 's' : ''}`;

  if (!filtered.length) {
    tbody.innerHTML = '';
    empty.classList.add('show');
    return;
  }
  empty.classList.remove('show');

  tbody.innerHTML = filtered.map(t => {
    const pnl     = calcPnL(t);
    const pnlPct  = calcPnLPct(t);
    const isOpen  = t.status === 'open';
    const exitDisplay = isOpen
      ? (livePrices[t.asset.toUpperCase()] ? fmt(livePrices[t.asset.toUpperCase()]) + ' <span style="font-size:9px;color:var(--green)">LIVE</span>' : '—')
      : (t.exitPrice ? fmt(t.exitPrice) : '—');

    return `
    <tr>
      <td>${fmtDate(t.entryDate)}</td>
      <td><span class="asset-cell">${escHtml(t.asset.toUpperCase())}</span></td>
      <td><span class="badge ${t.direction}">${t.direction}</span></td>
      <td>${fmt(t.entryPrice)}</td>
      <td>${exitDisplay}</td>
      <td>${t.qty}</td>
      <td class="${pnlClass(pnl)}">${pnl !== null ? pnlSign(pnl) + fmt(pnl) : '—'}</td>
      <td class="${pnlClass(pnlPct)}">${pnlPct !== null ? pnlSign(pnlPct) + pnlPct.toFixed(2) + '%' : '—'}</td>
      <td class="pnl-zero">${t.fees ? fmt(t.fees) : '—'}</td>
      <td style="color:var(--muted)">${escHtml(t.exchange || '—')}</td>
      <td><span class="badge ${t.status}">${t.status}</span></td>
      <td>
        <div class="action-btns">
          <button class="action-btn" onclick="openEdit('${t.id}')" title="Edit">
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
          </button>
          <button class="action-btn del" onclick="confirmDelete('${t.id}')" title="Delete">
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/></svg>
          </button>
        </div>
      </td>
    </tr>`;
  }).join('');
}

function escHtml(s) {
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}

// ── Filter dropdown population ────────────────────────────────
function populateFilters() {
  const sel = document.getElementById('filterAsset');
  const current = sel.value;
  const assets = [...new Set(trades.map(t => t.asset.toUpperCase()))].sort();
  sel.innerHTML = '<option value="">All Assets</option>' +
    assets.map(a => `<option value="${a}" ${a === current ? 'selected' : ''}>${a}</option>`).join('');
}

// ── Live prices ───────────────────────────────────────────────
async function fetchLivePrices() {
  const openAssets = [...new Set(trades.filter(t => t.status === 'open').map(t => t.asset.toUpperCase()))];
  const ids = openAssets.map(a => COIN_IDS[a]).filter(Boolean);
  if (!ids.length) return;
  try {
    const r = await fetch(`https://api.coingecko.com/api/v3/simple/price?ids=${ids.join(',')}&vs_currencies=usd`);
    const data = await r.json();
    openAssets.forEach(sym => {
      const id = COIN_IDS[sym];
      if (id && data[id]) livePrices[sym] = data[id].usd;
    });
    renderAll();
  } catch(e) { /* silent */ }
}

// ── Full render ───────────────────────────────────────────────
function renderAll() {
  renderStats();
  renderEquityChart();
  renderWinLossChart();
  renderMonthlyChart();
  renderAssetChart();
  renderTable();
  populateFilters();
}

// ── Modal ─────────────────────────────────────────────────────
const modal    = document.getElementById('tradeModal');
const form     = document.getElementById('tradeForm');
let   editingId = null;

function openModal(trade) {
  editingId = trade?.id || null;
  document.getElementById('modalTitle').textContent = trade ? 'Edit Trade' : 'New Trade';
  document.getElementById('saveBtn').textContent    = trade ? 'Save Changes' : 'Add Trade';
  document.getElementById('editId').value = editingId || '';

  // Set form values
  document.getElementById('fAsset').value     = trade?.asset      || '';
  document.getElementById('fEntry').value     = trade?.entryPrice || '';
  document.getElementById('fExit').value      = trade?.exitPrice  || '';
  document.getElementById('fQty').value       = trade?.qty        || '';
  document.getElementById('fFees').value      = trade?.fees ?? 0;
  document.getElementById('fEntryDate').value = trade?.entryDate  || today();
  document.getElementById('fExitDate').value  = trade?.exitDate   || '';
  document.getElementById('fExchange').value  = trade?.exchange   || '';
  document.getElementById('fNotes').value     = trade?.notes      || '';

  setDir(trade?.direction || 'long');
  setStatus(trade?.status || 'closed');
  updatePnLPreview();
  modal.classList.add('open');
  document.getElementById('fAsset').focus();
}

function closeModal() {
  modal.classList.remove('open');
  form.reset();
  document.getElementById('pnlPreview').style.display = 'none';
}

function setDir(dir) {
  document.getElementById('fDirection').value = dir;
  document.querySelectorAll('.dir-btn[data-dir]').forEach(b => b.classList.toggle('active', b.dataset.dir === dir));
}

function setStatus(st) {
  document.getElementById('fStatus').value = st;
  document.querySelectorAll('.dir-btn[data-status]').forEach(b => b.classList.toggle('active', b.dataset.status === st));
  const isOpen = st === 'open';
  document.getElementById('exitGroup').style.opacity    = isOpen ? '.5' : '1';
  document.getElementById('exitDateGroup').style.opacity = isOpen ? '.5' : '1';
}

function updatePnLPreview() {
  const entry = parseFloat(document.getElementById('fEntry').value);
  const exit  = parseFloat(document.getElementById('fExit').value);
  const qty   = parseFloat(document.getElementById('fQty').value);
  const fees  = parseFloat(document.getElementById('fFees').value) || 0;
  const dir   = document.getElementById('fDirection').value;
  const prev  = document.getElementById('pnlPreview');
  const prevVal = document.getElementById('pnlPreviewVal');

  if (entry && exit && qty) {
    const pnl = dir === 'long' ? (exit - entry) * qty - fees : (entry - exit) * qty - fees;
    prev.style.display = 'flex';
    prevVal.textContent = (pnl >= 0 ? '+' : '') + fmt(pnl);
    prevVal.style.color = pnl >= 0 ? 'var(--green)' : 'var(--red)';
  } else {
    prev.style.display = 'none';
  }
}

document.querySelectorAll('.dir-btn[data-dir]').forEach(b => b.addEventListener('click', () => setDir(b.dataset.dir)));
document.querySelectorAll('.dir-btn[data-status]').forEach(b => b.addEventListener('click', () => setStatus(b.dataset.status)));
['fEntry','fExit','fQty','fFees'].forEach(id => document.getElementById(id).addEventListener('input', updatePnLPreview));

form.addEventListener('submit', e => {
  e.preventDefault();
  const t = {
    id:         editingId || genId(),
    asset:      document.getElementById('fAsset').value.trim().toUpperCase(),
    direction:  document.getElementById('fDirection').value,
    status:     document.getElementById('fStatus').value,
    entryPrice: parseFloat(document.getElementById('fEntry').value),
    exitPrice:  parseFloat(document.getElementById('fExit').value) || null,
    qty:        parseFloat(document.getElementById('fQty').value),
    fees:       parseFloat(document.getElementById('fFees').value) || 0,
    entryDate:  document.getElementById('fEntryDate').value,
    exitDate:   document.getElementById('fExitDate').value || null,
    exchange:   document.getElementById('fExchange').value.trim(),
    notes:      document.getElementById('fNotes').value.trim(),
  };
  if (t.status === 'open') { t.exitPrice = null; t.exitDate = null; }

  if (editingId) {
    const idx = trades.findIndex(x => x.id === editingId);
    if (idx !== -1) trades[idx] = t;
  } else {
    trades.unshift(t);
  }
  save();
  closeModal();
  fetchLivePrices().then(renderAll);
  renderAll();
});

// ── Delete ────────────────────────────────────────────────────
function confirmDelete(id) {
  deleteTargetId = id;
  document.getElementById('deleteModal').classList.add('open');
}

document.getElementById('deleteConfirmBtn').addEventListener('click', () => {
  if (deleteTargetId) {
    trades = trades.filter(t => t.id !== deleteTargetId);
    save();
    renderAll();
    deleteTargetId = null;
  }
  document.getElementById('deleteModal').classList.remove('open');
});
document.getElementById('deleteCancelBtn').addEventListener('click', () => {
  document.getElementById('deleteModal').classList.remove('open');
});

function openEdit(id) {
  const t = trades.find(x => x.id === id);
  if (t) openModal(t);
}

// ── Sort ──────────────────────────────────────────────────────
document.querySelectorAll('th[data-sort]').forEach(th => {
  th.addEventListener('click', () => {
    if (sortKey === th.dataset.sort) { sortDir *= -1; }
    else { sortKey = th.dataset.sort; sortDir = -1; }
    renderTable();
  });
});

// ── Filters ───────────────────────────────────────────────────
document.getElementById('filterAsset').addEventListener('change', e => { filterAsset = e.target.value; renderTable(); });
document.getElementById('filterDir').addEventListener('change',   e => { filterDir   = e.target.value; renderTable(); });
document.getElementById('filterStatus').addEventListener('change',e => { filterStatus= e.target.value; renderTable(); });
document.getElementById('searchInput').addEventListener('input',  e => { searchQuery = e.target.value; renderTable(); });

// ── Header buttons ────────────────────────────────────────────
document.getElementById('addTradeBtn').addEventListener('click', () => openModal(null));
document.getElementById('modalClose').addEventListener('click',  closeModal);
document.getElementById('cancelBtn').addEventListener('click',   closeModal);
document.getElementById('tradeModal').addEventListener('click', e => { if (e.target === modal) closeModal(); });

document.getElementById('exportBtn').addEventListener('click', exportCSV);

document.getElementById('demoBtn').addEventListener('click', () => {
  if (trades.length && !confirm('Load demo data? This replaces current trades.')) return;
  trades = generateDemoTrades();
  save();
  renderAll();
  fetchLivePrices();
  showToast('Demo data loaded!');
});

// ── Export CSV ────────────────────────────────────────────────
function exportCSV() {
  const headers = ['Date','Asset','Direction','Entry','Exit','Qty','P&L','P&L%','Fees','Exchange','Status','Notes'];
  const rows = trades.map(t => {
    const pnl = calcPnL(t);
    const pct = calcPnLPct(t);
    return [
      t.entryDate, t.asset, t.direction,
      t.entryPrice, t.exitPrice || '', t.qty,
      pnl !== null ? pnl.toFixed(2) : '',
      pct !== null ? pct.toFixed(2) + '%' : '',
      t.fees, t.exchange || '', t.status,
      '"' + (t.notes || '').replace(/"/g, '""') + '"'
    ].join(',');
  });
  const csv  = [headers.join(','), ...rows].join('\n');
  const blob = new Blob([csv], { type: 'text/csv' });
  const a    = document.createElement('a');
  a.href     = URL.createObjectURL(blob);
  a.download = 'tradelog-' + Date.now() + '.csv';
  a.click();
  showToast('CSV exported!');
}

// ── Toast ─────────────────────────────────────────────────────
let toastTimer;
function showToast(msg) {
  let t = document.getElementById('__toast');
  if (!t) {
    t = document.createElement('div');
    t.id = '__toast';
    t.style.cssText = 'position:fixed;bottom:24px;right:24px;background:#112035;color:#e4eef8;border:1px solid #19304a;padding:10px 18px;border-radius:10px;font-size:12px;font-weight:600;z-index:9999;transition:all .3s;pointer-events:none;opacity:0;transform:translateY(8px)';
    document.body.appendChild(t);
  }
  t.textContent = msg;
  t.style.opacity = '1'; t.style.transform = 'translateY(0)';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.style.opacity='0'; t.style.transform='translateY(8px)'; }, 2400);
}

// ── Helpers ───────────────────────────────────────────────────
function genId() { return Math.random().toString(36).slice(2) + Date.now().toString(36); }
function today() { return new Date().toISOString().slice(0, 10); }

// ── Demo data ─────────────────────────────────────────────────
function generateDemoTrades() {
  return [
    { id:'d1',  asset:'BTC',   direction:'long',  status:'closed', entryPrice:42000, exitPrice:48500,  qty:0.5,  fees:45,  entryDate:'2024-01-10', exitDate:'2024-01-28', exchange:'Binance',    notes:'Breakout above resistance' },
    { id:'d2',  asset:'ETH',   direction:'long',  status:'closed', entryPrice:2200,  exitPrice:2680,   qty:3,    fees:22,  entryDate:'2024-01-18', exitDate:'2024-02-06', exchange:'Coinbase',   notes:'ETH/BTC ratio play' },
    { id:'d3',  asset:'SOL',   direction:'short', status:'closed', entryPrice:108,   exitPrice:91,     qty:25,   fees:15,  entryDate:'2024-02-01', exitDate:'2024-02-12', exchange:'Bybit',      notes:'Rejected at key resistance' },
    { id:'d4',  asset:'BTC',   direction:'long',  status:'closed', entryPrice:45000, exitPrice:41200,  qty:0.3,  fees:40,  entryDate:'2024-02-14', exitDate:'2024-02-20', exchange:'Binance',    notes:'Stop loss hit, wrong entry' },
    { id:'d5',  asset:'ARB',   direction:'long',  status:'closed', entryPrice:1.82,  exitPrice:2.35,   qty:2000, fees:8,   entryDate:'2024-02-20', exitDate:'2024-03-01', exchange:'Binance',    notes:'L2 narrative, good momentum' },
    { id:'d6',  asset:'AVAX',  direction:'long',  status:'closed', entryPrice:34,    exitPrice:42,     qty:80,   fees:18,  entryDate:'2024-02-25', exitDate:'2024-03-08', exchange:'OKX',        notes:'Support bounce + volume' },
    { id:'d7',  asset:'LINK',  direction:'short', status:'closed', entryPrice:18,    exitPrice:20.5,   qty:200,  fees:12,  entryDate:'2024-03-05', exitDate:'2024-03-10', exchange:'Bybit',      notes:'Misjudged momentum, loss' },
    { id:'d8',  asset:'ETH',   direction:'long',  status:'closed', entryPrice:3200,  exitPrice:3950,   qty:2,    fees:30,  entryDate:'2024-03-10', exitDate:'2024-03-22', exchange:'Coinbase',   notes:'ETH pre-ETF run' },
    { id:'d9',  asset:'BTC',   direction:'long',  status:'closed', entryPrice:63000, exitPrice:71000,  qty:0.2,  fees:55,  entryDate:'2024-03-18', exitDate:'2024-03-28', exchange:'Binance',    notes:'ATH breakout trade' },
    { id:'d10', asset:'SOL',   direction:'long',  status:'closed', entryPrice:160,   exitPrice:195,    qty:30,   fees:20,  entryDate:'2024-03-20', exitDate:'2024-04-02', exchange:'OKX',        notes:'SOL ecosystem strength' },
    { id:'d11', asset:'OP',    direction:'long',  status:'closed', entryPrice:3.1,   exitPrice:4.2,    qty:800,  fees:10,  entryDate:'2024-03-28', exitDate:'2024-04-10', exchange:'Binance',    notes:'L2 season, Optimism upgrade' },
    { id:'d12', asset:'BTC',   direction:'short', status:'closed', entryPrice:70000, exitPrice:66000,  qty:0.15, fees:45,  entryDate:'2024-04-12', exitDate:'2024-04-18', exchange:'Bybit',      notes:'Halving sell the news' },
    { id:'d13', asset:'ETH',   direction:'long',  status:'closed', entryPrice:2900,  exitPrice:3100,   qty:2.5,  fees:28,  entryDate:'2024-04-20', exitDate:'2024-05-01', exchange:'Coinbase',   notes:'Dip buy after correction' },
    { id:'d14', asset:'WIF',   direction:'long',  status:'closed', entryPrice:2.2,   exitPrice:3.8,    qty:1000, fees:14,  entryDate:'2024-04-28', exitDate:'2024-05-10', exchange:'Binance',    notes:'Memecoin season' },
    { id:'d15', asset:'PEPE',  direction:'long',  status:'closed', entryPrice:0.0000088, exitPrice:0.0000062, qty:50000000, fees:20, entryDate:'2024-05-05', exitDate:'2024-05-12', exchange:'OKX', notes:'Exited early, painful' },
    { id:'d16', asset:'BTC',   direction:'long',  status:'open',   entryPrice:68000, exitPrice:null,   qty:0.25, fees:50,  entryDate:'2024-05-15', exitDate:null,         exchange:'Binance',    notes:'Holding for new ATH' },
    { id:'d17', asset:'ETH',   direction:'long',  status:'open',   entryPrice:3600,  exitPrice:null,   qty:1.5,  fees:25,  entryDate:'2024-05-20', exitDate:null,         exchange:'Coinbase',   notes:'ETF approval catalyst' },
    { id:'d18', asset:'SOL',   direction:'long',  status:'open',   entryPrice:155,   exitPrice:null,   qty:20,   fees:15,  entryDate:'2024-05-22', exitDate:null,         exchange:'Bybit',      notes:'Ecosystem growth' },
  ];
}

// ── Init ──────────────────────────────────────────────────────
trades = load();
renderAll();
fetchLivePrices();
setInterval(fetchLivePrices, 60000);
