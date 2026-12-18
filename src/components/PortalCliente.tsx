import React from 'react';
import { PublicPortalData } from '../types';
import { Scale, Calendar, Clock, MapPin, ShieldAlert, CheckCircle2, MessageSquare, Phone, Mail, FileText, ArrowLeft } from 'lucide-react';

interface PortalClienteProps {
  // O componente público aceita exclusivamente o DTO sanitizado pelo backend.
  // Dados brutos de Process/Client/Movement não podem ser injetados diretamente na tela.
  portalData: PublicPortalData;
  onBackToApp?: () => void;
}

function normalizeWhatsAppUrl(raw?: string): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 10) return null;
  const withCountry = digits.length <= 11 && !digits.startsWith('55') ? `55${digits}` : digits;
  return `https://wa.me/${withCountry}`;
}

function getSafeExternalUrl(raw?: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  return null;
}

export function formatPortalDate(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return 'Data não informada';
  const trimmed = raw.trim();
  if (!trimmed) return 'Data não informada';

  const pureDateMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  let parsed: Date;
  if (pureDateMatch) {
    const year = Number(pureDateMatch[1]);
    const month = Number(pureDateMatch[2]);
    const day = Number(pureDateMatch[3]);
    parsed = new Date(year, month - 1, day, 12, 0, 0);
    if (
      Number.isNaN(parsed.getTime()) ||
      parsed.getFullYear() !== year ||
      parsed.getMonth() !== month - 1 ||
      parsed.getDate() !== day
    ) {
      return 'Data não informada';
    }
  } else {
    parsed = new Date(trimmed);
    if (Number.isNaN(parsed.getTime())) {
      return 'Data não informada';
    }
  }

  const formatted = parsed.toLocaleDateString('pt-BR');
  return formatted && formatted !== 'Invalid Date' ? formatted : 'Data não informada';
}

