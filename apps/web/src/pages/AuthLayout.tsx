import type { ReactNode } from "react";
import { ThemeToggle } from "../components/ThemeToggle.js";
import { Logo } from "../components/Logo.js";

export function AuthLayout({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="auth-layout">
      <ThemeToggle className="theme-toggle auth-theme-toggle" />
      <div className="auth-card">
        <h1 className="auth-brand">
          <Logo height={40} />
        </h1>
        <h2>{title}</h2>
        {children}
      </div>
    </div>
  );
}
