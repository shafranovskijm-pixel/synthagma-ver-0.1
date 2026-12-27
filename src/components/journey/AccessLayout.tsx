import type { ReactNode } from "react";
import { ArrowUpRight } from "lucide-react";
import { Link } from "react-router-dom";
import "@/pages/Login.css";
import "./access.css";

interface AccessLayoutProps {
  children: ReactNode;
  kind: "register" | "reset";
  loginTo?: string;
}

export function AccessLayout({ children, kind, loginTo = "/login" }: AccessLayoutProps) {
  return (
    <div className={"sj-login sj-access sj-access-" + kind}>
      <header className="sj-login-wrap sj-login-bar">
        <Link to="/" className="sj-login-brand" aria-label="СИНТАГМА, на главную"><span aria-hidden="true">Σ</span>СИНТАГМА</Link>
        <Link to={loginTo} className="sj-login-home">Войти <ArrowUpRight aria-hidden size={16} /></Link>
      </header>
      <main className="sj-login-wrap sj-access-main">
        <div className="sj-access-art" aria-hidden="true">
          <img className="sj-login-glass" src="/journey/sigma.png" alt="" width="1254" height="1254" />
        </div>
        <div className="sj-access-fields">{children}</div>
      </main>
      <footer className="sj-login-wrap sj-login-end">
        <Link to="/">На главную</Link>
        <Link to="/help" target="_blank" rel="noopener noreferrer" aria-description="Откроется в новой вкладке">
          Помощь <ArrowUpRight aria-hidden size={15} />
        </Link>
      </footer>
    </div>
  );
}
