import { User, UserSession } from '../types';

// Sistema de usuário único: o advogado titular tem acesso total. O controle real de acesso
// é feito pelo Firebase Auth e pelas regras do Firestore (claim de proprietário), não pela interface.

// Gerenciador de Sessão Ativa
const SESSION_KEY = 'lexflow_auth_session';

export function getActiveSession(): UserSession | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const session: UserSession = JSON.parse(raw);
    if (new Date(session.expiresAt).getTime() < Date.now()) {
      localStorage.removeItem(SESSION_KEY);
      localStorage.removeItem('lexflow_admin_token');
      localStorage.removeItem('lexflow_staff_token');
      return null;
    }
    return session;
  } catch {
    return null;
  }
}

export function saveSession(user: User): UserSession {
  // Sessão válida por 8 horas
  const expiresAt = new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString();
  const token = `sess_${Math.random().toString(36).substring(2)}_${Date.now()}`;
  const session: UserSession = {
    token,
    user,
    expiresAt
  };
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));

  // Remove credenciais locais incompatíveis com o novo contexto de sessão.
  // Nota arquitetural: A credencial compartilhada do backend é uma limitação da arquitetura local e não equivale a autenticação individual.
  if (user.role !== 'Administrador') {
    localStorage.removeItem('lexflow_admin_token');
  }
  if (user.role !== 'Administrador' && user.role !== 'Advogado' && user.role !== 'Assistente') {
    localStorage.removeItem('lexflow_staff_token');
  }

  return session;
}

export function clearSession(): void {
  localStorage.removeItem(SESSION_KEY);
  localStorage.removeItem('lexflow_admin_token');
  localStorage.removeItem('lexflow_staff_token');
}
