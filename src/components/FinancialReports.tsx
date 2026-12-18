import React, { useMemo, useState } from 'react';
import { FinancialTransaction, HonorariumContract, HonorariumPaymentRecord, Client, CaseFolder, User } from '../types';
import { withEffectiveStatus } from '../services/businessRules';
import { paidAmountInPeriod, paidAmountAllTime, transactionOutstandingAmount } from '../services/financialReportRules';
import { competenceMonthlyRows } from '../services/financialCompetence';
import { BarChart3, CalendarDays, Download, Printer, TrendingDown, TrendingUp, Wallet, FileText, AlertTriangle, Lock } from 'lucide-react';

interface FinancialReportsProps {
  transactions: FinancialTransaction[];
  contracts: HonorariumContract[];
  clients: Client[];
  cases: CaseFolder[];
  currentUser: User;
}

const money = (value: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value || 0);
const dateLabel = (value?: string) => value ? new Date(`${value.slice(0, 10)}T12:00:00`).toLocaleDateString('pt-BR') : '—';
const monthKey = (value?: string) => value?.slice(0, 7) || '';
const localDateISO = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const remaining = transactionOutstandingAmount;

export default function FinancialReports({ transactions, contracts, clients, cases, currentUser }: FinancialReportsProps) {
  const today = new Date();
  const [fromDate, setFromDate] = useState(`${today.getFullYear()}-01-01`);
  const [toDate, setToDate] = useState(localDateISO(today));
  const [clientFilter, setClientFilter] = useState('todos');
  const [caseFilter, setCaseFilter] = useState('todos');
  const [activeReport, setActiveReport] = useState<'geral' | 'clientes' | 'casos' | 'contratos'>('geral');
  const [contractStatusFilter, setContractStatusFilter] = useState('todos');

  // Contratos guardam cada recebimento parcial com sua própria data. Usamos esse
  // histórico para não atribuir todo o valor recebido à data do último pagamento.
  const paymentHistoryByTransaction = useMemo(() => {
    const map = new Map<string, HonorariumPaymentRecord[]>();
    contracts.forEach(contract => contract.installments.forEach(installment => {
      if (installment.paymentHistory?.length) map.set(installment.transactionId, installment.paymentHistory);
    }));
    return map;
  }, [contracts]);
  const paidInPeriod = (transaction: FinancialTransaction) => {
    const history = paymentHistoryByTransaction.get(transaction.id);
    return paidAmountInPeriod(transaction, history, fromDate, toDate);
  };
  const paidAllTime = (transaction: FinancialTransaction) => {
    const history = paymentHistoryByTransaction.get(transaction.id);
    return paidAmountAllTime(transaction, history);
  };

  const scopedTransactions = useMemo(() => transactions.map(withEffectiveStatus).filter(t => {
    if (t.status === 'Cancelado') return false;
    if (clientFilter !== 'todos' && t.clientId !== clientFilter) return false;
    if (caseFilter !== 'todos' && t.caseId !== caseFilter) return false;
    // Para caixa realizado, usa a data de cada recebimento; para saldo em aberto, o vencimento.
    const hasPaidInPeriod = paidInPeriod(t) > 0;
    const hasOpenInPeriod = remaining(t) > 0 && t.dueDate.slice(0, 10) >= fromDate && t.dueDate.slice(0, 10) <= toDate;
    return hasPaidInPeriod || hasOpenInPeriod;
  }), [transactions, fromDate, toDate, clientFilter, caseFilter, paymentHistoryByTransaction]);

  const metrics = useMemo(() => {
    const active = scopedTransactions.filter(t => t.status !== 'Cancelado');
    const revenues = active.filter(t => t.type === 'receita');
    const expenses = active.filter(t => t.type === 'despesa');
    const received = revenues.reduce((sum, t) => sum + paidInPeriod(t), 0);
    const spent = expenses.reduce((sum, t) => sum + paidInPeriod(t), 0);
    const receivable = revenues.reduce((sum, t) => sum + remaining(t), 0);
    const payable = expenses.reduce((sum, t) => sum + remaining(t), 0);
    const overdue = revenues.filter(t => t.status === 'Vencido').reduce((sum, t) => sum + remaining(t), 0);
    return { received, spent, balance: received - spent, receivable, payable, overdue };
  }, [scopedTransactions]);

  const contractRows = useMemo(() => contracts
    .filter(c => clientFilter === 'todos' || c.clientId === clientFilter)
    .filter(c => caseFilter === 'todos' || c.caseId === caseFilter)
    .filter(c => c.signedDate >= fromDate && c.signedDate <= toDate)
    .map(c => {
      const installmentIds = new Set(c.installments.map(i => i.transactionId));
      const linked = transactions.filter(t => installmentIds.has(t.id));
      const received = linked.reduce((sum, t) => sum + paidAllTime(t), 0);
      const outstanding = linked.reduce((sum, t) => sum + remaining(t), 0);
      const overdue = linked.map(withEffectiveStatus).filter(t => t.status === 'Vencido').reduce((sum, t) => sum + remaining(t), 0);
      return { contract: c, received, outstanding, overdue, client: clients.find(cl => cl.id === c.clientId)?.name || 'Cliente não localizado', caseTitle: cases.find(cs => cs.id === c.caseId)?.title || '—' };
    }).filter(row => contractStatusFilter === 'todos' || (contractStatusFilter === 'Inadimplente' ? row.overdue > 0 : row.contract.status === contractStatusFilter)), [contracts, transactions, clients, cases, fromDate, toDate, clientFilter, caseFilter, contractStatusFilter]);

  const groupedRows = useMemo(() => {
    const groups = new Map<string, { name: string; received: number; spent: number; receivable: number; payable: number; count: number }>();
    scopedTransactions.forEach(t => {
      const key = activeReport === 'casos' ? (t.caseId || 'sem-caso') : (t.clientId || 'sem-cliente');
      const name = activeReport === 'casos'
        ? (cases.find(c => c.id === t.caseId)?.title || 'Sem caso vinculado')
        : (clients.find(c => c.id === t.clientId)?.name || 'Sem cliente vinculado');
      const row = groups.get(key) || { name, received: 0, spent: 0, receivable: 0, payable: 0, count: 0 };
      if (t.type === 'receita') { row.received += paidInPeriod(t); row.receivable += remaining(t); }
      else { row.spent += paidInPeriod(t); row.payable += remaining(t); }
      row.count += 1;
      groups.set(key, row);
    });
    return [...groups.values()].sort((a, b) => (b.received + b.spent + b.receivable + b.payable) - (a.received + a.spent + a.receivable + a.payable));
  }, [scopedTransactions, activeReport, cases, clients]);

  const monthlyRows = useMemo(() => {
    const map = new Map<string, { month: string; received: number; spent: number }>();
    scopedTransactions.forEach(t => {
      const history = paymentHistoryByTransaction.get(t.id);
      const payments = history?.length
        ? history.filter(item => item.date >= fromDate && item.date <= toDate)
        : (() => { const date = t.paymentDate || (t.status === 'Pago' ? t.dueDate : ''); const amount = paidInPeriod(t); return date && amount > 0 ? [{ date, amount }] : []; })();
      payments.forEach(payment => {
        const key = monthKey(payment.date);
        const row = map.get(key) || { month: key, received: 0, spent: 0 };
        if (t.type === 'receita') row.received += payment.amount; else row.spent += payment.amount;
        map.set(key, row);
      });
    });
    return [...map.values()].sort((a, b) => a.month.localeCompare(b.month));
  }, [scopedTransactions, paymentHistoryByTransaction, fromDate, toDate]);

  // Resultado por competência (regime de competência): valor lançado, agrupado pelo mês de competência
  const competenceRows = useMemo(
    () => competenceMonthlyRows(transactions, fromDate, toDate),
    [transactions, fromDate, toDate]
  );

  const forecastRows = useMemo(() => {
    const start = localDateISO(today);
    const horizon = new Date(today);
    horizon.setDate(horizon.getDate() + 90);
    const end = localDateISO(horizon);
    return transactions.map(withEffectiveStatus).filter(t => {
      if (t.status === 'Cancelado' || remaining(t) <= 0 || t.dueDate < start || t.dueDate > end) return false;
      if (clientFilter !== 'todos' && t.clientId !== clientFilter) return false;
      if (caseFilter !== 'todos' && t.caseId !== caseFilter) return false;
      return true;
    }).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  }, [transactions, clientFilter, caseFilter]);

  const exportCsv = () => {
    const rows = [
      ['Tipo', 'Descrição', 'Cliente', 'Caso', 'Vencimento', 'Pagamento', 'Valor', 'Recebido/Pago', 'Saldo', 'Situação'],
      ...scopedTransactions.map(t => [t.type, t.description, clients.find(c => c.id === t.clientId)?.name || '', cases.find(c => c.id === t.caseId)?.title || '', t.dueDate, t.paymentDate || '', t.value.toFixed(2), paidInPeriod(t).toFixed(2), remaining(t).toFixed(2), t.status])
    ];
    const csv = '\uFEFF' + rows.map(row => row.map(value => `"${String(value ?? '').replace(/"/g, '""')}"`).join(';')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const link = document.createElement('a'); link.href = url; link.download = `lexflow-relatorio-financeiro-${fromDate}-${toDate}.csv`; link.click(); URL.revokeObjectURL(url);
  };


  const tabs = [{ id: 'geral', label: 'Visão geral' }, { id: 'clientes', label: 'Por cliente' }, { id: 'casos', label: 'Por caso' }, { id: 'contratos', label: 'Contratos' }] as const;
  return <div className="space-y-6 text-left">
    <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
      <div><h2 className="text-xl font-bold text-slate-950">Relatórios Financeiros</h2><p className="text-xs text-slate-500">Recebimentos, despesas, valores em aberto e honorários contratados.</p></div>
      <div className="flex gap-2 print:hidden"><button onClick={() => window.print()} className="px-3 py-2 rounded-lg border border-slate-200 text-xs font-bold flex items-center gap-2"><Printer size={14}/> Imprimir</button>{<button onClick={exportCsv} className="px-3 py-2 rounded-lg bg-slate-900 text-white text-xs font-bold flex items-center gap-2"><Download size={14}/> Exportar CSV</button>}</div>
    </div>

    <section className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 print:hidden">
      <label className="text-xs font-semibold text-slate-600">Data inicial<input type="date" value={fromDate} max={toDate} onChange={e => setFromDate(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 p-2 text-sm"/></label>
      <label className="text-xs font-semibold text-slate-600">Data final<input type="date" value={toDate} min={fromDate} onChange={e => setToDate(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 p-2 text-sm"/></label>
      <label className="text-xs font-semibold text-slate-600">Cliente<select value={clientFilter} onChange={e => { setClientFilter(e.target.value); setCaseFilter('todos'); }} className="mt-1 w-full rounded-lg border border-slate-200 p-2 text-sm"><option value="todos">Todos os clientes</option>{clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      <label className="text-xs font-semibold text-slate-600">Caso<select value={caseFilter} onChange={e => setCaseFilter(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 p-2 text-sm"><option value="todos">Todos os casos</option>{cases.filter(c => clientFilter === 'todos' || c.clientId === clientFilter).map(c => <option key={c.id} value={c.id}>{c.title}</option>)}</select></label>
    </section>

    <div className="flex gap-1 border-b border-slate-200 overflow-x-auto print:hidden">{tabs.map(tab => <button key={tab.id} onClick={() => setActiveReport(tab.id)} className={`px-4 py-2.5 text-xs font-bold whitespace-nowrap border-b-2 ${activeReport === tab.id ? 'border-blue-600 text-blue-700' : 'border-transparent text-slate-500'}`}>{tab.label}</button>)}</div>

    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
      <Metric icon={<TrendingUp size={18}/>} label="Recebido no período" value={money(metrics.received)} tone="green"/>
      <Metric icon={<TrendingDown size={18}/>} label="Despesas pagas" value={money(metrics.spent)} tone="red"/>
      <Metric icon={<Wallet size={18}/>} label="Resultado de caixa" value={money(metrics.balance)} tone={metrics.balance >= 0 ? 'blue' : 'red'}/>
      <Metric icon={<FileText size={18}/>} label="A receber" value={money(metrics.receivable)} tone="amber"/>
      <Metric icon={<CalendarDays size={18}/>} label="A pagar" value={money(metrics.payable)} tone="amber"/>
      <Metric icon={<AlertTriangle size={18}/>} label="Receitas vencidas" value={money(metrics.overdue)} tone="red"/>
    </div>

    {activeReport === 'geral' && <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
      <section className="bg-white border border-slate-200 rounded-xl p-5"><h3 className="font-bold text-sm text-slate-900 flex items-center gap-2"><BarChart3 size={16}/> Resultado mensal</h3><p className="text-xs text-slate-500 mt-1">Valores efetivamente recebidos e pagos, agrupados pela data de pagamento.</p>{monthlyRows.length === 0 ? <Empty/> : <div className="mt-4 space-y-3">{monthlyRows.map(row => <div key={row.month}><div className="flex justify-between text-xs mb-1"><b>{new Date(`${row.month}-15T12:00:00`).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}</b><span className="text-slate-500">{money(row.received - row.spent)}</span></div><div className="flex h-2 rounded-full overflow-hidden bg-slate-100"><div className="bg-emerald-500" style={{ width: `${Math.max(0, row.received / Math.max(row.received, row.spent, 1) * 100)}%` }}/><div className="bg-rose-400" style={{ width: `${Math.max(0, row.spent / Math.max(row.received, row.spent, 1) * 100)}%` }}/></div><div className="flex justify-between text-[10px] text-slate-500 mt-1"><span>Recebido: {money(row.received)}</span><span>Pago: {money(row.spent)}</span></div></div>)}</div>}</section>
      <section className="bg-white border border-slate-200 rounded-xl p-5" data-testid="resultado-competencia"><h3 className="font-bold text-sm text-slate-900">Resultado por competência</h3><p className="text-xs text-slate-500 mt-1">Valores lançados, agrupados pelo mês de competência (não dependem de quando foram pagos). Lançamentos cancelados ficam de fora.</p>{competenceRows.length === 0 ? <Empty/> : <div className="mt-4 overflow-x-auto"><table className="w-full text-xs"><thead><tr className="text-left text-slate-400 uppercase text-[10px]"><th className="py-1.5 pr-3">Mês</th><th className="py-1.5 pr-3 text-right">Receitas</th><th className="py-1.5 pr-3 text-right">Despesas</th><th className="py-1.5 text-right">Resultado</th></tr></thead><tbody>{competenceRows.map(row => <tr key={row.month} className="border-t border-slate-100"><td className="py-1.5 pr-3 font-semibold first-letter:uppercase">{new Date(`${row.month}-15T12:00:00`).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}</td><td className="py-1.5 pr-3 text-right text-emerald-700">{money(row.revenue)}</td><td className="py-1.5 pr-3 text-right text-rose-600">{money(row.expense)}</td><td className={`py-1.5 text-right font-bold ${row.result >= 0 ? 'text-slate-900' : 'text-rose-600'}`}>{money(row.result)}</td></tr>)}</tbody></table></div>}</section>
      <section className="bg-white border border-slate-200 rounded-xl p-5"><h3 className="font-bold text-sm text-slate-900">Previsão de recebimentos — próximos 90 dias</h3><p className="text-xs text-slate-500 mt-1">Parcelas e receitas ainda abertas com vencimento nos próximos 90 dias.</p>{forecastRows.filter(t => t.type === 'receita').length === 0 ? <Empty/> : <div className="mt-3 divide-y divide-slate-100">{forecastRows.filter(t => t.type === 'receita').slice(0, 12).map(t => <div key={t.id} className="py-2 flex items-center justify-between gap-3"><div className="min-w-0"><p className="text-xs font-semibold text-slate-800 truncate">{t.description}</p><p className="text-[10px] text-slate-500">{dateLabel(t.dueDate)} · {clients.find(c => c.id === t.clientId)?.name || 'Sem cliente'}</p></div><b className="text-xs text-slate-800 whitespace-nowrap">{money(remaining(t))}</b></div>)}</div>}</section>
    </div>}

    {(activeReport === 'clientes' || activeReport === 'casos') && <section className="bg-white border border-slate-200 rounded-xl overflow-hidden"><div className="p-5 border-b border-slate-100"><h3 className="font-bold text-sm">Resumo {activeReport === 'clientes' ? 'por cliente' : 'por caso'}</h3><p className="text-xs text-slate-500 mt-1">Totais calculados a partir dos lançamentos financeiros no período selecionado.</p></div>{groupedRows.length === 0 ? <Empty/> : <div className="overflow-x-auto"><table className="w-full text-xs"><thead className="bg-slate-50 text-slate-500"><tr><th className="text-left p-3">{activeReport === 'clientes' ? 'Cliente' : 'Caso'}</th><th className="text-right p-3">Recebido</th><th className="text-right p-3">Despesas pagas</th><th className="text-right p-3">A receber</th><th className="text-right p-3">A pagar</th><th className="text-right p-3">Resultado</th></tr></thead><tbody>{groupedRows.map((row, i) => <tr key={`${row.name}-${i}`} className="border-t border-slate-100"><td className="p-3 font-semibold text-slate-800">{row.name}</td><td className="p-3 text-right text-emerald-700">{money(row.received)}</td><td className="p-3 text-right text-rose-700">{money(row.spent)}</td><td className="p-3 text-right">{money(row.receivable)}</td><td className="p-3 text-right">{money(row.payable)}</td><td className="p-3 text-right font-bold">{money(row.received - row.spent)}</td></tr>)}</tbody></table></div>}</section>}

    {activeReport === 'contratos' && <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Metric icon={<FileText size={18}/>} label="Valor contratado / estimado" value={money(contractRows.reduce((sum, row) => sum + row.contract.totalAmount, 0))} tone="blue"/>
        <Metric icon={<TrendingUp size={18}/>} label="Recebido nos contratos" value={money(contractRows.reduce((sum, row) => sum + row.received, 0))} tone="green"/>
        <Metric icon={<AlertTriangle size={18}/>} label="Saldo de parcelas em aberto" value={money(contractRows.reduce((sum, row) => sum + row.outstanding, 0))} tone="amber"/>
      </div>
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden"><div className="p-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"><div><h3 className="font-bold text-sm">Contratos de honorários</h3><p className="text-xs text-slate-500 mt-1">Contratos pela data de assinatura; recebimentos e saldos pelas parcelas financeiras vinculadas. Honorários de êxito sem parcelas geradas ainda não são tratados como valores a receber.</p></div><select value={contractStatusFilter} onChange={e => setContractStatusFilter(e.target.value)} className="border border-slate-200 rounded-lg p-2 text-xs"><option value="todos">Todas as situações</option><option value="Ativo">Ativos</option><option value="Encerrado">Encerrados</option><option value="Cancelado">Cancelados</option><option value="Inadimplente">Inadimplentes</option></select></div>{contractRows.length === 0 ? <Empty/> : <div className="overflow-x-auto"><table className="w-full text-xs"><thead className="bg-slate-50 text-slate-500"><tr><th className="text-left p-3">Contrato / Cliente</th><th className="text-left p-3">Caso</th><th className="text-left p-3">Modalidade</th><th className="text-right p-3">Contratado</th><th className="text-right p-3">Recebido</th><th className="text-right p-3">Saldo de parcelas</th><th className="text-left p-3">Situação</th></tr></thead><tbody>{contractRows.map(({ contract, received, outstanding, overdue, client, caseTitle }) => <tr key={contract.id} className="border-t border-slate-100"><td className="p-3"><b>{contract.title}</b><div className="text-slate-500 mt-0.5">{client} · {dateLabel(contract.signedDate)}</div></td><td className="p-3">{caseTitle}</td><td className="p-3">{contract.feeType}</td><td className="p-3 text-right">{money(contract.totalAmount)}</td><td className="p-3 text-right text-emerald-700">{money(received)}</td><td className="p-3 text-right">{money(outstanding)}</td><td className="p-3">{overdue > 0 ? <span className="text-rose-700 font-bold">Inadimplente</span> : contract.status}</td></tr>)}</tbody></table></div>}</section>
    </div>}
    <p className="text-[10px] text-slate-400">Período: {dateLabel(fromDate)} a {dateLabel(toDate)}. Valores recebidos/pagos consideram a data efetiva do pagamento; valores em aberto consideram o vencimento. Contratos são filtrados pela data de assinatura.</p>
  </div>;
}

function Metric({ icon, label, value, tone }: { icon: React.ReactNode; label: string; value: string; tone: 'green' | 'red' | 'blue' | 'amber' }) {
  const styles = { green: 'bg-emerald-50 text-emerald-700', red: 'bg-rose-50 text-rose-700', blue: 'bg-blue-50 text-blue-700', amber: 'bg-amber-50 text-amber-700' };
  return <div className="bg-white border border-slate-200 rounded-xl p-4"><div className="flex items-center justify-between"><span className="text-xs font-semibold text-slate-500">{label}</span><span className={`p-2 rounded-lg ${styles[tone]}`}>{icon}</span></div><p className="text-lg font-extrabold text-slate-950 mt-3 tabular-nums">{value}</p></div>;
}
function Empty() { return <p className="p-6 text-center text-xs text-slate-400">Não há dados para os filtros selecionados.</p>; }
