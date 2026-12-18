import React, { useState, useMemo } from 'react';
import { PieChart as PieChartIcon } from 'lucide-react';

export interface ExpenseCategoryData {
  name: string;
  value: number;
}

interface ExpenseDoughnutChartProps {
  categories: ExpenseCategoryData[];
  totalValue: number;
  formatCurrency: (val: number) => string;
  periodLabel?: string;
}

// Mapeamento de cores padronizadas e elegantes para categorias jurídicas e administrativas
const CATEGORY_COLOR_MAP: Record<string, string> = {
  'Aluguel / Infraestrutura': '#f43f5e', // Rose-500
  'Software / Tecnologia': '#6366f1', // Indigo-500
  'Taxas e Custas Processuais': '#f59e0b', // Amber-500
  'Custas Processuais': '#ef4444', // Red-500
  'Salários e Encargos': '#8b5cf6', // Purple-500
  'Livros e Material de Estudo': '#06b6d4', // Cyan-500
  'Outros Administrativos': '#64748b', // Slate-500
  'Honorários Periciais': '#ec4899', // Pink-500
  'Marketing Jurídico': '#3b82f6', // Blue-500
  'Impostos e Tributos': '#dc2626', // Red-600
};

// Paleta rotativa de reserva para categorias adicionadas dinamicamente
const FALLBACK_PALETTE = [
  '#f43f5e',
  '#6366f1',
  '#f59e0b',
  '#06b6d4',
  '#8b5cf6',
  '#10b981',
  '#ec4899',
  '#3b82f6',
  '#f97316',
  '#64748b',
];

export function getCategoryColor(categoryName: string, index: number): string {
  if (CATEGORY_COLOR_MAP[categoryName]) {
    return CATEGORY_COLOR_MAP[categoryName];
  }
  return FALLBACK_PALETTE[index % FALLBACK_PALETTE.length];
}

