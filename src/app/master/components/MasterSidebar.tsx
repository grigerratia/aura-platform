'use client';

import React, { useState } from 'react';
import {
  LayoutDashboard,
  ShieldCheck,
  Users,
  TrendingDown,
  Store,
  Plus,
  Lock,
  Menu,
  X,
  Shield,
  SlidersHorizontal,
} from 'lucide-react';

interface SidebarItemProps {
  icon: React.ReactNode;
  label: string;
  badge?: number | string | null;
  isActive: boolean;
  onClick: () => void;
}

function SidebarItem({ icon, label, badge, isActive, onClick }: SidebarItemProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`aura-master-item ${isActive ? 'aura-master-item--active' : ''}`}
    >
      <span className="aura-master-item__l">
        {icon}
        <span>{label}</span>
      </span>

      {badge !== undefined && badge !== null && (
        <span className="aura-master-badge">{badge}</span>
      )}
    </button>
  );
}

export default function MasterSidebar({
  activeTab,
  setActiveTab,
  handleLogout,
  pendingPaymentsCount = 0,
}: {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  handleLogout: () => void;
  pendingPaymentsCount?: number;
}) {
  const [isOpen, setIsOpen] = useState(false);

  const handleNavClick = (tab: string) => {
    setActiveTab(tab);
    setIsOpen(false);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setIsOpen((v) => !v)}
        aria-label="Menú"
        className="aura-master-mobile-btn"
      >
        {isOpen ? <X size={18} /> : <Menu size={18} />}
      </button>

      {isOpen && <div className="aura-master-mask" onClick={() => setIsOpen(false)} />}

      <aside className={`aura-master-side ${isOpen ? 'aura-master-side--open' : ''}`}>
        <div className="aura-master-side__head">
          <span className="aura-master-side__mark">
            <Shield size={17} />
          </span>
          <div>
            <h1 className="aura-master-side__title">Aura Master</h1>
            <p className="aura-master-side__sub">Control HQ</p>
          </div>
        </div>

        <nav className="aura-master-nav">
          <div className="aura-master-nav__group">Mando central</div>

          <SidebarItem
            icon={<LayoutDashboard size={16} />}
            label="Resumen"
            isActive={activeTab === 'dashboard'}
            onClick={() => handleNavClick('dashboard')}
          />

          <SidebarItem
            icon={<ShieldCheck size={16} />}
            label="Pagos"
            badge={pendingPaymentsCount > 0 ? pendingPaymentsCount : null}
            isActive={activeTab === 'payments'}
            onClick={() => handleNavClick('payments')}
          />

          <SidebarItem
            icon={<Users size={16} />}
            label="Usuarios"
            isActive={activeTab === 'users'}
            onClick={() => handleNavClick('users')}
          />

          <SidebarItem
            icon={<TrendingDown size={16} />}
            label="Demanda perdida"
            isActive={activeTab === 'lost-demand'}
            onClick={() => handleNavClick('lost-demand')}
          />

          <SidebarItem
            icon={<SlidersHorizontal size={16} />}
            label="Tarifas y campañas"
            isActive={activeTab === 'pricing'}
            onClick={() => handleNavClick('pricing')}
          />

          <div className="aura-master-nav__group">Tiendas</div>

          <SidebarItem
            icon={<Store size={16} />}
            label="Tiendas afiliadas"
            isActive={activeTab === 'stores'}
            onClick={() => handleNavClick('stores')}
          />

          <SidebarItem
            icon={<Plus size={16} />}
            label="Nueva tienda"
            isActive={activeTab === 'create'}
            onClick={() => handleNavClick('create')}
          />
        </nav>

        <div className="aura-master-side__foot">
          <button type="button" onClick={handleLogout} className="aura-master-logout">
            <Lock size={15} />
            <span>Bloquear bóveda</span>
          </button>
        </div>
      </aside>
    </>
  );
}
