import React from 'react';

// Indicador de carregamento das telas sob demanda
export function ScreenLoading() {
  return (
    <div className="flex items-center justify-center py-24 text-sm font-semibold text-slate-400" role="status" aria-live="polite">
      Carregando...
    </div>
  );
}

// Botão de navegação lateral
export function SidebarBtn({
  active,
  icon,
  label,
  collapsed,
  onClick
}: {
  active: boolean;
  icon: React.ReactNode;
  label: string;
  collapsed: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={`w-full py-2.5 px-3.5 flex items-center gap-3 transition-colors cursor-pointer text-xs font-semibold rounded-lg ${
        active 
          ? 'bg-blue-600 text-white font-bold shadow-xs' 
          : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
      }`}
      title={collapsed ? label : undefined}
    >
      <span className={active ? 'text-white' : 'text-slate-400'}>{icon}</span>
      {!collapsed && <span className="truncate">{label}</span>}
    </button>
  );
}