export default function ExpenseDoughnutChart({
  categories,
  totalValue,
  formatCurrency,
  periodLabel = 'Período Ativo'
}: ExpenseDoughnutChartProps) {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const [tooltipData, setTooltipData] = useState<{
    visible: boolean;
    x: number;
    y: number;
    name: string;
    value: number;
    percent: number;
    color: string;
  } | null>(null);

  // Ordena categorias por valor decrescente para um gráfico limpo e visualmente harmônico
  const sortedCategories = useMemo(() => {
    return [...categories].sort((a, b) => b.value - a.value);
  }, [categories]);

  // Se não houver despesas ou total for zero
  if (sortedCategories.length === 0 || totalValue <= 0) {
    return (
      <div className="py-12 flex flex-col items-center justify-center text-center text-slate-400">
        <div className="w-14 h-14 rounded-2xl bg-slate-100 flex items-center justify-center text-slate-400 mb-3 border border-slate-200">
          <PieChartIcon size={24} />
        </div>
        <p className="text-xs font-bold text-slate-700">Nenhuma despesa registrada</p>
        <p className="text-[11px] text-slate-400 mt-0.5">
          Não há lançamentos de despesa no período selecionado para o cálculo do rateio.
        </p>
      </div>
    );
  }

  // Dimensões do gráfico SVG
  const size = 240;
  const cx = size / 2;
  const cy = size / 2;
  const rOutBase = 95;
  const rInBase = 63;

  // Cálculo das fatias
  const slices = sortedCategories.map((cat, idx) => {
    const percent = (cat.value / totalValue) * 100;
    const color = getCategoryColor(cat.name, idx);
    return {
      ...cat,
      index: idx,
      percent,
      color,
    };
  });

  // Função para desenhar arcos da rosca
  const isSingle = slices.length === 1;
  const gapDeg = isSingle ? 0 : 2; // Pequeno espaçamento estético entre fatias
  let accumulatedAngle = 0;

  const slicePaths = slices.map((slice) => {
    const sweepAngle = (slice.value / totalValue) * 360;
    const startAngle = accumulatedAngle + (gapDeg > 0 ? gapDeg / 2 : 0);
    const endAngle = accumulatedAngle + sweepAngle - (gapDeg > 0 ? gapDeg / 2 : 0);
    accumulatedAngle += sweepAngle;

    const isHovered = hoveredIndex === slice.index;
    const rOut = isHovered ? rOutBase + 4 : rOutBase;
    const rIn = isHovered ? rInBase - 2 : rInBase;

    let pathD = '';

    if (isSingle) {
      // Rosca completa com 1 categoria (360 graus)
      pathD = `M ${cx} ${cy - rOut} ` +
        `A ${rOut} ${rOut} 0 1 1 ${cx} ${cy + rOut} ` +
        `A ${rOut} ${rOut} 0 1 1 ${cx} ${cy - rOut} ` +
        `M ${cx} ${cy - rIn} ` +
        `A ${rIn} ${rIn} 0 1 0 ${cx} ${cy + rIn} ` +
        `A ${rIn} ${rIn} 0 1 0 ${cx} ${cy - rIn} Z`;
    } else {
      const effectiveEnd = Math.max(startAngle + 0.5, endAngle);
      const startRad = ((startAngle - 90) * Math.PI) / 180;
      const endRad = ((effectiveEnd - 90) * Math.PI) / 180;

      const x1 = cx + rOut * Math.cos(startRad);
      const y1 = cy + rOut * Math.sin(startRad);
      const x2 = cx + rOut * Math.cos(endRad);
      const y2 = cy + rOut * Math.sin(endRad);
      const x3 = cx + rIn * Math.cos(endRad);
      const y3 = cy + rIn * Math.sin(endRad);
      const x4 = cx + rIn * Math.cos(startRad);
      const y4 = cy + rIn * Math.sin(startRad);

      const largeArc = (effectiveEnd - startAngle) > 180 ? 1 : 0;

      pathD = `M ${x1.toFixed(2)} ${y1.toFixed(2)} ` +
        `A ${rOut} ${rOut} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} ` +
        `L ${x3.toFixed(2)} ${y3.toFixed(2)} ` +
        `A ${rIn} ${rIn} 0 ${largeArc} 0 ${x4.toFixed(2)} ${y4.toFixed(2)} Z`;
    }

    return {
      ...slice,
      pathD,
      isHovered,
    };
  });

  const updateTooltipCoords = (idx: number, e: React.MouseEvent) => {
    const slice = slices[idx];
    const container = e.currentTarget.closest('.relative');
    if (container) {
      const rect = container.getBoundingClientRect();
      setTooltipData({
        visible: true,
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
        name: slice.name,
        value: slice.value,
        percent: slice.percent,
        color: slice.color,
      });
    }
  };

  const handleMouseEnter = (idx: number, e: React.MouseEvent) => {
    setHoveredIndex(idx);
    updateTooltipCoords(idx, e);
  };

  const handleMouseMove = (idx: number, e: React.MouseEvent) => {
    updateTooltipCoords(idx, e);
  };

  const handleMouseLeave = () => {
    setHoveredIndex(null);
    setTooltipData(null);
  };

  return (
    <div className="flex flex-col items-center w-full">
      {/* Contêiner da Rosca com Centro e Tooltip Dinâmico */}
      <div className="relative flex items-center justify-center my-2">
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          className="overflow-visible select-none transition-transform"
        >
          <g>
            {slicePaths.map((slice) => {
              const opacity = hoveredIndex === null || hoveredIndex === slice.index ? 1 : 0.45;
              return (
                <path
                  key={slice.name}
                  d={slice.pathD}
                  fill={slice.color}
                  opacity={opacity}
                  className="cursor-pointer transition-all duration-200 hover:filter hover:drop-shadow-md"
                  onMouseEnter={(e) => handleMouseEnter(slice.index, e)}
                  onMouseMove={(e) => handleMouseMove(slice.index, e)}
                  onMouseLeave={handleMouseLeave}
                  style={{
                    transformOrigin: `${cx}px ${cy}px`,
                  }}
                />
              );
            })}
          </g>
        </svg>

        {/* Centro da Rosca: Exibe o Valor Total das Despesas no Período */}
        <div
          className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-center px-4"
          style={{
            width: `${rInBase * 2 - 4}px`,
            height: `${rInBase * 2 - 4}px`,
            top: '50%',
            left: '50%',
            transform: 'translate(-50%, -50%)',
          }}
        >
          <span className="text-[9px] font-black uppercase tracking-wider text-slate-400">
            Total Despesas
          </span>
          <span
            className="text-base sm:text-lg font-black text-slate-900 tracking-tight leading-tight mt-0.5"
            title={`Total de despesas: ${formatCurrency(totalValue)}`}
          >
            {formatCurrency(totalValue)}
          </span>
          <span className="text-[9px] text-slate-400 font-semibold mt-0.5 truncate max-w-full">
            {periodLabel}
          </span>
        </div>

        {/* Tooltip Dinâmico com Categoria, Valor e Percentual ao Passar o Cursor */}
        {tooltipData && tooltipData.visible && (
          <div
            className="absolute z-20 pointer-events-none bg-slate-900 text-white rounded-lg px-3 py-2 text-xs shadow-xl border border-slate-700 -translate-x-1/2 -translate-y-full mb-3 whitespace-nowrap transition-all duration-75"
            style={{
              left: `${tooltipData.x}px`,
              top: `${tooltipData.y}px`,
            }}
          >
            <div className="flex items-center gap-1.5 font-bold mb-0.5">
              <span
                className="w-2.5 h-2.5 rounded-full inline-block shrink-0"
                style={{ backgroundColor: tooltipData.color }}
              />
              <span className="text-slate-100">{tooltipData.name}</span>
            </div>
            <div className="flex items-center justify-between gap-3 text-[11px] text-slate-300 font-medium">
              <span>{formatCurrency(tooltipData.value)}</span>
              <span className="font-bold text-emerald-400 bg-slate-800 px-1.5 py-0.2 rounded">
                {tooltipData.percent.toFixed(1)}%
              </span>
            </div>
            {/* Seta do tooltip */}
            <div className="absolute left-1/2 -bottom-1 -translate-x-1/2 w-2 h-2 bg-slate-900 rotate-45 border-r border-b border-slate-700" />
          </div>
        )}
      </div>

      {/* Legenda com Cores, Nomes das Categorias, Valores e Percentuais */}
      <div className="w-full mt-4 pt-3 border-t border-slate-100">
        <div className="max-h-48 overflow-y-auto space-y-2 pr-1 custom-scrollbar">
          {slices.map((slice) => {
            const isHovered = hoveredIndex === slice.index;
            return (
              <div
                key={slice.name}
                onMouseEnter={(e) => {
                  setHoveredIndex(slice.index);
                }}
                onMouseLeave={handleMouseLeave}
                className={`flex items-center justify-between p-2 rounded-lg text-xs cursor-pointer transition-all ${
                  isHovered
                    ? 'bg-slate-100 ring-1 ring-slate-300 shadow-xs'
                    : 'hover:bg-slate-50 text-slate-700'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0 pr-2">
                  <span
                    className="w-3 h-3 rounded-md shrink-0 shadow-xs transition-transform"
                    style={{
                      backgroundColor: slice.color,
                      transform: isHovered ? 'scale(1.2)' : 'scale(1)',
                    }}
                  />
                  <span
                    className="font-medium text-slate-800 truncate"
                    title={slice.name}
                  >
                    {slice.name}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-bold text-slate-900">
                    {formatCurrency(slice.value)}
                  </span>
                  <span className="text-[10px] font-bold text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded-full border border-slate-200">
                    {slice.percent.toFixed(1)}%
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
