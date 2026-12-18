import React, { useState } from 'react';
import { AuditLog, Client, Process, Task, FinancialTransaction } from '../types';
import { 
  FileText, Search, Printer, Download, Filter, Eye, Clock, 
  BarChart, Users, DollarSign, Briefcase, RefreshCw, Layers
} from 'lucide-react';

interface AuditLogsProps {
  logs: AuditLog[];
  clients: Client[];
  processes: Process[];
  tasks: Task[];
  transactions: FinancialTransaction[];
}

export default function AuditLogs({
  logs,
  clients,
  processes,
  tasks,
  transactions
}: AuditLogsProps) {
  const [activeMode, setActiveMode] = useState<'relatorios' | 'auditoria'>('relatorios');
  const [searchTerm, setSearchTerm] = useState('');
  
  // Report selection
  const [selectedReport, setSelectedReport] = useState<string>('processos-ativos');

  // Metrics for reports
  const totalProcesses = processes.length;
  const civilCount = processes.filter(p => p.area === 'Direito Cível').length;
  const tributarioCount = processes.filter(p => p.area === 'Direito Tributário').length;
  const trabalhoCount = processes.filter(p => p.area === 'Direito do Trabalho').length;
  
  const pendingTasks = tasks.filter(t => t.status === 'A fazer' || t.status === 'Em andamento').length;

  const totalRevenues = transactions.filter(t => t.type === 'receita' && t.status === 'Pago').reduce((sum, t) => sum + t.value, 0);
  const totalExpenses = transactions.filter(t => t.type === 'despesa' && t.status === 'Pago').reduce((sum, t) => sum + t.value, 0);

  // Filter logs
  const filteredLogs = [...logs]
    .sort((a,b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
    .filter(log => {
      const term = searchTerm.toLowerCase();
      return (
        log.userName.toLowerCase().includes(term) ||
        log.action.toLowerCase().includes(term) ||
        log.details.toLowerCase().includes(term)
      );
    });

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="space-y-6 text-left">
      {/* Header controls */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-950 font-sans">Relatórios Gerenciais & Auditoria</h2>
          <p className="text-xs text-slate-500 font-medium">Extraia relatórios de produtividade, faturamento, performance e consulte o log de auditoria do sistema.</p>
        </div>

        <div className="bg-slate-100 p-1 rounded-lg border border-slate-200 flex text-xs font-semibold self-stretch sm:self-auto">
          <button
            onClick={() => setActiveMode('relatorios')}
            className={`px-4 py-1.5 rounded-md cursor-pointer transition-colors flex items-center gap-1.5 ${
              activeMode === 'relatorios' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            <BarChart size={13} />
            Relatórios
          </button>
          <button
            onClick={() => setActiveMode('auditoria')}
            className={`px-4 py-1.5 rounded-md cursor-pointer transition-colors flex items-center gap-1.5 ${
              activeMode === 'auditoria' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            <Clock size={13} />
            Log de Auditoria
          </button>
        </div>
      </div>

      {activeMode === 'relatorios' ? (
        /* REPORTS SECTION */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 print:block">
          
          {/* Report Selection sidebar (4 cols) - Hidden on print */}
          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-4 shadow-xs print:hidden">
            <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wide">Filtro de Relatório</h3>
            
            <div className="space-y-2">
              <button
                onClick={() => setSelectedReport('processos-ativos')}
                className={`w-full p-3 text-left rounded-lg border text-xs font-bold flex items-center gap-2 transition-all ${
                  selectedReport === 'processos-ativos' 
                    ? 'bg-blue-50 border-blue-200 text-blue-700' 
                    : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                <Briefcase size={14} />
                Processos por Área do Direito
              </button>

              <button
                onClick={() => setSelectedReport('financeiro-caixa')}
                className={`w-full p-3 text-left rounded-lg border text-xs font-bold flex items-center gap-2 transition-all ${
                  selectedReport === 'financeiro-caixa' 
                    ? 'bg-blue-50 border-blue-200 text-blue-700' 
                    : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                <DollarSign size={14} />
                Fluxo de Caixa Geral
              </button>

              <button
                onClick={() => setSelectedReport('tarefas-pendentes')}
                className={`w-full p-3 text-left rounded-lg border text-xs font-bold flex items-center gap-2 transition-all ${
                  selectedReport === 'tarefas-pendentes' 
                    ? 'bg-blue-50 border-blue-200 text-blue-700' 
                    : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                <FileText size={14} />
                Produtividade de Tarefas
              </button>
            </div>

            <div className="border-t border-slate-100 pt-4 text-[10px] text-slate-400 font-semibold uppercase">
              Operações de Exportação
            </div>

            <div className="flex gap-2">
              <button
                onClick={handlePrint}
                className="bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs p-2.5 rounded-lg flex-1 flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Printer size={13} />
                Imprimir PDF
              </button>
              <button
                onClick={() => alert('Simulação: Exportando dados para planilha Excel (CSV).')}
                className="bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-700 font-bold text-xs p-2.5 rounded-lg flex-1 flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Download size={13} />
                Exportar CSV
              </button>
            </div>
          </div>

          {/* Report Viewer Pane (8 cols) */}
          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-6 shadow-xs flex flex-col justify-between min-h-[450px]">
            <div>
              {/* Header inside detailing - Shows also on print */}
              <div className="border-b border-slate-100 pb-4 mb-6 flex justify-between items-start">
                <div>
                  <span className="text-[10px] font-bold text-blue-600 uppercase tracking-widest">Relatório Corporativo</span>
                  <h3 className="text-base font-bold text-slate-900 mt-1">
                    {selectedReport === 'processos-ativos' && 'Distribuição de Processos por Área'}
                    {selectedReport === 'financeiro-caixa' && 'Relatório de Fluxo de Caixa Consolidado'}
                    {selectedReport === 'tarefas-pendentes' && 'Painel de Desempenho e Produtividade'}
                  </h3>
                  <p className="text-[11px] text-slate-400 mt-0.5">Escritório LexFlow Associados • Emitido em {new Date().toLocaleDateString('pt-BR')}</p>
                </div>
                <div className="text-right text-[10px] font-bold text-slate-400 uppercase font-mono bg-slate-50 px-2.5 py-1 rounded border border-slate-200">
                  CONFIDENCIAL
                </div>
              </div>

              {/* REPORT 1: PROCESSOS POR AREA */}
              {selectedReport === 'processos-ativos' && (
                <div className="space-y-6 text-sm">
                  <p className="text-xs text-slate-500">Este relatório apresenta a segmentação das pastas de processos judiciais de acordo com sua matéria jurídica correspondente.</p>
                  
                  <div className="grid grid-cols-3 gap-4 text-center">
                    <div className="bg-slate-50 p-4 rounded-xl border border-slate-200/50">
                      <span className="text-[10px] text-slate-400 uppercase font-bold">Direito Cível</span>
                      <span className="block text-2xl font-black text-slate-800 mt-1">{civilCount}</span>
                    </div>
                    <div className="bg-slate-50 p-4 rounded-xl border border-slate-200/50">
                      <span className="text-[10px] text-slate-400 uppercase font-bold">Direito Tributário</span>
                      <span className="block text-2xl font-black text-slate-800 mt-1">{tributarioCount}</span>
                    </div>
                    <div className="bg-slate-50 p-4 rounded-xl border border-slate-200/50">
                      <span className="text-[10px] text-slate-400 uppercase font-bold">Direito Trabalhista</span>
                      <span className="block text-2xl font-black text-slate-800 mt-1">{trabalhoCount}</span>
                    </div>
                  </div>

                  <div className="border border-slate-200 rounded-lg overflow-hidden mt-4">
                    <div className="bg-slate-50 px-4 py-2 font-bold text-xs text-slate-500 uppercase border-b border-slate-200">
                      Lista Detalhada de Processos Vinculados
                    </div>
                    <div className="p-2 space-y-1 text-xs">
                      {processes.map(p => {
                        const c = clients.find(cl => cl.id === p.clientId);
                        return (
                          <div key={p.id} className="flex justify-between p-2 border-b border-slate-50 font-medium">
                            <span className="font-mono font-bold text-slate-700">{p.number}</span>
                            <span className="text-slate-500">Cliente: {c?.name}</span>
                            <span className="font-bold text-blue-600">{p.area}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* REPORT 2: FINANCEIRO CAIXA */}
              {selectedReport === 'financeiro-caixa' && (
                <div className="space-y-6 text-sm">
                  <p className="text-xs text-slate-500">Este relatório consolida a totalização de faturamento recebido contra despesas de infraestrutura liquidadas, demonstrando o resultado financeiro líquido.</p>
                  
                  <div className="bg-slate-50 p-4 rounded-xl border border-slate-200/60 grid grid-cols-3 gap-4 text-center">
                    <div>
                      <span className="text-[10px] text-slate-400 uppercase font-bold">Faturamento Total</span>
                      <span className="block text-xl font-black text-emerald-600 mt-1">
                        {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(totalRevenues)}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 uppercase font-bold">Custos Operacionais</span>
                      <span className="block text-xl font-black text-red-500 mt-1">
                        {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(totalExpenses)}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 uppercase font-bold">Saldo Líquido</span>
                      <span className="block text-xl font-black text-blue-700 mt-1">
                        {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(totalRevenues - totalExpenses)}
                      </span>
                    </div>
                  </div>

                  <div className="border border-slate-200 rounded-lg overflow-hidden mt-4">
                    <div className="bg-slate-50 px-4 py-2 font-bold text-xs text-slate-500 uppercase border-b border-slate-200">
                      Demonstrativo Analítico de Entradas/Saídas Quitadas
                    </div>
                    <div className="p-2 space-y-1 text-xs">
                      {transactions.filter(t => t.status === 'Pago').map(t => (
                        <div key={t.id} className="flex justify-between p-2 border-b border-slate-50 font-medium">
                          <span className="text-slate-700 font-bold">{t.description}</span>
                          <span className="text-slate-400">{t.category}</span>
                          <span className={`font-bold ${t.type === 'receita' ? 'text-emerald-600' : 'text-red-500'}`}>
                            {t.type === 'receita' ? '+' : '-'} {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(t.value)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* REPORT 3: TAREFAS */}
              {selectedReport === 'tarefas-pendentes' && (
                <div className="space-y-6 text-sm">
                  <p className="text-xs text-slate-500">Este relatório exibe o quantitativo de providências processuais em aberto, divididas por nível de prioridade e prazos estabelecidos.</p>
                  
                  <div className="grid grid-cols-4 gap-3 text-center">
                    <div className="bg-slate-50 p-3 rounded-lg border border-slate-200/50">
                      <span className="text-[9px] text-slate-400 uppercase font-bold">Urgentes</span>
                      <span className="block text-xl font-black text-red-600 mt-1">{tasks.filter(t => t.priority === 'Urgente' && t.status !== 'Concluída').length}</span>
                    </div>
                    <div className="bg-slate-50 p-3 rounded-lg border border-slate-200/50">
                      <span className="text-[9px] text-slate-400 uppercase font-bold">Alta Prioridade</span>
                      <span className="block text-xl font-black text-amber-600 mt-1">{tasks.filter(t => t.priority === 'Alta' && t.status !== 'Concluída').length}</span>
                    </div>
                    <div className="bg-slate-50 p-3 rounded-lg border border-slate-200/50">
                      <span className="text-[9px] text-slate-400 uppercase font-bold">Média</span>
                      <span className="block text-xl font-black text-slate-700 mt-1">{tasks.filter(t => t.priority === 'Média' && t.status !== 'Concluída').length}</span>
                    </div>
                    <div className="bg-slate-50 p-3 rounded-lg border border-slate-200/50">
                      <span className="text-[9px] text-slate-400 uppercase font-bold">Concluídas</span>
                      <span className="block text-xl font-black text-emerald-600 mt-1">{tasks.filter(t => t.status === 'Concluída').length}</span>
                    </div>
                  </div>

                  <div className="border border-slate-200 rounded-lg overflow-hidden mt-4">
                    <div className="bg-slate-50 px-4 py-2 font-bold text-xs text-slate-500 uppercase border-b border-slate-200">
                      Alocação de Pendências de Trabalho
                    </div>
                    <div className="p-2 space-y-1 text-xs">
                      {tasks.filter(t => t.status !== 'Concluída').map(t => (
                        <div key={t.id} className="flex justify-between p-2 border-b border-slate-50 font-medium">
                          <span className="text-slate-700 font-bold">{t.title}</span>
                          <span className="text-slate-400">Vence em: {new Date(t.dueDate + 'T12:00:00').toLocaleDateString('pt-BR')}</span>
                          <span className={`font-bold uppercase text-[10px] ${
                            t.priority === 'Urgente' ? 'text-red-600' : 'text-slate-500'
                          }`}>
                            {t.priority}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="border-t border-slate-100 pt-4 text-center text-[10px] text-slate-400 font-bold uppercase flex justify-between items-center mt-6">
              <span>LexFlow - Gestão Jurídica Integrada</span>
              <span>Autenticação de Relatório: #LF-REP-2026</span>
            </div>
          </div>

        </div>
      ) : (
        /* AUDIT LOGS SECTION */
        <div className="space-y-4">
          <div className="bg-white p-4 rounded-xl border border-slate-200 flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                <Search size={16} />
              </div>
              <input
                type="text"
                placeholder="Pesquisar por operador, ação executada ou detalhes..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-9 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs"
              />
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 text-slate-400 text-[10px] font-bold uppercase border-b border-slate-150">
                    <th className="py-3 px-4">Horário / Data</th>
                    <th className="py-3 px-4">Operador</th>
                    <th className="py-3 px-4">Ação</th>
                    <th className="py-3 px-4">Detalhes</th>
                    <th className="py-3 px-4 text-right">ID Log</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs font-semibold">
                  {filteredLogs.map(log => (
                    <tr key={log.id} className="hover:bg-slate-50/50 transition-colors">
                      <td className="py-3.5 px-4 font-mono text-slate-500">
                        {new Date(log.timestamp).toLocaleString('pt-BR')}
                      </td>
                      <td className="py-3.5 px-4">
                        <span className="text-slate-800 font-bold block">{log.userName}</span>
                        {log.userRole && <span className="text-[10px] text-slate-400 font-medium">{log.userRole}</span>}
                      </td>
                      <td className="py-3.5 px-4 space-y-1">
                        <span className="bg-slate-100 text-slate-700 px-2 py-0.5 rounded uppercase text-[9px] font-extrabold border border-slate-200 inline-block">
                          {log.action}
                        </span>
                        {log.entity && (
                          <span className="text-[10px] text-blue-600 font-semibold block">
                            Entidade: {log.entity} {log.entityId ? `(#${log.entityId})` : ''}
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-slate-600 font-normal">{log.details}</td>
                      <td className="py-3.5 px-4 text-right font-mono text-[10px] text-slate-400">#{log.id}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
