import React from 'react';

export default function MetricCard({ title, value }: { title: string; value: string | number }) {
  return (
    <div className="aura-master-metric">
      <h4 className="aura-master-metric__k">{title}</h4>
      <p className="aura-master-metric__v">{value}</p>
    </div>
  );
}
