import React, { useEffect, useRef, useState } from 'react';
import { Scale, ShieldAlert } from 'lucide-react';
import { PublicPortalData } from '../types';
import PortalCliente from './PortalCliente';

export interface PortalPublicRouteProps {
  token: string;
  isAuthenticatedUser: boolean;
  onExitPortal: () => void;
}

export default function PortalPublicRoute({
  token,
  isAuthenticatedUser,
  onExitPortal
}: PortalPublicRouteProps) {
  const [portalLoading, setPortalLoading] = useState<boolean>(true);
  const [portalData, setPortalData] = useState<PublicPortalData | null>(null);
  const [portalError, setPortalError] = useState<string | null>(null);
  const requestSeqRef = useRef<number>(0);

  // Consulta remota ao endpoint serverless/backend com limpeza imediata de estado anterior,
  // AbortController e guarda monotônica contra respostas fora de ordem (race condition).
  useEffect(() => {
    const requestSeq = ++requestSeqRef.current;
    let isMounted = true;
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;

    setPortalData(null);
    setPortalError(null);
    setPortalLoading(true);

    fetch(
      `/api/portal/${encodeURIComponent(token)}`,
      {
        ...(controller ? { signal: controller.signal } : {}),
        method: 'GET',
        cache: 'no-store',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        headers: { Accept: 'application/json' }
      }
    )
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!isMounted || requestSeq !== requestSeqRef.current) return;
        if (res.ok && body?.success && body?.data) {
          setPortalError(null);
          setPortalData(body.data);
        } else {
          setPortalData(null);
          setPortalError(body?.message || 'Link exclusivo de acompanhamento não encontrado ou expirado.');
        }
      })
      .catch((err: any) => {
        if (!isMounted || requestSeq !== requestSeqRef.current || err?.name === 'AbortError') return;
        setPortalData(null);
        setPortalError('Não foi possível estabelecer conexão segura com o servidor do LexFlow.');
      })
      .finally(() => {
        if (isMounted && requestSeq === requestSeqRef.current) {
          setPortalLoading(false);
        }
      });

    return () => {
      isMounted = false;
      controller?.abort();
    };
  }, [token]);

  if (portalLoading) {
    return (
      <div className="min-h-screen bg-slate-950 text-white flex flex-col items-center justify-center p-6 text-center">
        <div className="max-w-md bg-slate-900 border border-slate-800 p-8 rounded-2xl shadow-2xl space-y-4">
          <div className="w-12 h-12 bg-blue-950 text-blue-400 border border-blue-800 rounded-xl flex items-center justify-center mx-auto">
            <Scale size={24} className="animate-pulse" />
          </div>
          <h2 className="text-lg font-bold text-white">LexFlow</h2>
          <p className="text-xs text-slate-400">Verificando autorização de acesso ao processo...</p>
        </div>
      </div>
    );
  }

  if (portalData) {
    return (
      <PortalCliente
        portalData={portalData}
        onBackToApp={isAuthenticatedUser ? onExitPortal : undefined}
      />
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-white flex flex-col items-center justify-center p-6 text-center">
      <div className="max-w-md bg-slate-900 border border-slate-800 p-8 rounded-2xl shadow-2xl space-y-4">
        <div className="w-12 h-12 bg-red-950/80 text-red-400 border border-red-800 rounded-xl flex items-center justify-center mx-auto">
          <ShieldAlert size={28} />
        </div>
        <h2 className="text-xl font-bold text-white">Acesso Inválido ou Link Expirado</h2>
        <p className="text-xs text-slate-400 leading-relaxed">
          {portalError ||
            'O link exclusivo de acompanhamento não existe, expirou ou foi revogado por determinação do escritório responsável.'}
        </p>
        <button
          onClick={onExitPortal}
          className="mt-4 bg-blue-600 hover:bg-blue-500 text-white px-5 py-2.5 rounded-xl text-xs font-bold cursor-pointer transition-colors"
        >
          {isAuthenticatedUser ? 'Retornar ao Painel Administrativo' : 'Voltar ao Início'}
        </button>
      </div>
    </div>
  );
}
