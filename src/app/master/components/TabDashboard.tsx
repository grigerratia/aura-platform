'use client';

import React from 'react';
import {
  Store,
  Users,
  DollarSign,
  TrendingUp,
  ShieldCheck,
  Clock,
  ArrowRight,
  Receipt,
  TrendingDown,
  SlidersHorizontal,
} from 'lucide-react';

export interface MasterOverviewStats {
  stores: number;
  verifiedStores: number;
  pendingStores: number;
  suspendedStores: number;
  pendingStoreRequests: number;
  users: number;
  merchantUsers: number;
  buyerUsers: number;
  blockedUsersCount: number;
  subscriptionRevenue: number;
  realAuraFeesUSD: number;
  totalRevenueUSD: number;
  completedGMV: number;
  completedOrdersCount: number;
  spidiPaidCount: number;
  free3hCount: number;
}

export default function TabDashboard({
  stats,
  onNavigateTab,
}: {
  stats: MasterOverviewStats;
  onNavigateTab?: (tab: string) => void;
}) {
  const needsStoreReview = (stats.pendingStores || 0) > 0;
  const needsRequestReview = (stats.pendingStoreRequests || 0) > 0;

  return (
    <div className="aura-master-stores">
      <div className="aura-master-pagehead">
        <div>
          <h2 className="aura-master-pagehead__title">Resumen operativo</h2>
          <p className="aura-master-pagehead__sub">
            Estado real de comercios, usuarios y operaciones confirmadas.
          </p>
        </div>
      </div>

      {/* Alertas accionables (solo aparecen cuando hay algo real por revisar) */}
      {(needsStoreReview || needsRequestReview) && (
        <div className="aura-master-alerts">
          {needsStoreReview && (
            <div className="aura-master-alert">
              <div className="aura-master-alert__l">
                <ShieldCheck size={17} />
                <div>
                  <strong>
                    {stats.pendingStores}{' '}
                    {stats.pendingStores === 1 ? 'tienda por verificar' : 'tiendas por verificar'}
                  </strong>
                  <span>No aparecen en portada hasta que las apruebes.</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigateTab?.('stores')}
                className="aura-master-btn aura-master-btn--ok"
              >
                <span>Revisar tiendas</span>
                <ArrowRight size={13} />
              </button>
            </div>
          )}

          {needsRequestReview && (
            <div className="aura-master-alert">
              <div className="aura-master-alert__l">
                <Clock size={17} />
                <div>
                  <strong>
                    {stats.pendingStoreRequests}{' '}
                    {stats.pendingStoreRequests === 1
                      ? 'solicitud de cambio pendiente'
                      : 'solicitudes de cambio pendientes'}
                  </strong>
                  <span>Solicitudes de Cashea, ubicación o WhatsApp esperando aprobación.</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigateTab?.('stores')}
                className="aura-master-btn aura-master-btn--active"
              >
                <span>Abrir solicitudes</span>
                <ArrowRight size={13} />
              </button>
            </div>
          )}
        </div>
      )}

      {/* 4 KPIs reales */}
      <div className="aura-master-kpi-grid">
        <div className="aura-master-kpi">
          <div className="aura-master-kpi__top">
            <span className="aura-master-kpi__k">Tiendas verificadas</span>
            <Store size={15} />
          </div>
          <strong className="aura-master-kpi__v">{stats.verifiedStores}</strong>
          <span className="aura-master-kpi__sub">
            {stats.pendingStores} pendientes · {stats.suspendedStores} pausadas
          </span>
        </div>

        <div className="aura-master-kpi">
          <div className="aura-master-kpi__top">
            <span className="aura-master-kpi__k">Ingresos Aura reales</span>
            <DollarSign size={15} />
          </div>
          <strong className="aura-master-kpi__v">
            ${Number(stats.totalRevenueUSD || 0).toFixed(2)} USD
          </strong>
          <span className="aura-master-kpi__sub">
            Planes ${Number(stats.subscriptionRevenue || 0).toFixed(2)} · SPIDI $
            {Number(stats.realAuraFeesUSD || 0).toFixed(2)}
          </span>
        </div>

        <div className="aura-master-kpi">
          <div className="aura-master-kpi__top">
            <span className="aura-master-kpi__k">Volumen concretado</span>
            <TrendingUp size={15} />
          </div>
          <strong className="aura-master-kpi__v">
            ${Number(stats.completedGMV || 0).toFixed(2)} USD
          </strong>
          <span className="aura-master-kpi__sub">
            {stats.completedOrdersCount} entregas · {stats.free3hCount} retiros 3h
          </span>
        </div>

        <div className="aura-master-kpi">
          <div className="aura-master-kpi__top">
            <span className="aura-master-kpi__k">Usuarios</span>
            <Users size={15} />
          </div>
          <strong className="aura-master-kpi__v">{stats.users}</strong>
          <span className="aura-master-kpi__sub">
            {stats.buyerUsers} compradores · {stats.merchantUsers} comercios
            {stats.blockedUsersCount > 0 ? ` · ${stats.blockedUsersCount} susp.` : ''}
          </span>
        </div>
      </div>

      {/* Accesos rápidos */}
      <div className="aura-master-quick-grid">
        <button
          type="button"
          onClick={() => onNavigateTab?.('stores')}
          className="aura-master-quick"
        >
          <Store size={16} />
          <div>
            <strong>Tiendas y verificaciones</strong>
            <span>Aprobar comercios nuevos, Cashea y cambios sensibles</span>
          </div>
          <ArrowRight size={14} />
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab?.('payments')}
          className="aura-master-quick"
        >
          <Receipt size={16} />
          <div>
            <strong>Operaciones y SPIDI</strong>
            <span>Auditar reservas, pagos acreditados y reembolsos</span>
          </div>
          <ArrowRight size={14} />
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab?.('users')}
          className="aura-master-quick"
        >
          <Users size={16} />
          <div>
            <strong>Usuarios y soporte</strong>
            <span>Niveles Aura, billetera y control de suspensiones</span>
          </div>
          <ArrowRight size={14} />
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab?.('lost-demand')}
          className="aura-master-quick"
        >
          <TrendingDown size={16} />
          <div>
            <strong>Demanda perdida</strong>
            <span>Qué buscan los compradores sin stock disponible</span>
          </div>
          <ArrowRight size={14} />
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab?.('pricing')}
          className="aura-master-quick"
        >
          <SlidersHorizontal size={16} />
          <div>
            <strong>Tarifas y campañas</strong>
            <span>Comisiones SPIDI, planes y reglas comerciales</span>
          </div>
          <ArrowRight size={14} />
        </button>
      </div>
    </div>
  );
}