export default function PortalCliente({ portalData, onBackToApp }: PortalClienteProps) {
  // Todos os dados desta tela são recebidos exclusivamente do DTO público sanitizado no backend.
  const clientName = portalData.clientName;
  const processNumber = portalData.processNumber;
  const processStatus = portalData.status;
  const processArea = portalData.area;
  const processCourt = portalData.court;
  const processComarca = portalData.comarca;
  const processInstance = portalData.instance || 'Não informada';
  const processSubject = portalData.subject || '';
  const processOffice = portalData.office || 'Vara / Órgão não informado';
  const distributionDate = portalData.distributionDate;
  const visibleMovements = portalData.movements;

  const latestMovement = visibleMovements[0];

  const lawyerName = portalData.responsibleLawyer.name || 'Advogado Responsável';
  const lawyerOab = portalData.responsibleLawyer.oab;
  const lawyerEmail = portalData.officeInfo?.email || portalData.responsibleLawyer.email || 'E-mail institucional não informado';
  const lawyerPhone = portalData.officeInfo?.phone || portalData.responsibleLawyer.phone || 'Telefone não informado';

  const officeDisplayName = portalData?.officeInfo?.officeName || 'Escritório Responsável';
  const officeAddress = portalData?.officeInfo?.formattedAddress || 'Endereço institucional não informado';
  const welcomeMessage = portalData?.officeInfo?.welcomeMessage || 'Aqui você acompanha o andamento do seu processo com segurança e transparência.';
  const whatsappUrl = normalizeWhatsAppUrl(portalData?.officeInfo?.whatsapp);
  const privacyPolicyUrl = getSafeExternalUrl(portalData?.officeInfo?.privacyPolicyUrl);
  const currentYear = new Date().getFullYear();

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 font-sans flex flex-col">
      {/* Top Banner indicating Simulation */}
      {onBackToApp && (
        <div className="bg-amber-500 text-slate-950 px-4 py-2 text-xs font-semibold flex items-center justify-between shadow-inner">
          <div className="flex items-center gap-2">
            <ShieldAlert size={14} />
            <span>MODO DE SIMULAÇÃO: Você está visualizando o Portal do Cliente através do link exclusivo de acompanhamento.</span>
          </div>
          <button 
            onClick={onBackToApp} 
            className="bg-slate-900 text-white px-2.5 py-1 rounded hover:bg-slate-800 transition-colors flex items-center gap-1 cursor-pointer"
          >
            <ArrowLeft size={12} />
            Voltar ao Painel
          </button>
        </div>
      )}

      {/* Header */}
      <header className="bg-slate-900 text-white py-6 border-b border-slate-800 shadow-sm">
        <div className="max-w-4xl mx-auto px-4 flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-blue-600 rounded-lg text-white">
              <Scale size={24} />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight">LexFlow</h1>
              <p className="text-xs text-slate-400">Portal de Acompanhamento Processual</p>
            </div>
          </div>
          <div className="flex items-center gap-2 text-xs bg-slate-800/80 px-3 py-1.5 rounded-full text-slate-300 border border-slate-700">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
            Conexão Criptografada (SSL)
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-4xl mx-auto px-4 py-8 w-full">
        {/* Welcome Block */}
        <div className="bg-white rounded-xl p-6 border border-slate-200/80 shadow-xs mb-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <span className="text-xs font-semibold text-blue-600 uppercase tracking-wider">Acesso Exclusivo</span>
              <h2 className="text-2xl font-bold text-slate-800 mt-1">Olá, {clientName}</h2>
              <p className="text-sm text-slate-500 mt-0.5">{welcomeMessage}</p>
            </div>
            <div className="flex flex-col items-end text-right">
              <span className="text-xs text-slate-400">Último acesso</span>
              <span className="text-xs font-semibold text-slate-700">Hoje, às {new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span>
            </div>
          </div>
        </div>

        {/* Process General Info Card */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden mb-6">
          <div className="bg-slate-50 px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <span className="text-xs text-slate-500 font-medium">PROCESSO Nº</span>
              <div className="text-lg font-bold text-slate-800 font-mono tracking-tight">{processNumber}</div>
              {processSubject && (
                <p className="text-xs text-slate-600 mt-0.5">{processSubject}</p>
              )}
            </div>
            <div className="flex items-center gap-2">
              <span className={`px-3 py-1 rounded-full text-xs font-semibold ${
                processStatus === 'Em andamento' ? 'bg-blue-50 text-blue-700 border border-blue-200' :
                processStatus === 'Encerrado' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' :
                processStatus === 'Aguardando decisão' ? 'bg-amber-50 text-amber-700 border border-amber-200' :
                'bg-slate-100 text-slate-700 border border-slate-200'
              }`}>
                {processStatus}
              </span>
            </div>
          </div>

          <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="space-y-4">
              <div className="flex items-start gap-3">
                <div className="p-2 bg-slate-100 rounded-lg text-slate-500 mt-0.5">
                  <Scale size={16} />
                </div>
                <div>
                  <h4 className="text-xs text-slate-400 font-semibold uppercase">Área do Direito</h4>
                  <p className="text-sm font-medium text-slate-800">{processArea}</p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <div className="p-2 bg-slate-100 rounded-lg text-slate-500 mt-0.5">
                  <MapPin size={16} />
                </div>
                <div>
                  <h4 className="text-xs text-slate-400 font-semibold uppercase">Tribunal / Comarca / Instância</h4>
                  <p className="text-sm font-medium text-slate-800">
                    {processCourt}{processComarca ? ` — ${processComarca}` : ''} ({processInstance})
                  </p>
                </div>
              </div>
            </div>

            <div className="space-y-4">
              <div className="flex items-start gap-3">
                <div className="p-2 bg-slate-100 rounded-lg text-slate-500 mt-0.5">
                  <FileText size={16} />
                </div>
                <div>
                  <h4 className="text-xs text-slate-400 font-semibold uppercase">Vara / Órgão</h4>
                  <p className="text-sm font-medium text-slate-800">{processOffice}</p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <div className="p-2 bg-slate-100 rounded-lg text-slate-500 mt-0.5">
                  <Calendar size={16} />
                </div>
                <div>
                  <h4 className="text-xs text-slate-400 font-semibold uppercase">Data de Início (Distribuição)</h4>
                  <p className="text-sm font-medium text-slate-800">
                    {formatPortalDate(distributionDate)}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Latest Update Block */}
        {latestMovement ? (
          <div className="bg-emerald-50/50 border border-emerald-100 rounded-xl p-5 mb-6 flex gap-4 items-start">
            <div className="p-2 bg-emerald-500 text-white rounded-lg">
              <CheckCircle2 size={18} />
            </div>
            <div>
              <span className="text-xs font-semibold text-emerald-700 uppercase tracking-wider">Última atualização do processo</span>
              <h3 className="text-base font-bold text-slate-800 mt-0.5">{latestMovement.title}</h3>
              <p className="text-sm text-slate-600 mt-1">{latestMovement.description}</p>
              <div className="text-xs text-slate-400 mt-2 font-medium flex items-center gap-1.5">
                <Clock size={12} />
                Atualizado em {formatPortalDate(latestMovement.date)}
              </div>
            </div>
          </div>
        ) : (
          <div className="bg-slate-100 border border-slate-200 rounded-xl p-6 mb-6 text-center text-slate-500">
            Nenhuma atualização processual visível cadastrada para este processo ainda.
          </div>
        )}

        {/* Timeline of events */}
        <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-xs mb-6">
          <h3 className="text-lg font-bold text-slate-800 mb-6 flex items-center gap-2">
            <Clock size={18} className="text-blue-600" />
            Histórico de Movimentações
          </h3>

          {visibleMovements.length > 0 ? (
            <div className="relative border-l-2 border-slate-100 ml-3 pl-6 space-y-6">
              {visibleMovements.map((movement, index) => (
                <div key={movement.id} className="relative">
                  {/* Point */}
                  <span className={`absolute -left-[31px] top-1.5 flex h-4 w-4 items-center justify-center rounded-full border-2 ${
                    index === 0 
                      ? 'bg-blue-600 border-blue-600 ring-4 ring-blue-50' 
                      : 'bg-white border-slate-300'
                  }`} />
                  
                  <div>
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                      <h4 className="text-sm font-bold text-slate-800">{movement.title}</h4>
                      <span className="text-xs text-slate-400 bg-slate-50 px-2 py-0.5 rounded border border-slate-200 w-fit">
                        {formatPortalDate(movement.date)}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-1 bg-slate-50/50 p-2 rounded-lg border border-slate-100">{movement.type}</p>
                    <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">{movement.description}</p>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-slate-500 text-center py-4">Aguardando as próximas publicações do tribunal.</p>
          )}
        </div>

        {/* Lawyer Contact Info Card */}
        <div className="bg-white rounded-xl border border-slate-200/80 p-6 shadow-xs grid grid-cols-1 md:grid-cols-2 gap-6">
          <div>
            <h3 className="text-lg font-bold text-slate-800 mb-2">Seu Advogado Responsável</h3>
            <p className="text-sm text-slate-500">Em caso de dúvidas sobre o andamento do seu processo ou para envio de novos documentos, entre em contato diretamente.</p>
            
            <div className="mt-4 space-y-3">
              <div className="flex items-center gap-2.5 text-sm text-slate-700">
                <Phone size={16} className="text-blue-600 shrink-0" />
                <span>{lawyerPhone}</span>
              </div>
              <div className="flex items-center gap-2.5 text-sm text-slate-700">
                <Mail size={16} className="text-blue-600 shrink-0" />
                <span>{lawyerEmail}</span>
              </div>
              <div className="flex items-center gap-2.5 text-sm text-slate-700">
                <MapPin size={16} className="text-blue-600 shrink-0" />
                <span>{officeAddress}</span>
              </div>
            </div>
          </div>

          <div className="flex flex-col justify-center items-stretch md:items-end gap-3 bg-slate-50 p-4 rounded-xl border border-slate-200/60">
            <div className="text-center md:text-right w-full">
              <span className="text-xs text-slate-400 font-semibold uppercase">Atendimento Rápido</span>
              <p className="text-base font-bold text-slate-800">{lawyerName}</p>
              {lawyerOab && (
                <p className="text-xs text-slate-500">{lawyerOab}</p>
              )}
            </div>
            {whatsappUrl ? (
              <a 
                href={whatsappUrl} 
                target="_blank" 
                rel="noopener noreferrer"
                className="bg-emerald-600 text-white font-semibold text-sm px-4 py-2.5 rounded-lg hover:bg-emerald-700 transition-colors flex items-center justify-center gap-2 shadow-xs cursor-pointer text-center"
              >
                <MessageSquare size={16} />
                Enviar Mensagem via WhatsApp
              </a>
            ) : (
              <span className="bg-slate-200 text-slate-600 font-semibold text-xs px-4 py-2.5 rounded-lg flex items-center justify-center gap-2 text-center">
                <MessageSquare size={15} />
                WhatsApp institucional não configurado
              </span>
            )}
            <span className="text-[10px] text-slate-400 text-center md:text-right w-full">Disponível em horário comercial</span>
          </div>
        </div>
      </main>

      {/* Footer & LGPD */}
      <footer className="bg-slate-900 text-slate-400 py-8 border-t border-slate-800 text-xs mt-12">
        <div className="max-w-4xl mx-auto px-4 flex flex-col md:flex-row justify-between items-center gap-4">
          <div className="text-center md:text-left">
            <p className="font-bold text-slate-300">LexFlow - Tecnologia Jurídica</p>
            <p className="mt-1">© {currentYear} {officeDisplayName}. Todos os direitos reservados.</p>
          </div>
          <div className="flex items-center gap-4">
            <span className="hover:text-white transition-colors">Termos de Uso</span>
            <span className="text-slate-700">•</span>
            {privacyPolicyUrl ? (
              <a
                href={privacyPolicyUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-white transition-colors cursor-pointer"
              >
                Política de Privacidade (LGPD)
              </a>
            ) : (
              <span className="hover:text-white transition-colors">Política de Privacidade (LGPD)</span>
            )}
            <span className="text-slate-700">•</span>
            <span className="flex items-center gap-1 text-slate-300">
              <FileText size={12} />
              LGPD Regularizado
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}
