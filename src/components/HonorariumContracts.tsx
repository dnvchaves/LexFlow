import React, { useMemo, useState } from 'react';
import { HonorariumContract, FinancialTransaction, Client, CaseFolder, User, HonorariumPaymentRecord } from '../types';
import { getToday } from '../services/clock';
import { buildHonorariumInstallments, getTransactionPaidAmount, validatePartialPayment } from '../services/honorariumRules';
import { Plus, FileText, Search, Calendar, UserRound, Briefcase, CheckCircle2, X, Lock } from 'lucide-react';

interface HonorariumContractsProps {
  contracts: HonorariumContract[];
  transactions: FinancialTransaction[];
  clients: Client[];
  cases: CaseFolder[];
  currentUser: User;
  onCreate: (contract: Omit<HonorariumContract, 'id' | 'createdAt' | 'registeredByUserId' | 'installments'> & { installments: Array<{ amount: number; dueDate: string }> }) => Promise<boolean>;
  onUpdate: (contract: HonorariumContract) => Promise<boolean>;
  onGenerateInstallments: (contractId: string, installments: Array<{ amount: number; dueDate: string }>) => Promise<boolean>;
  onRecordPayment: (contractId: string, installmentId: string, payment: Omit<HonorariumPaymentRecord, 'id' | 'registeredByUserId' | 'createdAt'>) => Promise<boolean>;
}

const money = (value: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value || 0);
const dateLabel = (value: string) => value ? new Date(`${value}T12:00:00`).toLocaleDateString('pt-BR') : '—';

