import type { ReactNode } from "react";

export function AuthLayout({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="auth-layout">
      <div className="auth-card">
        <h1 className="brand">
          <span className="brand-mark">L</span> LocalTex
        </h1>
        <h2>{title}</h2>
        {children}
      </div>
    </div>
  );
}
