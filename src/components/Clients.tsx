import React, { useState } from 'react';
import { Client, ClientStatus, Process, Task, FinancialTransaction, Address, User, CaseFolder } from '../types';
import { isValidCPF, isValidCNPJ } from '../services/businessRules';
import { isDemoEnvironment } from '../services/appEnv';
import { normalizeDriveUrl } from '../services/driveLink';
import ConfirmModal from './ConfirmModal';
import { 
  Plus, Search, Briefcase, FileText, Phone, Mail, MapPin, 
  Trash2, Edit, Check, X, ShieldAlert, FileMinus, ChevronRight, User as UserIcon, Building, AlertCircle, FolderKanban
} from 'lucide-react';

interface ClientsProps {
  clients: Client[];
  cases?: CaseFolder[];
  processes: Process[];
  tasks: Task[];
  transactions: FinancialTransaction[];
  currentUser: User;
  onAddClient: (client: Omit<Client, 'id' | 'createdAt'>) => Promise<boolean | void> | void;
  onUpdateClient: (client: Client) => Promise<boolean | void> | void;
  onDeleteClient: (id: string) => Promise<boolean | void> | void;
  onNavigateToProcess: (id: string) => void;
  onNavigateToCase?: (caseId: string) => void;
}

export default function Clients({
  clients,
  cases = [],
  processes,
  tasks,
  transactions,
  currentUser,
  onAddClient,
  onUpdateClient,
  onDeleteClient,
  onNavigateToProcess,
  onNavigateToCase
}: ClientsProps) {

  const [searchTerm, setSearchTerm] = useState('');
  const [selectedClient, setSelectedClient] = useState<Client | null>(null);
  const [isNewModalOpen, setIsNewModalOpen] = useState(false);
  const [isEditMode, setIsEditMode] = useState(false);

  // Form states
  const [type, setType] = useState<'PF' | 'PJ'>('PF');
  const [name, setName] = useState('');
  const [tradeName, setTradeName] = useState('');
  const [document, setDocument] = useState('');
  const [rg, setRg] = useState('');
  const [dob, setDob] = useState('');
  const [profession, setProfession] = useState('');
  const [clientStatus, setClientStatus] = useState<ClientStatus>('Ativo');
  const [statusFilter, setStatusFilter] = useState<'todos' | ClientStatus>('todos');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [observations, setObservations] = useState('');
  const [driveUrl, setDriveUrl] = useState('');
  
  // Address states
  const [cep, setCep] = useState('');
  const [state, setState] = useState('');
  const [city, setCity] = useState('');
  const [district, setDistrict] = useState('');
  const [street, setStreet] = useState('');
  const [number, setNumber] = useState('');
  const [complement, setComplement] = useState('');

  // PJ Legal representative states
  const [repName, setRepName] = useState('');
  const [repCpf, setRepCpf] = useState('');

  // Quick action validation message
  const [formError, setFormError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [deletingClientId, setDeletingClientId] = useState<string | null>(null);

  // Reset form
  const resetForm = () => {
    setType('PF');
    setName('');
    setTradeName('');
    setDocument('');
    setRg('');
    setDob('');
    setProfession('');
    setClientStatus('Ativo');
    setEmail('');
    setPhone('');
    setWhatsapp('');
    setObservations('');
    setDriveUrl('');
    setCep('');
    setState('');
    setCity('');
    setDistrict('');
    setStreet('');
    setNumber('');
    setComplement('');
    setRepName('');
    setRepCpf('');
    setFormError('');
  };

  // Handle create / update (Etapa 4.1.48: aguarda confirmação remota)
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name || !document || !email || !phone) {
      setFormError('Por favor, preencha todos os campos obrigatórios (Nome/Razão, CPF/CNPJ, E-mail e Telefone).');
      return;
    }

    // Validação matemática de CPF ou CNPJ quando preenchido
    if (type === 'PF' && document.length >= 11) {
      const cleanDoc = document.replace(/\D/g, '');
      if (cleanDoc.length === 11 && !isValidCPF(document) && !(isDemoEnvironment() && document.includes('123.456.789'))) {
        setFormError('CPF com dígitos verificadores inválidos. Verifique o número informado.');
        return;
      }
    } else if (type === 'PJ' && document.length >= 14) {
      const cleanDoc = document.replace(/\D/g, '');
      if (cleanDoc.length === 14 && !isValidCNPJ(document) && !(isDemoEnvironment() && document.includes('12.345.678'))) {
        setFormError('CNPJ com dígitos verificadores inválidos. Verifique o número informado.');
        return;
      }
    }

    const drive = normalizeDriveUrl(driveUrl);
    if (!drive.ok) {
      setFormError(drive.error);
      return;
    }

    const clientData = {
      type,
      name,
      tradeName: type === 'PJ' ? tradeName : undefined,
      document,
      rg: type === 'PF' ? rg : undefined,
      profession: type === 'PF' ? (profession.trim() || undefined) : undefined,
      status: clientStatus,
      dob: type === 'PF' ? dob : undefined,
      email,
      phone,
      whatsapp,
      address: {
        cep,
        state,
        city,
        district,
        street,
        number,
        complement
      },
      representativeName: type === 'PJ' ? repName : undefined,
      representativeCpf: type === 'PJ' ? repCpf : undefined,
      observations,
      driveUrl: drive.value
    };

    setFormError('');
    setIsSubmitting(true);
    try {
      let ok: boolean | void = true;
      if (isEditMode && selectedClient) {
        const updatedClient: Client = {
          ...selectedClient,
          ...clientData
        };
        ok = await onUpdateClient(updatedClient);
        if (ok === false) {
          setFormError('Não foi possível confirmar a atualização do cliente no Cloud Firestore. Seus dados foram preservados.');
          return;
        }
        setSelectedClient(updatedClient);
      } else {
        ok = await onAddClient(clientData);
        if (ok === false) {
          setFormError('Não foi possível confirmar o cadastro do cliente no Cloud Firestore. Verifique a conexão e tente novamente.');
          return;
        }
      }

      setIsNewModalOpen(false);
      setIsEditMode(false);
      resetForm();
    } catch (err: any) {
      setFormError(err?.message || 'Falha ao salvar cliente no banco de dados.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Open Edit
  const handleOpenEdit = (client: Client) => {
    setSelectedClient(client);
    setIsEditMode(true);
    setType(client.type);
    setName(client.name);
    setTradeName(client.tradeName || '');
    setDocument(client.document);
    setRg(client.rg || '');
    setDob(client.dob || '');
    setProfession(client.profession || '');
    setClientStatus(client.status || 'Ativo');
    setEmail(client.email);
    setPhone(client.phone);
    setWhatsapp(client.whatsapp);
    setObservations(client.observations || '');
    setDriveUrl(client.driveUrl || '');
    
    setCep(client.address.cep);
    setState(client.address.state);
    setCity(client.address.city);
    setDistrict(client.address.district);
    setStreet(client.address.street);
    setNumber(client.address.number);
    setComplement(client.address.complement || '');
    
    setRepName(client.representativeName || '');
    setRepCpf(client.representativeCpf || '');
    
    setIsNewModalOpen(true);
  };

  // Delete Client
  const handleDelete = (id: string) => {
    setDeletingClientId(id);
  };

  const handleConfirmDelete = async () => {
    if (deletingClientId) {
      const ok = await onDeleteClient(deletingClientId);
      if (ok !== false && selectedClient?.id === deletingClientId) {
        setSelectedClient(null);
      }
      setDeletingClientId(null);
    }
  };

  // Search filter
  const filteredClients = clients.filter(c => {
    const term = searchTerm.toLowerCase();
    
    // Check processes for numbers linked to this client
    const linkedProcNumbers = processes
      .filter(p => p.clientId === c.id)
      .map(p => p.number.toLowerCase());
    const matchesProcess = linkedProcNumbers.some(num => num.includes(term));

    if (statusFilter !== 'todos' && (c.status || 'Ativo') !== statusFilter) return false;

    return (
      c.name.toLowerCase().includes(term) ||
      c.document.includes(term) ||
      c.phone.includes(term) ||
      c.email.toLowerCase().includes(term) ||
      (c.tradeName && c.tradeName.toLowerCase().includes(term)) ||
      matchesProcess
    );
  });

  return (
    <div className="space-y-6">
      {/* Header Controls */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-950">Cadastro de Clientes</h2>
          <p className="text-xs text-slate-500">Gerencie contatos, endereços e veja o dossiê completo de cada cliente.</p>
        </div>
          <button
            onClick={() => {
              resetForm();
              setIsEditMode(false);
              setIsNewModalOpen(true);
            }}
            className="bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs px-4 py-2.5 rounded-lg flex items-center gap-2 cursor-pointer transition-colors shadow-xs"
          >
            <Plus size={16} />
            Novo Cliente
          </button>
      </div>

      {/* Search Input */}
      <div className="flex flex-col sm:flex-row gap-3">
      <div className="relative flex-1">
        <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
          <Search size={18} />
        </div>
        <input
          type="text"
          placeholder="Pesquisar por nome, CPF/CNPJ, e-mail, telefone ou nº do processo..."
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          className="w-full pl-10 pr-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 shadow-xs"
        />
      </div>
      <select
        value={statusFilter}
        onChange={(e) => setStatusFilter(e.target.value as 'todos' | ClientStatus)}
        className="px-3 py-2.5 bg-white border border-slate-200 rounded-xl text-sm text-slate-700"
        aria-label="Filtrar por situação do cliente"
      >
        <option value="todos">Todas as situações</option>
        <option value="Ativo">Ativos</option>
        <option value="Inativo">Inativos</option>
      </select>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column: Clients List (7 cols) */}
        <div className={`bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs ${selectedClient ? 'lg:col-span-6' : 'lg:col-span-12'}`}>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 text-slate-400 text-[10px] font-bold uppercase tracking-wider border-b border-slate-100">
                  <th className="py-3 px-4">Tipo</th>
                  <th className="py-3 px-4">Nome / Razão Social</th>
                  <th className="py-3 px-4">Documento</th>
                  <th className="py-3 px-4">Contato</th>
                  <th className="py-3 px-4 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredClients.length > 0 ? (
                  filteredClients.map(client => (
                    <tr 
                      key={client.id}
                      onClick={() => setSelectedClient(client)}
                      className={`hover:bg-slate-50/70 transition-colors cursor-pointer ${selectedClient?.id === client.id ? 'bg-blue-50/40' : ''}`}
                    >
                      <td className="py-3.5 px-4">
                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold ${
                          client.type === 'PF' ? 'bg-teal-50 text-teal-700 border border-teal-200' : 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                        }`}>
                          {client.type === 'PF' ? <UserIcon size={10} /> : <Building size={10} />}
                          {client.type}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 font-semibold text-slate-800">
                        {client.name}
                        {client.tradeName && <span className="block text-xs text-slate-400 font-normal">{client.tradeName}</span>}
                        {client.status === 'Inativo' && <span className="inline-block mt-0.5 text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 border border-slate-200">Inativo</span>}
                      </td>
                      <td className="py-3.5 px-4 text-xs font-mono text-slate-600">{client.document}</td>
                      <td className="py-3.5 px-4 text-xs space-y-0.5">
                        <div className="flex items-center gap-1 text-slate-600">
                          <Phone size={10} />
                          {client.phone}
                        </div>
                        <div className="flex items-center gap-1 text-slate-400">
                          <Mail size={10} />
                          {client.email}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-right" onClick={(e) => e.stopPropagation()}>
                        <div className="flex justify-end gap-1.5">
                          {(
                            <button
                              onClick={() => handleOpenEdit(client)}
                              className="p-1.5 text-slate-500 hover:text-blue-600 bg-slate-50 hover:bg-blue-50 border border-slate-200 hover:border-blue-200 rounded-md transition-all cursor-pointer"
                              title="Editar"
                            >
                              <Edit size={13} />
                            </button>
                          )}
                          {(
                            <button
                              onClick={() => handleDelete(client.id)}
                              className="p-1.5 text-slate-500 hover:text-red-600 bg-slate-50 hover:bg-red-50 border border-slate-200 hover:border-red-200 rounded-md transition-all cursor-pointer"
                              title="Excluir"
                            >
                              <Trash2 size={13} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={5} className="py-12 text-center text-slate-400">
                      <FileMinus size={36} className="mx-auto text-slate-300 mb-2" />
                      <p className="font-semibold text-slate-700">Você ainda não possui clientes cadastrados.</p>
                      <p className="text-xs text-slate-400 mt-1 mb-4">Comece registrando o primeiro cliente (Pessoa Física ou Jurídica) do escritório.</p>
                      {(
                        <button
                          onClick={() => {
                            resetForm();
                            setIsEditMode(false);
                            setIsNewModalOpen(true);
                          }}
                          className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold transition-colors cursor-pointer"
                        >
                          <Plus size={14} /> Novo Cliente
                        </button>
                      )}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Right Column: Dossiê / Detais (5 cols) */}
        {selectedClient && (
          <div className="bg-white rounded-xl border border-slate-200 shadow-xs lg:col-span-6 p-6 flex flex-col gap-6 sticky top-4">
            <div className="flex justify-between items-start border-b border-slate-100 pb-4">
              <div>
                <span className="text-[10px] font-bold text-blue-600 uppercase tracking-wider">Ficha Cadastral</span>
                <h3 className="text-lg font-bold text-slate-900 mt-1">{selectedClient.name}</h3>
                {selectedClient.tradeName && <p className="text-xs text-slate-400">Nome Fantasia: {selectedClient.tradeName}</p>}
              </div>
              <button 
                onClick={() => setSelectedClient(null)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-md hover:bg-slate-50 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            {/* Quick Actions */}
            <div className="flex flex-wrap gap-2">
              {(
                <button 
                  onClick={() => handleOpenEdit(selectedClient)}
                  className="bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Edit size={12} />
                  Editar Dados
                </button>
              )}
              {(
                <button 
                  onClick={() => handleDelete(selectedClient.id)}
                  className="bg-red-50 hover:bg-red-100 border border-red-200 text-red-700 px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Trash2 size={12} />
                  Excluir Cadastro
                </button>
              )}
            </div>

            {/* Detail Tabs inside Drawer */}
            <div className="space-y-4">
              <div className="bg-slate-50 p-4 rounded-xl border border-slate-200/50 space-y-3">
                <h4 className="text-xs font-bold text-slate-800 uppercase">Informações Básicas</h4>
                <div className="grid grid-cols-2 gap-4 text-xs">
                  <div>
                    <span className="text-slate-400 block font-medium">Documento</span>
                    <span className="font-semibold text-slate-800 font-mono">{selectedClient.document}</span>
                  </div>
                  {selectedClient.type === 'PF' ? (
                    <>
                      <div>
                        <span className="text-slate-400 block font-medium">RG</span>
                        <span className="font-semibold text-slate-800">{selectedClient.rg || 'Não informado'}</span>
                      </div>
                      <div>
                        <span className="text-slate-400 block font-medium">Nascimento</span>
                        <span className="font-semibold text-slate-800">
                          {selectedClient.dob ? new Date(selectedClient.dob + 'T12:00:00').toLocaleDateString('pt-BR') : 'Não informado'}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400 block font-medium">Profissão</span>
                        <span className="font-semibold text-slate-800">{selectedClient.profession || 'Não informada'}</span>
                      </div>
                    </>
                  ) : (
                    <>
                      <div>
                        <span className="text-slate-400 block font-medium">Representante Legal</span>
                        <span className="font-semibold text-slate-800">{selectedClient.representativeName || 'Não informado'}</span>
                      </div>
                      <div>
                        <span className="text-slate-400 block font-medium">CPF do Representante</span>
                        <span className="font-semibold text-slate-800 font-mono">{selectedClient.representativeCpf || 'Não informado'}</span>
                      </div>
                    </>
                  )}
                  <div>
                    <span className="text-slate-400 block font-medium">Situação</span>
                    <span className={`font-semibold ${selectedClient.status === 'Inativo' ? 'text-slate-500' : 'text-emerald-700'}`}>{selectedClient.status || 'Ativo'}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block font-medium">E-mail</span>
                    <span className="font-semibold text-slate-800 truncate block" title={selectedClient.email}>{selectedClient.email}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block font-medium">WhatsApp / Tel</span>
                    <span className="font-semibold text-slate-800">{selectedClient.whatsapp || selectedClient.phone}</span>
                  </div>
                </div>
              </div>

              {/* Endereço */}
              <div className="bg-slate-50 p-4 rounded-xl border border-slate-200/50 space-y-3">
                <h4 className="text-xs font-bold text-slate-800 uppercase flex items-center gap-1.5">
                  <MapPin size={12} className="text-slate-500" />
                  Endereço Cadastrado
                </h4>
                <p className="text-xs text-slate-700 leading-relaxed">
                  {selectedClient.address.street}, Nº {selectedClient.address.number}
                  {selectedClient.address.complement && ` (${selectedClient.address.complement})`}
                  <br />
                  {selectedClient.address.district} — {selectedClient.address.city} / {selectedClient.address.state}
                  <br />
                  <span className="text-slate-400 font-mono">CEP: {selectedClient.address.cep}</span>
                </p>
              </div>

              {/* Linked Case Folders */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-extrabold text-slate-500 uppercase flex items-center gap-1.5">
                    <FolderKanban size={13} className="text-blue-600" /> Pastas de Casos Vinculadas
                  </h4>
                  <span className="text-[10px] font-bold text-slate-400">
                    {cases.filter(c => c.clientId === selectedClient.id).length} caso(s)
                  </span>
                </div>
                {cases.filter(c => c.clientId === selectedClient.id).length > 0 ? (
                  <div className="space-y-2">
                    {cases.filter(c => c.clientId === selectedClient.id).map(c => (
                      <div 
                        key={c.id}
                        onClick={() => onNavigateToCase?.(c.id)}
                        className="p-3 bg-white border border-slate-200 hover:border-blue-400 rounded-lg flex items-center justify-between text-xs cursor-pointer transition-all group shadow-2xs"
                      >
                        <div>
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono font-bold text-slate-900 group-hover:text-blue-600 transition-colors">{c.code}</span>
                            <span className="text-[10px] px-1.5 py-0.2 rounded bg-slate-100 text-slate-700 font-semibold">{c.status}</span>
                          </div>
                          <span className="block text-[11px] font-bold text-slate-800 mt-0.5 line-clamp-1">{c.title}</span>
                          <span className="block text-[10px] text-slate-400">{c.area} • Adv: {c.responsibleLawyerName.split(' ')[0]}</span>
                        </div>
                        <div className="flex items-center gap-1 text-blue-600 font-bold text-[11px] shrink-0">
                          <span>Abrir</span>
                          <ChevronRight size={14} className="text-blue-600" />
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-400 italic bg-slate-50 p-2.5 rounded-lg border border-dashed border-slate-200 text-center">
                    Nenhuma pasta de caso vinculada a este cliente.
                  </p>
                )}
              </div>

              {/* Linked Processes */}
              <div className="space-y-2.5">
                <h4 className="text-xs font-extrabold text-slate-500 uppercase">Processos Relacionados</h4>
                {processes.filter(p => p.clientId === selectedClient.id).length > 0 ? (
                  <div className="space-y-2">
                    {processes.filter(p => p.clientId === selectedClient.id).map(p => (
                      <div 
                        key={p.id}
                        onClick={() => onNavigateToProcess(p.id)}
                        className="p-3 bg-white border border-slate-200 hover:border-blue-400 rounded-lg flex items-center justify-between text-xs cursor-pointer transition-all group"
                      >
                        <div>
                          <span className="font-mono font-bold text-slate-800 group-hover:text-blue-600 transition-colors">{p.number}</span>
                          <span className="block text-[10px] text-slate-400 mt-0.5">{p.area} • {p.office}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="bg-blue-50 text-blue-700 text-[9px] font-bold px-1.5 py-0.5 rounded border border-blue-100">
                            {p.status}
                          </span>
                          <ChevronRight size={12} className="text-slate-400" />
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-400 italic bg-slate-50 p-3 rounded-lg border border-dashed border-slate-200 text-center">
                    Nenhum processo cadastrado para este cliente ainda.
                  </p>
                )}
              </div>

              {/* Linked Tasks */}
              <div className="space-y-2.5">
                <h4 className="text-xs font-extrabold text-slate-500 uppercase">Tarefas em Aberto</h4>
                {tasks.filter(t => t.clientId === selectedClient.id && t.status !== 'Concluída').length > 0 ? (
                  <div className="space-y-1.5">
                    {tasks.filter(t => t.clientId === selectedClient.id && t.status !== 'Concluída').map(t => (
                      <div key={t.id} className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg flex justify-between items-center text-xs">
                        <div>
                          <span className="font-bold text-slate-800">{t.title}</span>
                          <span className="block text-[10px] text-slate-400 mt-0.5">Vence em: {new Date(t.dueDate + 'T12:00:00').toLocaleDateString('pt-BR')}</span>
                        </div>
                        <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${
                          t.priority === 'Urgente' ? 'bg-red-50 text-red-700 border border-red-200' :
                          t.priority === 'Alta' ? 'bg-amber-50 text-amber-700 border border-amber-200' :
                          'bg-slate-100 text-slate-700'
                        }`}>
                          {t.priority}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-400 italic bg-slate-50 p-2 rounded-lg text-center">
                    Sem tarefas pendentes vinculadas.
                  </p>
                )}
              </div>

              {/* Pasta no Google Drive (apenas o link) */}
              {selectedClient.driveUrl && (
                <a
                  href={selectedClient.driveUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-blue-600 hover:text-blue-800 underline"
                >
                  Abrir pasta no Google Drive
                </a>
              )}

              {/* Observations */}
              {selectedClient.observations && (
                <div className="bg-amber-50/50 border border-amber-100 p-3 rounded-lg text-xs">
                  <span className="font-bold text-amber-800 block">Observações Internas:</span>
                  <p className="text-slate-700 mt-1">{selectedClient.observations}</p>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Creation Modal */}
      {isNewModalOpen && (
        <div className="fixed inset-0 bg-slate-950/40 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-xl shadow-xl border border-slate-200 max-w-2xl w-full max-h-[90vh] overflow-y-auto">
            <div className="bg-slate-50 px-6 py-4 border-b border-slate-100 flex justify-between items-center">
              <h3 className="font-bold text-slate-900 text-base">
                {isEditMode ? 'Editar Informações do Cliente' : 'Cadastrar Novo Cliente'}
              </h3>
              <button 
                onClick={() => setIsNewModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-md hover:bg-slate-100 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-6">
              {formError && (
                <div className="p-3.5 bg-red-50 border border-red-200 text-red-800 rounded-lg text-xs flex items-center gap-2 font-semibold">
                  <AlertCircle size={14} />
                  {formError}
                </div>
              )}

              {/* Persona Type Picker */}
              <div>
                <label className="text-xs font-bold text-slate-500 uppercase block mb-2">Tipo de Cliente</label>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => { setType('PF'); setFormError(''); }}
                    className={`py-2 px-4 rounded-lg border text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer transition-all ${
                      type === 'PF' 
                        ? 'bg-blue-600 border-blue-600 text-white shadow-xs' 
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <UserIcon size={16} />
                    Pessoa Física
                  </button>
                  <button
                    type="button"
                    onClick={() => { setType('PJ'); setFormError(''); }}
                    className={`py-2 px-4 rounded-lg border text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer transition-all ${
                      type === 'PJ' 
                        ? 'bg-blue-600 border-blue-600 text-white shadow-xs' 
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <Building size={16} />
                    Pessoa Jurídica
                  </button>
                </div>
              </div>

              {/* Basic Fields Section */}
              <div className="space-y-4">
                <h4 className="text-xs font-bold text-slate-800 uppercase border-b border-slate-100 pb-1.5">Dados Principais</h4>
                
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="text-xs font-bold text-slate-500 block mb-1">
                      {type === 'PF' ? 'Nome Completo *' : 'Razão Social *'}
                    </label>
                    <input
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm focus:outline-hidden focus:ring-2 focus:ring-blue-500/20"
                      placeholder={type === 'PF' ? 'Maria de Oliveira Santos' : 'Empresa de Tecnologia Ltda'}
                    />
                  </div>

                  <div>
                    <label className="text-xs font-bold text-slate-500 block mb-1">
                      {type === 'PF' ? 'CPF *' : 'CNPJ *'}
                    </label>
                    <input
                      type="text"
                      required
                      value={document}
                      onChange={(e) => setDocument(e.target.value)}
                      className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm focus:outline-hidden focus:ring-2 focus:ring-blue-500/20"
                      placeholder={type === 'PF' ? '123.456.789-00' : '12.345.678/0001-90'}
                    />
                  </div>

                  {type === 'PF' ? (
                    <>
                      <div>
                        <label className="text-xs font-bold text-slate-500 block mb-1">RG</label>
                        <input
                          type="text"
                          value={rg}
                          onChange={(e) => setRg(e.target.value)}
                          className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                          placeholder="MG-12.345.678"
                        />
                      </div>
                      <div>
                        <label className="text-xs font-bold text-slate-500 block mb-1">Data de Nascimento</label>
                        <input
                          type="date"
                          value={dob}
                          onChange={(e) => setDob(e.target.value)}
                          className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                        />
                      </div>
                      <div>
                        <label className="text-xs font-bold text-slate-500 block mb-1">Profissão</label>
                        <input
                          type="text"
                          value={profession}
                          onChange={(e) => setProfession(e.target.value)}
                          maxLength={120}
                          className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                          placeholder="Ex.: Professora, Autônomo"
                        />
                      </div>
                    </>
                  ) : (
                    <>
                      <div>
                        <label className="text-xs font-bold text-slate-500 block mb-1">Nome Fantasia</label>
                        <input
                          type="text"
                          value={tradeName}
                          onChange={(e) => setTradeName(e.target.value)}
                          className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                          placeholder="TechSolutions"
                        />
                      </div>
                      <div>
                        <label className="text-xs font-bold text-slate-500 block mb-1">Representante Legal</label>
                        <input
                          type="text"
                          value={repName}
                          onChange={(e) => setRepName(e.target.value)}
                          className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                          placeholder="Diretor / Sócio Responsável"
                        />
                      </div>
                      <div>
                        <label className="text-xs font-bold text-slate-500 block mb-1">CPF do Representante</label>
                        <input
                          type="text"
                          value={repCpf}
                          onChange={(e) => setRepCpf(e.target.value)}
                          className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                          placeholder="000.000.000-00"
                        />
                      </div>
                    </>
                  )}
                </div>
              </div>

              {/* Contact Fields Section */}
              <div className="space-y-4">
                <h4 className="text-xs font-bold text-slate-800 uppercase border-b border-slate-100 pb-1.5">Contatos</h4>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="text-xs font-bold text-slate-500 block mb-1">E-mail *</label>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                      placeholder="email@cliente.com"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-slate-500 block mb-1">Telefone Fixo</label>
                    <input
                      type="text"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                      placeholder="(11) 3300-2200"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-slate-500 block mb-1">WhatsApp / Celular</label>
                    <input
                      type="text"
                      value={whatsapp}
                      onChange={(e) => setWhatsapp(e.target.value)}
                      className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                      placeholder="(11) 99999-8888"
                    />
                  </div>
                </div>
              </div>

              {/* Address Fields Section */}
              <div className="space-y-4">
                <h4 className="text-xs font-bold text-slate-800 uppercase border-b border-slate-100 pb-1.5">Endereço</h4>
                
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                  <div>
                    <label className="text-xs font-bold text-slate-500 block mb-1">CEP</label>
                    <input
                      type="text"
                      value={cep}
                      onChange={(e) => setCep(e.target.value)}
                      className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                      placeholder="01234-567"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="text-xs font-bold text-slate-500 block mb-1">Logradouro / Rua</label>
                    <input
                      type="text"
                      value={street}
                      onChange={(e) => setStreet(e.target.value)}
                      className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                      placeholder="Avenida Paulista"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-slate-500 block mb-1">Número</label>
                    <input
                      type="text"
                      value={number}
                      onChange={(e) => setNumber(e.target.value)}
                      className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                      placeholder="1000"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-slate-500 block mb-1">Complemento</label>
                    <input
                      type="text"
                      value={complement}
                      onChange={(e) => setComplement(e.target.value)}
                      className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                      placeholder="Apto / Sala"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-slate-500 block mb-1">Bairro</label>
                    <input
                      type="text"
                      value={district}
                      onChange={(e) => setDistrict(e.target.value)}
                      className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                      placeholder="Bela Vista"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-slate-500 block mb-1">Cidade</label>
                    <input
                      type="text"
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                      placeholder="São Paulo"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-slate-500 block mb-1">UF / Estado</label>
                    <input
                      type="text"
                      value={state}
                      onChange={(e) => setState(e.target.value)}
                      className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                      placeholder="SP"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-500 block mb-1">Situação do cliente</label>
                <select
                  value={clientStatus}
                  onChange={(e) => setClientStatus(e.target.value as ClientStatus)}
                  className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                >
                  <option value="Ativo">Ativo</option>
                  <option value="Inativo">Inativo</option>
                </select>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-500 block mb-1">Link da pasta no Google Drive</label>
                <input
                  type="url"
                  value={driveUrl}
                  onChange={(e) => setDriveUrl(e.target.value)}
                  className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                  placeholder="https://drive.google.com/drive/folders/..."
                />
              </div>

              {/* Observations Section */}
              <div>
                <label className="text-xs font-bold text-slate-500 block mb-1">Observações Internas</label>
                <textarea
                  value={observations}
                  onChange={(e) => setObservations(e.target.value)}
                  className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                  rows={3}
                  placeholder="Informações adicionais importantes..."
                />
              </div>

              {/* Form Actions */}
              <div className="flex justify-end gap-3 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => setIsNewModalOpen(false)}
                  className="px-4 py-2 bg-slate-100 text-slate-700 hover:bg-slate-200 rounded-lg text-xs font-bold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-5 py-2 bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white rounded-lg text-xs font-bold cursor-pointer shadow-xs transition-colors"
                >
                  {isSubmitting ? 'Salvando...' : (isEditMode ? 'Salvar Alterações' : 'Cadastrar Cliente')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Confirmação de Exclusão de Cliente */}
      <ConfirmModal
        isOpen={!!deletingClientId}
        title="Excluir Cadastro do Cliente"
        message="Tem certeza de que deseja remover este cliente do sistema?"
        details="Atenção: Clientes que possuem processos ativos não podem ser excluídos devido às restrições de integridade relacional do escritório."
        confirmLabel="Sim, Excluir Cliente"
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeletingClientId(null)}
      />
    </div>
  );
}