export default function HonorariumContracts({ contracts, transactions, clients, cases, currentUser, onCreate, onUpdate, onGenerateInstallments, onRecordPayment }: HonorariumContractsProps) {
  const [showForm, setShowForm] = useState(false);
  const [selectedContractId, setSelectedContractId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [clientId, setClientId] = useState('');
  const [caseId, setCaseId] = useState('');
  const [title, setTitle] = useState('Honorários advocatícios');
  const [feeType, setFeeType] = useState<'Fixo' | 'Êxito'>('Fixo');
  const [totalAmount, setTotalAmount] = useState('');
  const [successFeePercentage, setSuccessFeePercentage] = useState('');
  const [signedDate, setSignedDate] = useState(getToday());
  const [paymentMethod, setPaymentMethod] = useState('PIX');
  const [installmentCount, setInstallmentCount] = useState('1');
  const [firstDueDate, setFirstDueDate] = useState(getToday());
  const [intervalMonths, setIntervalMonths] = useState('1');
  const [observations, setObservations] = useState('');
  const [formError, setFormError] = useState('');
  const [paymentFor, setPaymentFor] = useState<FinancialTransaction | null>(null);
  const [scheduleFor, setScheduleFor] = useState<HonorariumContract | null>(null);
  const [scheduleCount, setScheduleCount] = useState('1');
  const [scheduleFirstDate, setScheduleFirstDate] = useState(getToday());
  const [scheduleInterval, setScheduleInterval] = useState('1');
  const [scheduleError, setScheduleError] = useState('');
  const [paymentValue, setPaymentValue] = useState('');
  const [paymentDate, setPaymentDate] = useState(getToday());
  const [paymentMethodEntry, setPaymentMethodEntry] = useState('PIX');
  const [paymentError, setPaymentError] = useState('');
  const [busy, setBusy] = useState(false);

  const filtered = useMemo(() => contracts.filter(contract => {
    const client = clients.find(item => item.id === contract.clientId);
    const text = `${contract.title} ${client?.name || ''}`.toLocaleLowerCase('pt-BR');
    return text.includes(query.toLocaleLowerCase('pt-BR'));
  }), [contracts, clients, query]);

  const getInstallmentTransaction = (transactionId: string) => transactions.find(item => item.id === transactionId);
  const contractStats = (contract: HonorariumContract) => {
    const rows = contract.installments.map(item => ({ installment: item, transaction: getInstallmentTransaction(item.transactionId) }));
    const received = rows.reduce((sum, row) => sum + Math.min(getTransactionPaidAmount(row.transaction), row.installment.amount), 0);
    const awaitingSuccess = contract.feeType === 'Êxito' && rows.length === 0;
    const overdue = rows.some(row => row.installment.dueDate < getToday() && getTransactionPaidAmount(row.transaction) < row.installment.amount);
    return { rows, received, outstanding: awaitingSuccess ? 0 : Math.max(0, contract.totalAmount - received), complete: rows.length > 0 && rows.every(row => getTransactionPaidAmount(row.transaction) >= row.installment.amount), overdue };
  };

  const submitContract = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const amount = Number(totalAmount);
    const count = Number(installmentCount);
    const interval = Number(intervalMonths);
    if (!clientId || !title.trim() || !Number.isFinite(amount) || amount <= 0 || !signedDate || (feeType === 'Fixo' && (!firstDueDate || !Number.isInteger(count) || count < 1 || count > 60 || !Number.isInteger(interval) || interval < 1 || interval > 24))) {
      setFormError('Confira cliente, descrição, valor, datas e quantidade de parcelas (1 a 60).'); return;
    }
    if (feeType === 'Êxito' && successFeePercentage && (Number(successFeePercentage) <= 0 || Number(successFeePercentage) > 100)) {
      setFormError('O percentual de êxito deve estar entre 0 e 100%.'); return;
    }
    setBusy(true); setFormError('');
    try {
      const installments = feeType === 'Fixo' ? buildHonorariumInstallments(amount, count, firstDueDate, interval) : [];
      const ok = await onCreate({ clientId, caseId: caseId || undefined, title: title.trim(), feeType, totalAmount: amount, successFeePercentage: successFeePercentage ? Number(successFeePercentage) : undefined, signedDate, paymentMethod, status: 'Ativo', installments, observations: observations.trim() || undefined });
      if (ok) {
        setShowForm(false); setTitle('Honorários advocatícios'); setTotalAmount(''); setSuccessFeePercentage(''); setInstallmentCount('1'); setObservations(''); setCaseId('');
      }
    } finally { setBusy(false); }
  };

  const submitPayment = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!paymentFor || busy) return;
    const amount = Number(paymentValue);
    const currentPaid = getTransactionPaidAmount(paymentFor);
    const remaining = Math.max(0, paymentFor.value - currentPaid);
    if (!validatePartialPayment(currentPaid, paymentFor.value, amount) || !paymentDate) {
      setPaymentError(`Informe um valor maior que zero e não superior ao saldo da parcela (${money(remaining)}).`); return;
    }
    setBusy(true); setPaymentError('');
    try {
      const contract = contracts.find(item => item.installments.some(installment => installment.transactionId === paymentFor.id));
      const installment = contract?.installments.find(item => item.transactionId === paymentFor.id);
      if (!contract || !installment) { setPaymentError('Não foi possível localizar o contrato desta parcela.'); return; }
      const ok = await onRecordPayment(contract.id, installment.id, { amount, date: paymentDate, method: paymentMethodEntry });
      if (ok !== false) { setPaymentFor(null); setPaymentValue(''); }
    } finally { setBusy(false); }
  };

  const submitSuccessSchedule = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!scheduleFor || busy) return;
    try {
      const installments = buildHonorariumInstallments(scheduleFor.totalAmount, Number(scheduleCount), scheduleFirstDate, Number(scheduleInterval));
      setBusy(true); setScheduleError('');
      const ok = await onGenerateInstallments(scheduleFor.id, installments);
      if (ok) setScheduleFor(null);
    } catch (error: any) { setScheduleError(error?.message || 'Confira os dados do parcelamento.'); }
    finally { setBusy(false); }
  };

  const closeContract = async (contract: HonorariumContract) => {
    const stats = contractStats(contract);
    if (!stats.complete || contract.status !== 'Ativo') return;
    setBusy(true);
    try { await onUpdate({ ...contract, status: 'Encerrado' }); }
    finally { setBusy(false); }
  };

  const totalContracted = contracts.reduce((sum, item) => sum + item.totalAmount, 0);
  const totalReceived = contracts.reduce((sum, item) => sum + contractStats(item).received, 0);
  const totalOpen = contracts.filter(item => item.status === 'Ativo').reduce((sum, item) => sum + contractStats(item).outstanding, 0);
  const overdueContracts = contracts.filter(item => item.status === 'Ativo' && contractStats(item).overdue).length;

  return <div className="space-y-6 text-left">
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
      <div><h2 className="text-xl font-bold text-slate-950">Contratos de Honorários</h2><p className="text-xs text-slate-500">Acompanhe valores contratados, parcelas, recebimentos e saldos por cliente e caso.</p></div>
      <button onClick={() => setShowForm(true)} className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-blue-700"><Plus size={15}/> Novo contrato</button>
    </div>

    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
      <div className="rounded-xl border border-slate-200 bg-white p-4"><span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Total contratado/estimado</span><div className="mt-1 text-xl font-black text-slate-900">{money(totalContracted)}</div></div>
      <div className="rounded-xl border border-slate-200 bg-white p-4"><span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Total recebido</span><div className="mt-1 text-xl font-black text-emerald-700">{money(totalReceived)}</div></div>
      <div className="rounded-xl border border-slate-200 bg-white p-4"><span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Saldo de contratos ativos</span><div className="mt-1 text-xl font-black text-amber-700">{money(totalOpen)}</div></div>
      <div className="rounded-xl border border-slate-200 bg-white p-4"><span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Contratos inadimplentes</span><div className="mt-1 text-xl font-black text-red-700">{overdueContracts}</div></div>
    </div>

    <div className="flex flex-col sm:flex-row gap-2"><div className="relative flex-1"><Search className="absolute left-3 top-2.5 text-slate-400" size={15}/><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Buscar por contrato ou cliente..." className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm outline-none focus:border-blue-400"/></div></div>

    <div className="space-y-3">
      {filtered.map(contract => {
        const stats = contractStats(contract); const client = clients.find(item => item.id === contract.clientId); const linkedCase = cases.find(item => item.id === contract.caseId);
        return <div key={contract.id} className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs">
          <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-3">
            <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h3 className="font-bold text-slate-900">{contract.title}</h3><span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${contract.status === 'Ativo' ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>{contract.status}</span>{stats.overdue && <span className="rounded-full bg-red-50 px-2 py-0.5 text-[10px] font-bold text-red-700">Inadimplente</span>}<span className="rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-700">Honorários {contract.feeType}</span></div><div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500"><span className="inline-flex items-center gap-1"><UserRound size={12}/>{client?.name || 'Cliente não localizado'}</span>{linkedCase && <span className="inline-flex items-center gap-1"><Briefcase size={12}/>{linkedCase.title}</span>}<span className="inline-flex items-center gap-1"><Calendar size={12}/>Assinado em {dateLabel(contract.signedDate)}</span></div></div>
            <div className="lg:text-right"><div className="text-lg font-black text-slate-900">{money(contract.totalAmount)}</div><div className="text-[10px] text-slate-500">{contract.installments.length} parcela(s)</div></div>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3"><div><span className="text-[10px] text-slate-400">Recebido</span><div className="text-sm font-bold text-emerald-700">{money(stats.received)}</div></div><div><span className="text-[10px] text-slate-400">{contract.feeType === 'Êxito' && contract.installments.length === 0 ? 'Cobrança' : 'Saldo restante'}</span><div className="text-sm font-bold text-amber-700">{contract.feeType === 'Êxito' && contract.installments.length === 0 ? 'Aguardando êxito' : money(stats.outstanding)}</div></div><div className="col-span-2 sm:col-span-1"><div className="h-2 overflow-hidden rounded-full bg-slate-100 mt-2"><div className="h-full rounded-full bg-emerald-500" style={{ width: `${contract.totalAmount ? Math.min(100, stats.received / contract.totalAmount * 100) : 0}%` }}/></div><div className="mt-1 text-[10px] text-slate-400">{Math.round(contract.totalAmount ? stats.received / contract.totalAmount * 100 : 0)}% recebido</div></div></div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2"><button onClick={() => setSelectedContractId(selectedContractId === contract.id ? null : contract.id)} className="text-xs font-bold text-blue-700 hover:text-blue-900">{selectedContractId === contract.id ? 'Ocultar parcelas' : 'Ver parcelas e recebimentos'}</button><div className="flex flex-wrap gap-2">{contract.status === 'Ativo' && contract.feeType === 'Êxito' && contract.installments.length === 0 && <button onClick={() => { setScheduleFor(contract); setScheduleCount('1'); setScheduleFirstDate(getToday()); setScheduleInterval('1'); setScheduleError(''); }} className="inline-flex items-center gap-1 rounded-md border border-amber-200 px-2.5 py-1.5 text-xs font-bold text-amber-800 hover:bg-amber-50">Confirmar êxito e gerar parcelas</button>}{contract.status === 'Ativo' && stats.complete && <button disabled={busy} onClick={() => closeContract(contract)} className="inline-flex items-center gap-1 rounded-md border border-emerald-200 px-2.5 py-1.5 text-xs font-bold text-emerald-700 hover:bg-emerald-50"><CheckCircle2 size={13}/> Encerrar contrato</button>}</div></div>{contract.feeType === 'Êxito' && contract.installments.length === 0 && <p className="mt-2 text-[11px] text-amber-700">Honorários de êxito aguardando confirmação. Ainda não foram lançados como valores a receber.</p>}
          {selectedContractId === contract.id && <div className="mt-4 overflow-x-auto border-t border-slate-100 pt-3"><table className="w-full min-w-[620px] text-left"><thead><tr className="text-[10px] uppercase tracking-wide text-slate-400"><th className="py-2">Parcela</th><th>Vencimento</th><th>Valor</th><th>Recebido</th><th>Saldo</th><th className="text-right">Ação</th></tr></thead><tbody className="divide-y divide-slate-100">{stats.rows.map(({ installment, transaction }) => { const paid = Math.min(getTransactionPaidAmount(transaction), installment.amount); const balance = Math.max(0, installment.amount - paid); const overdue = balance > 0 && installment.dueDate < getToday(); return <React.Fragment key={installment.id}><tr className="text-xs"><td className="py-3 font-semibold text-slate-700">{installment.number}/{contract.installments.length}</td><td className="text-slate-500">{dateLabel(installment.dueDate)}{overdue && <span className="ml-1 text-[10px] font-bold text-red-600">Vencida</span>}</td><td className="font-bold">{money(installment.amount)}</td><td className="font-semibold text-emerald-700">{money(paid)}</td><td className="font-semibold text-amber-700">{money(balance)}</td><td className="text-right">{transaction && balance > 0 && contract.status === 'Ativo' ? <button onClick={() => { setPaymentFor(transaction); setPaymentValue(String(balance)); setPaymentDate(getToday()); setPaymentError(''); }} className="rounded-md bg-blue-50 px-2.5 py-1.5 font-bold text-blue-700 hover:bg-blue-100">Registrar recebimento</button> : <span className="text-[10px] text-slate-400">{balance <= 0 ? 'Quitada' : '—'}</span>}</td></tr>{(installment.paymentHistory || []).length > 0 && <tr><td colSpan={6} className="pb-3 pl-5 text-[10px] text-slate-500"><span className="font-bold text-slate-600">Histórico:</span> {(installment.paymentHistory || []).map(record => `${dateLabel(record.date)} · ${money(record.amount)} · ${record.method}`).join(' | ')}</td></tr>}</React.Fragment>; })}</tbody></table></div>}
        </div>;
      })}
      {filtered.length === 0 && <div className="rounded-xl border border-dashed border-slate-300 bg-white py-12 text-center"><FileText size={32} className="mx-auto mb-2 text-slate-300"/><p className="font-semibold text-slate-700">Nenhum contrato encontrado.</p><p className="mt-1 text-xs text-slate-400">Cadastre um contrato para acompanhar suas parcelas e recebimentos.</p></div>}
    </div>

    {showForm && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"><div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl"><div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-5 py-4"><div><h3 className="font-bold text-slate-900">Novo contrato de honorários</h3><p className="text-[11px] text-slate-500">O cadastro criará as parcelas correspondentes no Financeiro.</p></div><button onClick={() => setShowForm(false)} className="rounded-md p-1 text-slate-400 hover:bg-slate-200"><X size={17}/></button></div>
      <form onSubmit={submitContract} className="space-y-4 p-5">
        {formError && <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">{formError}</div>}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2"><label className="text-xs font-semibold text-slate-600">Cliente *<select required value={clientId} onChange={event => { setClientId(event.target.value); setCaseId(''); }} className="mt-1 w-full rounded-lg border border-slate-200 p-2.5 text-sm"><option value="">Selecione...</option>{clients.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label className="text-xs font-semibold text-slate-600">Caso relacionado (opcional)<select value={caseId} onChange={event => setCaseId(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 p-2.5 text-sm"><option value="">Sem vínculo com caso</option>{cases.filter(item => !clientId || item.clientId === clientId).map(item => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label></div>
        <label className="block text-xs font-semibold text-slate-600">Descrição do contrato *<input required value={title} onChange={event => setTitle(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 p-2.5 text-sm" placeholder="Ex.: Honorários — ação indenizatória"/></label>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2"><label className="text-xs font-semibold text-slate-600">Modalidade<select value={feeType} onChange={event => setFeeType(event.target.value as 'Fixo' | 'Êxito')} className="mt-1 w-full rounded-lg border border-slate-200 p-2.5 text-sm"><option value="Fixo">Honorários fixos</option><option value="Êxito">Honorários de êxito</option></select></label><label className="text-xs font-semibold text-slate-600">Valor total contratado/estimado (R$) *<input required type="number" min="0.01" step="0.01" value={totalAmount} onChange={event => setTotalAmount(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 p-2.5 text-sm"/></label></div>
        {feeType === 'Êxito' && <label className="block text-xs font-semibold text-slate-600">Percentual de êxito (opcional)<div className="relative mt-1"><input type="number" min="0.01" max="100" step="0.01" value={successFeePercentage} onChange={event => setSuccessFeePercentage(event.target.value)} className="w-full rounded-lg border border-slate-200 p-2.5 pr-10 text-sm" placeholder="Ex.: 20"/><span className="absolute right-3 top-2.5 text-slate-400">%</span></div><span className="mt-1 block text-[10px] font-normal text-slate-400">Informe o valor total estimado ou acordado para controle. O percentual não calcula automaticamente o resultado econômico do processo.</span></label>}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2"><label className="text-xs font-semibold text-slate-600">Data do contrato *<input required type="date" value={signedDate} onChange={event => setSignedDate(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 p-2.5 text-sm"/></label><label className="text-xs font-semibold text-slate-600">Forma de pagamento<select value={paymentMethod} onChange={event => setPaymentMethod(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 p-2.5 text-sm">{['PIX','Transferência bancária','Boleto','Dinheiro','Cartão','Outro'].map(item => <option key={item}>{item}</option>)}</select></label></div>
        {feeType === 'Fixo' ? <div className="grid grid-cols-1 gap-3 sm:grid-cols-3"><label className="text-xs font-semibold text-slate-600">Quantidade de parcelas *<input required type="number" min="1" max="60" value={installmentCount} onChange={event => setInstallmentCount(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 p-2.5 text-sm"/></label><label className="text-xs font-semibold text-slate-600">Primeiro vencimento *<input required type="date" value={firstDueDate} onChange={event => setFirstDueDate(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 p-2.5 text-sm"/></label><label className="text-xs font-semibold text-slate-600">Intervalo<select value={intervalMonths} onChange={event => setIntervalMonths(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 p-2.5 text-sm"><option value="1">Mensal</option><option value="2">A cada 2 meses</option><option value="3">Trimestral</option><option value="6">Semestral</option><option value="12">Anual</option></select></label></div> : <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">O contrato de êxito será registrado sem gerar cobrança imediata. Após a confirmação do resultado, você poderá gerar as parcelas e incluí-las no Financeiro.</div>}
        <label className="block text-xs font-semibold text-slate-600">Observações<textarea value={observations} onChange={event => setObservations(event.target.value)} rows={2} className="mt-1 w-full rounded-lg border border-slate-200 p-2.5 text-sm"/></label>
        <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-4"><button type="button" onClick={() => setShowForm(false)} className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600">Cancelar</button><button disabled={busy} type="submit" className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-50">{busy ? 'Salvando...' : 'Criar contrato e parcelas'}</button></div>
      </form></div></div>}

    {scheduleFor && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"><div className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-xl"><div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-5 py-4"><div><h3 className="font-bold text-slate-900">Confirmar êxito e gerar parcelas</h3><p className="text-[11px] text-slate-500">{scheduleFor.title} · {money(scheduleFor.totalAmount)}</p></div><button onClick={() => setScheduleFor(null)} className="rounded-md p-1 text-slate-400 hover:bg-slate-200"><X size={17}/></button></div><form onSubmit={submitSuccessSchedule} className="space-y-3 p-5">{scheduleError && <div className="rounded-lg bg-red-50 p-2 text-xs text-red-700">{scheduleError}</div>}<label className="block text-xs font-semibold text-slate-600">Quantidade de parcelas<input required type="number" min="1" max="60" value={scheduleCount} onChange={event => setScheduleCount(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 p-2.5 text-sm"/></label><div className="grid grid-cols-2 gap-3"><label className="text-xs font-semibold text-slate-600">Primeiro vencimento<input required type="date" value={scheduleFirstDate} onChange={event => setScheduleFirstDate(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 p-2.5 text-sm"/></label><label className="text-xs font-semibold text-slate-600">Intervalo<select value={scheduleInterval} onChange={event => setScheduleInterval(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 p-2.5 text-sm"><option value="1">Mensal</option><option value="2">A cada 2 meses</option><option value="3">Trimestral</option><option value="6">Semestral</option><option value="12">Anual</option></select></label></div><p className="text-[11px] text-slate-500">A soma das parcelas será igual ao valor de honorários registrado no contrato e os lançamentos serão criados no Financeiro.</p><div className="flex justify-end gap-2 border-t border-slate-100 pt-3"><button type="button" onClick={() => setScheduleFor(null)} className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600">Cancelar</button><button disabled={busy} type="submit" className="rounded-lg bg-amber-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-50">{busy ? 'Gerando...' : 'Confirmar êxito'}</button></div></form></div></div>}

    {paymentFor && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"><div className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-xl"><div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-5 py-4"><div><h3 className="font-bold text-slate-900">Registrar recebimento</h3><p className="text-[11px] text-slate-500">É possível registrar recebimentos parciais.</p></div><button onClick={() => setPaymentFor(null)} className="rounded-md p-1 text-slate-400 hover:bg-slate-200"><X size={17}/></button></div><form onSubmit={submitPayment} className="space-y-3 p-5">{paymentError && <div className="rounded-lg bg-red-50 p-2 text-xs text-red-700">{paymentError}</div>}<div className="rounded-lg bg-slate-50 p-3 text-xs"><div className="flex justify-between"><span className="text-slate-500">Valor da parcela</span><b>{money(paymentFor.value)}</b></div><div className="mt-1 flex justify-between"><span className="text-slate-500">Já recebido</span><b className="text-emerald-700">{money(getTransactionPaidAmount(paymentFor))}</b></div><div className="mt-1 flex justify-between"><span className="text-slate-500">Saldo</span><b>{money(paymentFor.value - getTransactionPaidAmount(paymentFor))}</b></div></div><label className="block text-xs font-semibold text-slate-600">Valor recebido agora (R$) *<input autoFocus required type="number" min="0.01" max={paymentFor.value - getTransactionPaidAmount(paymentFor)} step="0.01" value={paymentValue} onChange={event => setPaymentValue(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 p-2.5 text-sm"/></label><div className="grid grid-cols-2 gap-3"><label className="text-xs font-semibold text-slate-600">Data do recebimento *<input required type="date" value={paymentDate} onChange={event => setPaymentDate(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 p-2.5 text-sm"/></label><label className="text-xs font-semibold text-slate-600">Forma<select value={paymentMethodEntry} onChange={event => setPaymentMethodEntry(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 p-2.5 text-sm">{['PIX','Transferência bancária','Boleto','Dinheiro','Cartão','Outro'].map(item => <option key={item}>{item}</option>)}</select></label></div><div className="flex justify-end gap-2 border-t border-slate-100 pt-3"><button type="button" onClick={() => setPaymentFor(null)} className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600">Cancelar</button><button disabled={busy} type="submit" className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-50">{busy ? 'Salvando...' : 'Confirmar recebimento'}</button></div></form></div></div>}
  </div>;
}
